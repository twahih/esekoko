"""VAPID Web Push subscriptions and restart-safe transactional outbox dispatch."""
import json
import os
import time

from . import db_core as db


MESSAGES = {
    "price_alert": {
        "en": ("Price alert reached", "A saved market price alert was reached."),
        "fr": ("Alerte de prix atteinte", "Une alerte de prix suivie a été atteinte."),
        "rw": ("Igiciro cyageze ku ntego", "Isoko ukurikirana ryageze ku giciro wari wateganyije."),
    },
    "order_filled": {
        "en": ("Order filled", "One of your market orders was filled."),
        "fr": ("Ordre exécuté", "Un de vos ordres de marché a été exécuté."),
        "rw": ("Itegeko ryakozwe", "Imwe mu mabwiriza yawe yo kugura yakozwe."),
    },
    "market_settled": {
        "en": ("Market settled", "A market you traded has settled."),
        "fr": ("Marché réglé", "Un marché auquel vous avez participé a été réglé."),
        "rw": ("Isoko ryasojwe", "Isoko waguriyemo ryasojwe."),
    },
    "market_voided": {
        "en": ("Market voided", "A market you traded was voided."),
        "fr": ("Marché annulé", "Un marché auquel vous avez participé a été annulé."),
        "rw": ("Isoko ryateshejwe agaciro", "Isoko waguriyemo ryateshejwe agaciro."),
    },
}

MAX_ATTEMPTS = 8
LEASE_SECONDS = 60


def vapid_config():
    public = os.getenv("WEBPUSH_VAPID_PUBLIC_KEY", "").strip()
    private = os.getenv("WEBPUSH_VAPID_PRIVATE_KEY", "").strip()
    subject = os.getenv("WEBPUSH_VAPID_SUBJECT", "").strip()
    if not (public and private and subject):
        return None
    return {"public_key": public, "private_key": private, "subject": subject}


def enqueue(con, user_id, event_type, entity_id, created=None):
    if event_type not in MESSAGES:
        raise ValueError(f"Unsupported push event type: {event_type}")
    event_time = time.time() if created is None else created
    subscription = con.execute(
        "SELECT 1 FROM push_subscriptions WHERE user_id=? AND active=1 "
        "AND (expires IS NULL OR expires>?) LIMIT 1",
        (user_id, event_time),
    ).fetchone()
    if not subscription:
        return None
    event_id = f"{event_type}:{entity_id}:user:{user_id}"
    con.execute(
        "INSERT INTO push_outbox "
        "(event_id,user_id,event_type,entity_id,created,next_attempt) VALUES (?,?,?,?,?,?) "
        "ON CONFLICT (event_id) DO NOTHING",
        (event_id, user_id, event_type, str(entity_id), event_time, 0),
    )
    return event_id


def _default_sender(subscription, payload):
    config = vapid_config()
    if not config:
        raise RuntimeError("Web Push VAPID configuration is unavailable")
    from pywebpush import webpush

    return webpush(
        subscription_info={
            "endpoint": subscription["endpoint"],
            "keys": {"p256dh": subscription["p256dh"], "auth": subscription["auth"]},
        },
        data=json.dumps(payload, separators=(",", ":")),
        vapid_private_key=config["private_key"],
        vapid_claims={"sub": config["subject"]},
        timeout=10,
    )


def _http_status(exc):
    response = getattr(exc, "response", None)
    return getattr(response, "status_code", None) or getattr(exc, "status_code", None)


def _message(event_type, locale, event_id):
    title, body = MESSAGES[event_type].get(locale, MESSAGES[event_type]["en"])
    return {
        "title": title,
        "body": body,
        "tag": event_id,
        "url": "/",
    }


def dispatch_outbox(db_path, sender=None, now=None, limit=100, settings=None):
    """Dispatch due events outside database transactions; failures remain retryable."""
    config = vapid_config()
    if sender is None and not config:
        return 0
    send = sender or _default_sender
    now = time.time() if now is None else now
    def _open():
        return db.open_connection(settings) if settings is not None else db.connect(db_path)
    con = _open()
    try:
        with db.tx(con):
            con.execute(
                "UPDATE push_subscriptions SET active=0,updated=? "
                "WHERE active=1 AND expires IS NOT NULL AND expires<=?",
                (now, now),
            )
            events = con.execute(
                "SELECT * FROM push_outbox WHERE "
                "(status='pending' AND next_attempt<=?) OR "
                "(status='processing' AND lease_until<=?) "
                "ORDER BY created LIMIT ?",
                (now, now, limit),
            ).fetchall()
            for event in events:
                con.execute(
                    "UPDATE push_outbox SET status='processing',attempts=attempts+1,"
                    "lease_until=? WHERE event_id=?",
                    (now + LEASE_SECONDS, event["event_id"]),
                )
                subscriptions = con.execute(
                    "SELECT * FROM push_subscriptions WHERE user_id=? AND active=1 "
                    "AND (expires IS NULL OR expires>?)",
                    (event["user_id"], now),
                ).fetchall()
                for subscription in subscriptions:
                    con.execute(
                        "INSERT INTO push_deliveries "
                        "(event_id,subscription_id,next_attempt) VALUES (?,?,0) "
                        "ON CONFLICT (event_id, subscription_id) DO NOTHING",
                        (event["event_id"], subscription["id"]),
                    )
    finally:
        con.close()

    dispatched = 0
    for event in events:
        con = _open()
        try:
            deliveries = con.execute(
                "SELECT d.*,s.endpoint,s.p256dh,s.auth,s.locale,s.active "
                "FROM push_deliveries d JOIN push_subscriptions s "
                "ON s.id=d.subscription_id WHERE d.event_id=? AND d.status='pending' "
                "AND d.next_attempt<=? AND s.active=1",
                (event["event_id"], now),
            ).fetchall()
        finally:
            con.close()

        for delivery in deliveries:
            error = None
            try:
                send(delivery, _message(event["event_type"], delivery["locale"], event["event_id"]))
            except Exception as exc:
                error = exc
            con = _open()
            try:
                with db.tx(con):
                    attempts = delivery["attempts"] + 1
                    if error is None:
                        con.execute(
                            "UPDATE push_deliveries SET status='sent',attempts=?,sent_at=?,"
                            "last_error=NULL WHERE id=? AND status='pending'",
                            (attempts, now, delivery["id"]),
                        )
                        dispatched += 1
                    elif _http_status(error) in (404, 410):
                        con.execute(
                            "UPDATE push_deliveries SET status='invalid',attempts=?,last_error=? "
                            "WHERE id=? AND status='pending'",
                            (attempts, str(error)[:500], delivery["id"]),
                        )
                        con.execute(
                            "UPDATE push_subscriptions SET active=0,updated=? WHERE id=?",
                            (now, delivery["subscription_id"]),
                        )
                    elif attempts >= MAX_ATTEMPTS:
                        con.execute(
                            "UPDATE push_deliveries SET status='failed',attempts=?,last_error=? "
                            "WHERE id=? AND status='pending'",
                            (attempts, str(error)[:500], delivery["id"]),
                        )
                    else:
                        retry_at = now + min(3600, 2 ** attempts)
                        con.execute(
                            "UPDATE push_deliveries SET attempts=?,next_attempt=?,last_error=? "
                            "WHERE id=? AND status='pending'",
                            (attempts, retry_at, str(error)[:500], delivery["id"]),
                        )
            finally:
                con.close()

        con = _open()
        try:
            with db.tx(con):
                remaining = con.execute(
                    "SELECT COUNT(*) FROM push_deliveries WHERE event_id=? AND status='pending'",
                    (event["event_id"],),
                ).fetchone()[0]
                due = con.execute(
                    "SELECT MIN(next_attempt) FROM push_deliveries "
                    "WHERE event_id=? AND status='pending'",
                    (event["event_id"],),
                ).fetchone()[0]
                con.execute(
                    "UPDATE push_outbox SET status=?,next_attempt=?,lease_until=NULL,"
                    "last_error=? WHERE event_id=?",
                    ("pending" if remaining else "sent", due or 0,
                     "Delivery retry scheduled" if remaining else None, event["event_id"]),
                )
        finally:
            con.close()
    return dispatched

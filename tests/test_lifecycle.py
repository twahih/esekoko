import time

from fastapi.testclient import TestClient

from app import db, engine, lifecycle, main
from app.config import Settings


def test_background_settlement_recovers_after_restart_without_page_visit(tmp_path):
    path = str(tmp_path / "worker.db")
    settings = Settings(
        db_path=path, mode="play", dispute_window_seconds=120, csrf_required=0)
    first_app = main.create_app(settings)
    con = db.connect(path)
    with db.tx(con):
        market_id = con.execute(
            "SELECT id FROM markets WHERE status='open' AND closes_at>? ORDER BY id LIMIT 1",
            (time.time(),)).fetchone()["id"]
        users = []
        for phone, name, is_admin in (
            ("buyer-yes", "Yes buyer", 0), ("buyer-no", "No buyer", 0),
            ("proposer", "Proposer", 1), ("approver", "Approver", 1),
        ):
            users.append(con.execute(
                "INSERT INTO users (phone,name,pw_hash,is_admin,deposit_limit,created) "
                "VALUES (?,?,?, ?,0,?)",
                (phone, name, "test-hash", is_admin, time.time())).lastrowid)
            db.post(con, 1_000, "test-funding", user_id=users[-1], ref=f"funding:{phone}")
            db.post(con, -1_000, "test-funding", account="external", ref=f"funding:{phone}")

        yes_user, no_user, proposer, approver = users
        engine.place_order(con, yes_user, market_id, "yes", 60, 2, 1)
        engine.place_order(con, no_user, market_id, "no", 40, 2, 1)
        lifecycle.transition(con, market_id, "open", "closed", "test-market-closed")
        now = time.time()
        determination_id = con.execute(
            "INSERT INTO determinations "
            "(market_id,outcome,observed_value,source_url,evidence_copy,proposer_id,approver_id,"
            "status,proposed_at,approved_at,dispute_until) "
            "VALUES (?,'yes','Official result','https://example.org/result','Saved evidence',"
            "? ,?,'disputed',?,?,?)",
            (market_id, proposer, approver, now, now, now + 60)).lastrowid
        lifecycle.transition(con, market_id, "closed", "determined", "test-determination-approved")
        con.execute(
            "INSERT INTO disputes (market_id,determination_id,user_id,reason,created) "
            "VALUES (?,?,?,?,?)",
            (market_id, determination_id, yes_user, "Test pending dispute", now))
        lifecycle.transition(con, market_id, "determined", "disputed", "test-dispute-filed")
    con.close()

    # The first process sees an unexpired dispute and shuts down before the deadline.
    with TestClient(first_app):
        time.sleep(0.05)
        con = db.connect(path)
        assert con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()[0] == "disputed"
        con.close()

    # The server is down while the deadline passes; open disputes must FREEZE settlement.
    con = db.connect(path)
    with db.tx(con):
        con.execute("UPDATE determinations SET dispute_until=? WHERE id=?",
                    (time.time() - 1, determination_id))
    con.close()

    frozen_app = main.create_app(settings)
    with TestClient(frozen_app):
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            con = db.connect(path)
            frozen_count = con.execute(
                "SELECT COUNT(*) FROM market_audit WHERE market_id=? AND action='dispute-settlement-frozen'",
                (market_id,)).fetchone()[0]
            con.close()
            if frozen_count >= 1:
                break
            time.sleep(0.05)

    con = db.connect(path)
    assert con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()[0] == "disputed"
    assert con.execute("SELECT status FROM disputes WHERE determination_id=?", (determination_id,)).fetchone()[0] == "open"
    assert con.execute(
        "SELECT COUNT(*) FROM market_audit WHERE market_id=? AND action='dispute-settlement-frozen'",
        (market_id,)).fetchone()[0] == 1
    assert con.execute(
        "SELECT COUNT(*) FROM ledger WHERE kind='settlement' AND ref=?",
        (f"market:{market_id}",)).fetchone()[0] == 0

    # Once an admin dismisses the open dispute, the next restart must recover and settle it.
    with db.tx(con):
        now_dismiss = time.time()
        con.execute(
            "UPDATE disputes SET status='dismissed', resolved_by=?, resolved_at=? "
            "WHERE determination_id=? AND status='open'",
            (approver, now_dismiss, determination_id))
        con.execute("UPDATE determinations SET status='approved' WHERE id=?", (determination_id,))
        lifecycle.transition(con, market_id, "disputed", "determined", "dispute-dismissed",
                             approver, {"determination_id": determination_id})
    con.close()

    second_app = main.create_app(settings)
    with TestClient(second_app):
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            con = db.connect(path)
            status = con.execute(
                "SELECT status,outcome FROM markets WHERE id=?", (market_id,)).fetchone()
            con.close()
            if status["status"] == "settled":
                break
            time.sleep(0.05)
        assert status["status"] == "settled"
        assert status["outcome"] == "yes"

    con = db.connect(path)
    assert con.execute(
        "SELECT status FROM disputes WHERE determination_id=?", (determination_id,)
    ).fetchone()[0] == "dismissed"
    assert con.execute(
        "SELECT COUNT(*) FROM market_audit WHERE market_id=? AND action='dispute-dismissed'",
        (market_id,)).fetchone()[0] == 1
    assert con.execute(
        "SELECT COUNT(*) FROM ledger WHERE kind='settlement' AND ref=?",
        (f"market:{market_id}",)).fetchone()[0] == 2
    assert con.execute("SELECT SUM(amount) FROM ledger").fetchone()[0] == 0
    assert con.execute(
        "SELECT COUNT(*) FROM positions WHERE market_id=?", (market_id,)
    ).fetchone()[0] == 0
    balance_snapshot = con.execute(
        "SELECT id,balance FROM users ORDER BY id").fetchall()
    for user in balance_snapshot:
        assert user["balance"] == con.execute(
            "SELECT COALESCE(SUM(amount),0) FROM ledger WHERE user_id=? AND account='user'",
            (user["id"],)).fetchone()[0]
    con.close()

    # A further process restart must not issue a second payout.
    third_app = main.create_app(settings)
    with TestClient(third_app):
        time.sleep(1.1)
    con = db.connect(path)
    assert con.execute(
        "SELECT COUNT(*) FROM ledger WHERE kind='settlement' AND ref=?",
        (f"market:{market_id}",)).fetchone()[0] == 2
    for user in balance_snapshot:
        assert con.execute("SELECT balance FROM users WHERE id=?", (user["id"],)).fetchone()[0] == user["balance"]
    con.close()

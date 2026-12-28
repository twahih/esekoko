"""Market lifecycle transitions, audit records, and idempotent background work."""
import json
import time

from . import engine


FINAL_STATES = ("settled", "voided")


def audit(con, market_id, action, from_status, to_status, actor_id=None, details=None):
    con.execute(
        "INSERT INTO market_audit "
        "(market_id, actor_id, action, from_status, to_status, details, created) "
        "VALUES (?,?,?,?,?,?,?)",
        (market_id, actor_id, action, from_status, to_status,
         json.dumps(details or {}, separators=(",", ":"), sort_keys=True), time.time()))


def transition(con, market_id, expected, new_status, action, actor_id=None, details=None):
    row = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
    if not row or row["status"] != expected:
        raise ValueError(f"Cannot transition market from {row['status'] if row else 'missing'} "
                         f"to {new_status}")
    con.execute("UPDATE markets SET status=? WHERE id=?", (new_status, market_id))
    audit(con, market_id, action, expected, new_status, actor_id, details)


def _close(con, market, action, now):
    if market["status"] not in ("open", "paused", "scheduled", "draft"):
        return
    con.execute("UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                (market["id"],))
    transition(con, market["id"], market["status"], "closed", action,
               details={"closed_at": now})


def settle(con, market_id, outcome, determination_id, evidence):
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] != "determined":
        return False
    event = con.execute(
        "SELECT mutually_exclusive FROM events WHERE id=?", (market["event_id"],)
    ).fetchone() if market["event_id"] is not None else None
    siblings = []
    if outcome == "yes" and event and event["mutually_exclusive"]:
        settled_yes = con.execute(
            "SELECT 1 FROM markets WHERE event_id=? AND id<>? AND outcome='yes' "
            "AND status IN ('settled','voided') LIMIT 1", (market["event_id"], market_id)).fetchone()
        if settled_yes:
            raise ValueError("A mutually exclusive event already has a Yes result")
        siblings = con.execute(
            "SELECT * FROM markets WHERE event_id=? AND id<>? AND status='closed'",
            (market["event_id"], market_id)).fetchall()
    before = market["status"]
    engine._settle_market(con, market_id, outcome, evidence)
    after = "voided" if outcome == "void" else "settled"
    audit(con, market_id, "settled", before, after, details={
        "determination_id": determination_id, "outcome": outcome,
    })
    for sibling in siblings:
        engine._settle_market(con, sibling["id"], "no", evidence)
        audit(con, sibling["id"], "exclusive-event-settlement", "closed", "settled",
              details={"determination_id": determination_id, "outcome": "no"})
    con.execute("UPDATE determinations SET status='settled' WHERE id=?", (determination_id,))
    return True


def process_due(con, dispute_window_seconds, now=None):
    now = time.time() if now is None else now
    for market in con.execute(
        "SELECT id, status FROM markets WHERE status='scheduled' AND open_at<=?", (now,)
    ).fetchall():
        row = con.execute("SELECT * FROM markets WHERE id=?", (market["id"],)).fetchone()
        if row["closes_at"] <= now:
            _close(con, row, "scheduled-market-expired", now)
        else:
            transition(con, row["id"], "scheduled", "open", "scheduled-market-opened",
                       details={"opened_at": now})

    for market in con.execute(
        "SELECT * FROM markets WHERE status IN ('open','paused','scheduled') AND closes_at<=?",
        (now,)).fetchall():
        game = con.execute(
            "SELECT g.status,g.status_text FROM market_links ml "
            "JOIN games g ON g.id=ml.entity_id "
            "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
            (market["id"],)).fetchone()
        if game and engine.nba_game_halted(game["status"], game["status_text"]):
            continue
        halt = con.execute(
            "SELECT action FROM market_audit WHERE market_id=? "
            "AND action IN ('nba-game-halted','nba-game-reopened') "
            "ORDER BY id DESC LIMIT 1", (market["id"],)).fetchone()
        if halt and halt["action"] == "nba-game-halted":
            continue
        _close(con, market, "market-close-time-reached", now)

    for market in con.execute(
        "SELECT id, status FROM markets WHERE void_due=0 AND latest_determination_at IS NOT NULL "
        "AND latest_determination_at<=? AND status NOT IN ('settled','voided')", (now,)
    ).fetchall():
        con.execute("UPDATE markets SET void_due=1 WHERE id=?", (market["id"],))
        audit(con, market["id"], "latest-determination-date-missed",
              market["status"], market["status"], details={"flagged_at": now})

    due = con.execute(
        "SELECT d.id, d.market_id, d.outcome, d.source_url, d.observed_value, d.evidence_copy "
        ", d.status AS determination_status, m.status AS market_status "
        "FROM determinations d JOIN markets m ON m.id=d.market_id "
        "WHERE d.status IN ('approved','disputed') "
        "AND m.status IN ('determined','disputed') AND d.dispute_until<=?",
        (now,)).fetchall()
    for determination in due:
        if determination["market_status"] == "disputed":
            expired = con.execute(
                "UPDATE disputes SET status='expired', resolved_at=? "
                "WHERE determination_id=? AND status='open'",
                (now, determination["id"])).rowcount
            con.execute("UPDATE determinations SET status='approved' WHERE id=?",
                        (determination["id"],))
            transition(con, determination["market_id"], "disputed", "determined",
                       "dispute-window-expired", details={
                           "determination_id": determination["id"],
                           "expired_disputes": expired,
                       })
        evidence = (f"Observed: {determination['observed_value']}\n"
                    f"Source: {determination['source_url']}\n"
                    f"Evidence copy: {determination['evidence_copy']}")
        settle(con, determination["market_id"], determination["outcome"],
               determination["id"], evidence)

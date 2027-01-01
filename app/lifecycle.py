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
    if new_status == "open":
        con.execute(
            "UPDATE markets SET status=?, open_at=CASE WHEN open_at IS NULL OR open_at<=0 THEN ? ELSE open_at END WHERE id=?",
            (new_status, time.time(), market_id),
        )
    else:
        con.execute("UPDATE markets SET status=? WHERE id=?", (new_status, market_id))
    audit(con, market_id, action, expected, new_status, actor_id, details)


def _close(con, market, action, now):
    if market["status"] not in ("open", "paused", "scheduled", "draft"):
        return
    con.execute("UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                (market["id"],))
    transition(con, market["id"], market["status"], "closed", action,
               details={"closed_at": now})


def settle(con, market_id, outcome, determination_id, evidence, void_scope="market"):
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market:
        return False
    if market["status"] == "disputed":
        raise ValueError("Cannot settle market while in disputed status")
    if market["status"] != "determined":
        return False
    open_dispute = con.execute(
        "SELECT 1 FROM disputes WHERE determination_id=? AND status='open' LIMIT 1",
        (determination_id,)).fetchone()
    if open_dispute:
        raise ValueError("Cannot settle market while open disputes exist")
    event = con.execute(
        "SELECT mutually_exclusive FROM events WHERE id=?", (market["event_id"],)
    ).fetchone() if market["event_id"] is not None else None
    siblings = []
    if event and event["mutually_exclusive"]:
        if outcome == "yes":
            settled_yes = con.execute(
                "SELECT 1 FROM markets WHERE event_id=? AND id<>? AND outcome='yes' "
                "AND status IN ('determined','disputed','settled','voided') LIMIT 1",
                (market["event_id"], market_id)).fetchone()
            if settled_yes:
                raise ValueError("A mutually exclusive event already has a Yes result")
            siblings = con.execute(
                "SELECT * FROM markets WHERE event_id=? AND id<>? AND status='closed'",
                (market["event_id"], market_id)).fetchall()
        elif outcome == "void" and void_scope == "event":
            siblings = con.execute(
                "SELECT * FROM markets WHERE event_id=? AND id<>? "
                "AND status NOT IN ('settled','voided')",
                (market["event_id"], market_id)).fetchall()
    before = market["status"]
    engine._settle_market(con, market_id, outcome, evidence)
    after = "voided" if outcome == "void" else "settled"
    audit(con, market_id, "settled", before, after, details={
        "determination_id": determination_id, "outcome": outcome,
    })
    for sibling in siblings:
        con.execute("UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                    (sibling["id"],))
        sib_outcome = "void" if outcome == "void" else "no"
        sib_after = "voided" if outcome == "void" else "settled"
        sib_action = "exclusive-event-void" if outcome == "void" else "exclusive-event-settlement"
        engine._settle_market(con, sibling["id"], sib_outcome, evidence)
        audit(con, sibling["id"], sib_action, sibling["status"], sib_after,
              details={"determination_id": determination_id, "outcome": sib_outcome})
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
        "SELECT d.id, d.market_id, d.outcome, d.void_scope, d.source_url, d.observed_value, d.evidence_copy, "
        "d.evidence_sha256, d.status AS determination_status, m.status AS market_status "
        "FROM determinations d JOIN markets m ON m.id=d.market_id "
        "WHERE d.status IN ('approved','disputed') "
        "AND m.status IN ('determined','disputed') AND d.dispute_until<=?",
        (now,)).fetchall()
    for determination in due:
        open_count = con.execute(
            "SELECT COUNT(*) FROM disputes WHERE determination_id=? AND status='open'",
            (determination["id"],)).fetchone()[0]
        if determination["market_status"] == "disputed" or open_count > 0:
            already_frozen = con.execute(
                "SELECT 1 FROM market_audit WHERE market_id=? AND action='dispute-settlement-frozen' "
                "AND details LIKE ? LIMIT 1",
                (determination["market_id"], f'%"determination_id":{determination["id"]}%'),
            ).fetchone()
            if not already_frozen:
                audit(con, determination["market_id"], "dispute-settlement-frozen",
                      determination["market_status"], determination["market_status"],
                      details={
                          "determination_id": determination["id"],
                          "frozen_at": now,
                          "open_disputes": open_count,
                      })
            continue
        if determination["determination_status"] != "approved":
            continue
        evidence = (f"Observed: {determination['observed_value']}\n"
                    f"Source: {determination['source_url']}\n"
                    f"Evidence copy: {determination['evidence_copy']}")
        if determination["evidence_sha256"]:
            evidence += f"\nSHA-256: {determination['evidence_sha256']}"
        settle(con, determination["market_id"], determination["outcome"],
               determination["id"], evidence,
               void_scope=(determination["void_scope"] or "market"))

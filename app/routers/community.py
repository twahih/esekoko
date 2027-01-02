"""Community market suggestions, price alerts, and watchlist routes."""
from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from .. import db_core as db
from ..container import get_current_user, get_db
from ..market_views import evaluate_price_alerts
from ..schemas import PriceAlertCreate, PriceAlertUpdate, SuggestionCreate, SuggestionUpdate

router = APIRouter()

ALLOWED_SUGGESTION_STATUSES = {
    "submitted",
    "under_review",
    "needs_clarification",
    "approved",
    "rejected",
    "published",
    "withdrawn",
}
ALLOWED_SUGGESTION_TRANSITIONS = {
    "submitted": {"under_review", "needs_clarification", "approved", "rejected", "withdrawn"},
    "under_review": {"needs_clarification", "approved", "rejected", "withdrawn"},
    "needs_clarification": {"under_review", "approved", "rejected", "withdrawn"},
    "approved": {"published", "rejected"},
    "rejected": set(),
    "published": set(),
    "withdrawn": set(),
}


def suggestion_view(
    con: Any,
    row: Any,
    viewer_id: int | None = None,
    is_admin: bool = False,
) -> dict[str, Any]:
    interest_count = con.execute(
        "SELECT COUNT(*) FROM suggestion_interests WHERE suggestion_id=?",
        (row["id"],),
    ).fetchone()[0]
    interested_by_me = bool(
        viewer_id
        and con.execute(
            "SELECT 1 FROM suggestion_interests WHERE suggestion_id=? AND user_id=?",
            (row["id"], viewer_id),
        ).fetchone()
    )
    history = [
        dict(h)
        for h in con.execute(
            "SELECT id, actor_id, from_status, to_status, note, created "
            "FROM suggestion_history WHERE suggestion_id=? ORDER BY id",
            (row["id"],),
        ).fetchall()
    ]
    if not is_admin:
        for entry in history:
            if (
                entry["actor_id"] != viewer_id
                and entry["to_status"] not in ("needs_clarification", "rejected")
            ):
                entry["note"] = ""
            if entry["actor_id"] != viewer_id:
                entry["actor_id"] = None
    if is_admin:
        notes = [
            dict(n)
            for n in con.execute(
                "SELECT n.id, n.author_id, u.name AS author_name, n.body, n.visibility, n.created "
                "FROM suggestion_notes n LEFT JOIN users u ON u.id=n.author_id "
                "WHERE n.suggestion_id=? ORDER BY n.id",
                (row["id"],),
            ).fetchall()
        ]
    else:
        notes = [
            dict(n)
            for n in con.execute(
                "SELECT n.id, n.author_id, u.name AS author_name, n.body, n.visibility, n.created "
                "FROM suggestion_notes n LEFT JOIN users u ON u.id=n.author_id "
                "WHERE n.suggestion_id=? AND n.visibility='public' ORDER BY n.id",
                (row["id"],),
            ).fetchall()
        ]
        for n in notes:
            orig_author_id = n["author_id"]
            if orig_author_id != viewer_id:
                n["author_id"] = None
                if orig_author_id != row["user_id"]:
                    n["author_name"] = "Admin"
    is_owner = viewer_id is not None and viewer_id == row["user_id"]
    return {
        "id": row["id"],
        "user_id": row["user_id"] if (is_admin or is_owner) else None,
        "author_name": (
            row["author_name"] if "author_name" in row.keys() else ""
        )
        if (is_admin or is_owner)
        else "Community",
        "question": row["question"],
        "description": row["description"],
        "category": row["category"],
        "determination_criteria": row["determination_criteria"],
        "resolution_source": row["resolution_source"],
        "target_close_at": row["target_close_at"],
        "status": row["status"],
        "admin_note": row["admin_note"]
        if (is_admin or (is_owner and row["status"] in ("needs_clarification", "rejected")))
        else None,
        "clarification_response": row["clarification_response"],
        "published_market_id": row["published_market_id"],
        "interest_count": interest_count,
        "interested_by_me": interested_by_me,
        "history": history,
        "notes": notes,
        "created": row["created"],
        "updated": row["updated"],
    }


def alert_view(row: Any) -> dict[str, Any]:
    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "market_id": row["market_id"],
        "market_title": row["title"],
        "side": row["side"],
        "direction": row["direction"],
        "target_probability": row["target_probability"],
        "status": row["status"],
        "triggered_at": row["triggered_at"],
        "triggered_price": row["triggered_price"],
        "push_enabled": bool(row["push_enabled"]),
        "created": row["created"],
    }


@router.get("/api/suggestions")
def list_suggestions(
    category: str = "",
    status: str = "",
    q: str = "",
    page: int = 1,
    page_size: int = 25,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    viewer_id = user["id"]
    is_admin = bool(user["is_admin"])
    page = max(1, page)
    page_size = max(1, min(100, page_size))
    clauses = ["1=1"]
    args: list[Any] = []
    if category and category.lower() != "all":
        clauses.append("s.category=?")
        args.append(category)
    if status and status.lower() != "all":
        clauses.append("s.status=?")
        args.append(status)
    if q.strip():
        like = f"%{q.strip()}%"
        clauses.append("(s.question LIKE ? OR s.description LIKE ? OR s.category LIKE ?)")
        args.extend([like, like, like])
    where_sql = " AND ".join(clauses)
    total = con.execute(f"SELECT COUNT(*) FROM suggestions s WHERE {where_sql}", args).fetchone()[0]
    rows = con.execute(
        f"SELECT s.*, u.name AS author_name FROM suggestions s "
        f"JOIN users u ON u.id=s.user_id WHERE {where_sql} "
        f"ORDER BY s.id DESC LIMIT ? OFFSET ?",
        [*args, page_size, (page - 1) * page_size],
    ).fetchall()
    return {
        "items": [suggestion_view(con, r, viewer_id, is_admin) for r in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.post("/api/suggestions")
def create_suggestion(
    body: SuggestionCreate,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    if user["is_admin"]:
        raise HTTPException(403, "Use trader accounts to submit market suggestions")
    if len(body.resolution_source.strip()) < 3:
        raise HTTPException(400, "Settlement source is required")
    if body.target_close_at <= 0:
        raise HTTPException(400, "Close date is required")
    now = time.time()
    with db.tx(con):
        sid = con.execute(
            "INSERT INTO suggestions "
            "(user_id,question,description,category,determination_criteria,"
            "resolution_source,target_close_at,status,created,updated) "
            "VALUES (?,?,?,?,?,?,?,'submitted',?,?)",
            (
                user["id"],
                body.question.strip(),
                body.description.strip(),
                body.category.strip(),
                body.determination_criteria.strip(),
                body.resolution_source.strip(),
                body.target_close_at,
                now,
                now,
            ),
        ).lastrowid
        con.execute(
            "INSERT INTO suggestion_history "
            "(suggestion_id,actor_id,from_status,to_status,note,created) "
            "VALUES (?,?,NULL,'submitted',?,?)",
            (sid, user["id"], "Submitted", now),
        )
        row = con.execute(
            "SELECT s.*, u.name AS author_name FROM suggestions s "
            "JOIN users u ON u.id=s.user_id WHERE s.id=?",
            (sid,),
        ).fetchone()
        return suggestion_view(con, row, viewer_id=user["id"], is_admin=False)


@router.post("/api/suggestions/{suggestion_id}/interest")
def toggle_suggestion_interest(
    suggestion_id: int,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        exists = con.execute("SELECT id FROM suggestions WHERE id=?", (suggestion_id,)).fetchone()
        if not exists:
            raise HTTPException(404, "Suggestion not found")
        existing = con.execute(
            "SELECT 1 FROM suggestion_interests WHERE suggestion_id=? AND user_id=?",
            (suggestion_id, user["id"]),
        ).fetchone()
        if existing:
            con.execute(
                "DELETE FROM suggestion_interests WHERE suggestion_id=? AND user_id=?",
                (suggestion_id, user["id"]),
            )
            interested = False
        else:
            con.execute(
                "INSERT INTO suggestion_interests (suggestion_id,user_id,created) VALUES (?,?,?)",
                (suggestion_id, user["id"], time.time()),
            )
            interested = True
        count = con.execute(
            "SELECT COUNT(*) FROM suggestion_interests WHERE suggestion_id=?",
            (suggestion_id,),
        ).fetchone()[0]
        return {"ok": True, "interested_by_me": interested, "interest_count": count}


@router.patch("/api/suggestions/{suggestion_id}")
def update_suggestion(
    suggestion_id: int,
    body: SuggestionUpdate,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    is_admin = bool(user["is_admin"])
    if is_admin and (not user["totp_enabled"] or not user["admin_2fa_verified"]):
        raise HTTPException(403, "TOTP verification is required for admin actions")
    now = time.time()
    with db.tx(con):
        row = con.execute("SELECT * FROM suggestions WHERE id=?", (suggestion_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Suggestion not found")
        is_owner = row["user_id"] == user["id"]
        if not is_admin and not is_owner:
            raise HTTPException(403, "You can only update your own suggestions")

        new_status = row["status"]
        if body.status is not None:
            if body.status not in ALLOWED_SUGGESTION_STATUSES:
                raise HTTPException(400, "Invalid suggestion status")
            if not is_admin:
                if body.status == "withdrawn":
                    if body.status not in ALLOWED_SUGGESTION_TRANSITIONS[row["status"]]:
                        raise HTTPException(409, "Suggestion can no longer be withdrawn")
                    new_status = "withdrawn"
                elif (
                    body.status == "submitted"
                    and row["status"] == "needs_clarification"
                    and body.clarification_response is not None
                ):
                    if len(body.clarification_response.strip()) < 10:
                        raise HTTPException(
                            400, "Clarification response must be at least 10 characters"
                        )
                    new_status = "submitted"
                else:
                    raise HTTPException(403, "Only admins can set that suggestion status")
            else:
                if (
                    body.status != row["status"]
                    and body.status not in ALLOWED_SUGGESTION_TRANSITIONS[row["status"]]
                ):
                    raise HTTPException(409, "Invalid suggestion status transition")
                new_status = body.status

        if not is_admin and body.clarification_response is not None:
            if row["status"] != "needs_clarification" or new_status != "submitted":
                raise HTTPException(403, "Clarification responses are only allowed when requested")

        clarification = row["clarification_response"]
        if body.clarification_response is not None:
            clarification = body.clarification_response.strip()

        admin_note = row["admin_note"]
        published_market_id = row["published_market_id"]
        if is_admin:
            if body.admin_note is not None:
                admin_note = body.admin_note.strip()
            if body.published_market_id is not None:
                published_market_id = body.published_market_id
            if body.admin_note and body.note_visibility not in ("internal", "public"):
                raise HTTPException(400, "Note visibility must be internal or public")
            if new_status == "published":
                if published_market_id is None:
                    raise HTTPException(400, "Link an existing market before publishing a suggestion")
                if not con.execute("SELECT 1 FROM markets WHERE id=?", (published_market_id,)).fetchone():
                    raise HTTPException(404, "Published market not found")
            elif body.published_market_id is not None:
                raise HTTPException(400, "A market can only be linked when publishing a suggestion")

        con.execute(
            "UPDATE suggestions SET status=?, admin_note=?, clarification_response=?, "
            "published_market_id=?, updated=? WHERE id=?",
            (new_status, admin_note, clarification, published_market_id, now, suggestion_id),
        )
        if new_status != row["status"] or (is_admin and body.admin_note):
            con.execute(
                "INSERT INTO suggestion_history "
                "(suggestion_id,actor_id,from_status,to_status,note,created) "
                "VALUES (?,?,?,?,?,?)",
                (
                    suggestion_id,
                    user["id"],
                    row["status"],
                    new_status,
                    (body.admin_note or body.clarification_response or "").strip(),
                    now,
                ),
            )
        if is_admin and body.admin_note and body.admin_note.strip():
            vis = body.note_visibility if body.note_visibility in ("internal", "public") else "internal"
            con.execute(
                "INSERT INTO suggestion_notes "
                "(suggestion_id,author_id,body,visibility,created) VALUES (?,?,?,?,?)",
                (suggestion_id, user["id"], body.admin_note.strip(), vis, now),
            )
        updated = con.execute(
            "SELECT s.*, u.name AS author_name FROM suggestions s "
            "JOIN users u ON u.id=s.user_id WHERE s.id=?",
            (suggestion_id,),
        ).fetchone()
        return suggestion_view(con, updated, viewer_id=user["id"], is_admin=is_admin)


@router.get("/api/alerts")
def list_alerts(user: Any = Depends(get_current_user), con: Any = Depends(get_db)):
    with db.tx(con):
        evaluate_price_alerts(con, user_id=user["id"])
    rows = con.execute(
        "SELECT a.*, m.title FROM price_alerts a JOIN markets m ON m.id=a.market_id "
        "WHERE a.user_id=? ORDER BY a.id DESC",
        (user["id"],),
    ).fetchall()
    return [alert_view(r) for r in rows]


@router.post("/api/alerts")
def create_alert(
    body: PriceAlertCreate,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    if body.side not in ("yes", "no"):
        raise HTTPException(400, "Side must be yes or no")
    if body.direction not in ("above", "below"):
        raise HTTPException(400, "Direction must be above or below")
    now = time.time()
    with db.tx(con):
        market = con.execute("SELECT id, title FROM markets WHERE id=?", (body.market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        aid = con.execute(
            "INSERT INTO price_alerts "
            "(user_id,market_id,side,direction,target_probability,status,push_enabled,created,updated) "
            "VALUES (?,?,?,?,?,'active',?,?,?)",
            (
                user["id"],
                body.market_id,
                body.side,
                body.direction,
                body.target_probability,
                int(body.push_enabled),
                now,
                now,
            ),
        ).lastrowid
        row = con.execute(
            "SELECT a.*, m.title FROM price_alerts a JOIN markets m ON m.id=a.market_id "
            "WHERE a.id=?",
            (aid,),
        ).fetchone()
        return alert_view(row)


@router.patch("/api/alerts/{alert_id}")
def update_alert(
    alert_id: int,
    body: PriceAlertUpdate,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        row = con.execute(
            "SELECT * FROM price_alerts WHERE id=? AND user_id=?",
            (alert_id, user["id"]),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Alert not found")
        new_status = row["status"]
        if body.status is not None:
            if body.status not in ("active", "paused"):
                raise HTTPException(400, "Alert status must be active or paused")
            new_status = body.status
        new_direction = row["direction"]
        if body.direction is not None:
            if body.direction not in ("above", "below"):
                raise HTTPException(400, "Direction must be above or below")
            new_direction = body.direction
        new_target = (
            row["target_probability"] if body.target_probability is None else body.target_probability
        )
        con.execute(
            "UPDATE price_alerts SET status=?, direction=?, target_probability=?, updated=? "
            "WHERE id=? AND user_id=?",
            (new_status, new_direction, new_target, time.time(), alert_id, user["id"]),
        )
        updated = con.execute(
            "SELECT a.*, m.title FROM price_alerts a JOIN markets m ON m.id=a.market_id "
            "WHERE a.id=?",
            (alert_id,),
        ).fetchone()
        return alert_view(updated)


@router.delete("/api/alerts/{alert_id}")
def delete_alert(
    alert_id: int,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        cur = con.execute(
            "DELETE FROM price_alerts WHERE id=? AND user_id=?",
            (alert_id, user["id"]),
        )
        if cur.rowcount != 1:
            raise HTTPException(404, "Alert not found")
    return {"ok": True}


@router.get("/api/watchlist")
def get_watchlist(user: Any = Depends(get_current_user), con: Any = Depends(get_db)):
    rows = con.execute(
        "SELECT market_id FROM watchlist WHERE user_id=? ORDER BY created DESC",
        (user["id"],),
    ).fetchall()
    return [r["market_id"] for r in rows]


@router.post("/api/watchlist/{market_id}")
def add_watchlist(
    market_id: int,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        exists = con.execute(
            "SELECT 1 FROM markets WHERE id=? AND status<>'draft'",
            (market_id,),
        ).fetchone()
        if not exists:
            raise HTTPException(404, "No such market")
        con.execute(
            "INSERT INTO watchlist (user_id, market_id, created) VALUES (?,?,?) "
            "ON CONFLICT (user_id, market_id) DO NOTHING",
            (user["id"], market_id, time.time()),
        )
    return {"ok": True, "market_id": market_id}


@router.delete("/api/watchlist/{market_id}")
def remove_watchlist(
    market_id: int,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        con.execute(
            "DELETE FROM watchlist WHERE user_id=? AND market_id=?",
            (user["id"], market_id),
        )
    return {"ok": True, "market_id": market_id}

"""Part 1: Social feed, replies, likes, saves, blocks, follows, profiles, live chat, moderation & support."""
from __future__ import annotations

import asyncio
import json
import re
import time
from collections import defaultdict, deque
from typing import Any

from fastapi import Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import db, gifs

MAX_POST_LEN = 800
MAX_CHAT_LEN = 400
MAX_REPORT_REASON = 400
MAX_SUPPORT_SUBJECT = 160
MAX_SUPPORT_BODY = 2000
MAX_ATTACHED_POSITIONS = 5

CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
TAG_SUSPECT_RE = re.compile(r"<\s*/?\s*script\b", re.IGNORECASE)

# Simple in-process sliding-window rate limiter (single-process pilot).
_RATE_BUCKETS: dict[str, deque[float]] = defaultdict(deque)


def _check_rate_limit(key: str, limit: int, window_seconds: int) -> None:
    now = time.time()
    q = _RATE_BUCKETS[key]
    cutoff = now - window_seconds
    while q and q[0] < cutoff:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, f"Rate limit exceeded. Please wait before trying again.")
    q.append(now)


def _clean_text(raw: str, max_len: int, field_name: str, allow_empty: bool = False) -> str:
    text = CONTROL_CHARS_RE.sub("", (raw or "")).strip()
    if not text and not allow_empty:
        raise HTTPException(400, f"{field_name} cannot be empty.")
    if len(text) > max_len:
        raise HTTPException(400, f"{field_name} must be {max_len} characters or fewer.")
    if TAG_SUSPECT_RE.search(text):
        raise HTTPException(400, f"{field_name} contains disallowed script markup.")
    return text


def _public_handle(user_row: Any) -> str:
    name = str(user_row["name"] or "").strip()
    if name:
        return name
    return f"trader.{user_row['id']}"


def _resolve_verified_positions(
    con: Any, user_id: int, requested_market_ids: list[int] | None, target_type: str, target_id: str
) -> list[dict[str, Any]]:
    """Verify attached positions against the database — never trust client labels."""
    if not requested_market_ids:
        return []
    unique_ids = []
    for mid in requested_market_ids:
        try:
            n = int(mid)
            if n > 0 and n not in unique_ids:
                unique_ids.append(n)
        except (TypeError, ValueError):
            continue
    unique_ids = unique_ids[:MAX_ATTACHED_POSITIONS]
    if not unique_ids:
        return []
    placeholders = ",".join("?" for _ in unique_ids)
    rows = con.execute(
        f"SELECT p.market_id, p.yes, p.no, p.yes_cost_total, p.no_cost_total, "
        f"m.title, m.status, m.outcome "
        f"FROM positions p JOIN markets m ON m.id=p.market_id "
        f"WHERE p.user_id=? AND p.market_id IN ({placeholders})",
        [user_id, *unique_ids],
    ).fetchall()
    badges = []
    for r in rows:
        side = "yes" if r["yes"] > 0 else ("no" if r["no"] > 0 else None)
        if not side:
            continue
        qty = int(r[side])
        title_short = str(r["title"] or f"Market #{r['market_id']}")
        if len(title_short) > 36:
            title_short = title_short[:35] + "…"
        cost = r[f"{side}_cost_total"]
        chance_pct = _live_side_chance(con, int(r["market_id"]), side)
        badges.append(
            {
                "market_id": str(r["market_id"]),
                "label": f"{side.capitalize()} · {title_short}",
                "side": side,
                "contracts": qty,
                "cost_rwf": int(cost) if cost is not None else None,
                "chance_pct": chance_pct,
            }
        )
    return badges


def _live_side_chance(con: Any, market_id: int, side: str) -> int | None:
    """Canonical side chance: midpoint -> last trade -> one-sided ask/bid -> None."""
    from . import engine
    b = engine.book(con, market_id)
    yes_bid = b["yes"][0][0] if b["yes"] else None
    no_bid = b["no"][0][0] if b["no"] else None
    if yes_bid is not None and no_bid is not None:
        yes_chance = round((yes_bid + (100 - no_bid)) / 2)
    else:
        last_row = con.execute(
            "SELECT yes_price FROM trades WHERE market_id=? ORDER BY id DESC LIMIT 1",
            (market_id,),
        ).fetchone()
        if last_row is not None and last_row["yes_price"] is not None:
            yes_chance = int(last_row["yes_price"])
        elif no_bid is not None:
            yes_chance = 100 - no_bid
        elif yes_bid is not None:
            yes_chance = yes_bid
        else:
            return None
    yes_chance = max(0, min(100, int(yes_chance)))
    return yes_chance if side == "yes" else 100 - yes_chance


def _audit(con: Any, actor_id: int, action: str, target_type: str, target_id: int | None, details: dict[str, Any]) -> None:
    con.execute(
        "INSERT INTO admin_audit (actor_id, action, target_type, target_id, details, created) "
        "VALUES (?,?,?,?,?,?)",
        (actor_id, action, target_type, target_id, json.dumps(details), time.time()),
    )


class CreatePostIn(BaseModel):
    target_type: str = Field(default="market")  # market | event | nba_game | global
    target_id: str = Field(default="global")
    parent_id: int | None = None
    body: str = Field(default="")
    gif_url: str | None = None
    gif_title: str | None = None
    attach_market_ids: list[int] = Field(default_factory=list)


class ReportPostIn(BaseModel):
    reason: str = Field(min_length=3, max_length=MAX_REPORT_REASON)


class CreateChatIn(BaseModel):
    scope_type: str = Field(default="global")
    scope_id: str = Field(default="global")
    body: str = Field(default="")
    gif_url: str | None = None
    gif_title: str | None = None
    attach_market_ids: list[int] = Field(default_factory=list)


class SupportMessageIn(BaseModel):
    topic: str = Field(default="general", max_length=60)
    subject: str = Field(min_length=3, max_length=MAX_SUPPORT_SUBJECT)
    body: str = Field(min_length=10, max_length=MAX_SUPPORT_BODY)
    locale: str = Field(default="en")


class ModerationActionIn(BaseModel):
    reason: str = Field(default="Moderated by admin", max_length=400)
    days: int = Field(default=7, ge=1, le=365)


class SupportResolveIn(BaseModel):
    status: str = Field(default="resolved")
    admin_note: str = Field(default="", max_length=600)


def _serialize_post(
    con: Any,
    row: Any,
    viewer_id: int | None,
    include_replies: bool = True,
    blocked_ids: set[int] | None = None,
) -> dict[str, Any]:
    post_id = row["id"]
    likes_count = con.execute("SELECT COUNT(*) FROM social_likes WHERE post_id=?", (post_id,)).fetchone()[0]
    liked_by_me = False
    saved_by_me = False
    if viewer_id:
        liked_by_me = bool(
            con.execute(
                "SELECT 1 FROM social_likes WHERE post_id=? AND user_id=?",
                (post_id, viewer_id),
            ).fetchone()
        )
        saved_by_me = bool(
            con.execute(
                "SELECT 1 FROM social_saves WHERE post_id=? AND user_id=?",
                (post_id, viewer_id),
            ).fetchone()
        )
    positions = json.loads(row["position_json"]) if row["position_json"] else []
    for pos in positions:
        try:
            mid = int(pos.get("market_id"))
            side = "no" if pos.get("side") == "no" else "yes"
            pos["chance_pct"] = _live_side_chance(con, mid, side)
        except (TypeError, ValueError):
            pos["chance_pct"] = None
    replies: list[dict[str, Any]] = []
    reply_count = con.execute(
        "SELECT COUNT(*) FROM social_posts WHERE parent_id=? AND status='active'",
        (post_id,),
    ).fetchone()[0]
    if include_replies:
        rep_rows = con.execute(
            "SELECT p.*, u.name AS author_name FROM social_posts p "
            "JOIN users u ON u.id=p.author_id "
            "WHERE p.parent_id=? AND p.status='active' ORDER BY p.created ASC LIMIT 50",
            (post_id,),
        ).fetchall()
        for rep in rep_rows:
            if blocked_ids and rep["author_id"] in blocked_ids:
                continue
            replies.append(_serialize_post(con, rep, viewer_id, include_replies=False, blocked_ids=blocked_ids))
    return {
        "id": post_id,
        "target_type": row["target_type"],
        "target_id": row["target_id"],
        "parent_id": row["parent_id"],
        "author_id": row["author_id"],
        "author_handle": row["author_name"] or f"trader.{row['author_id']}",
        "body": row["body"],
        "gif_url": row["gif_url"],
        "gif_title": row["gif_title"],
        "positions": positions,
        "status": row["status"],
        "likes_count": likes_count,
        "reply_count": reply_count,
        "liked_by_me": liked_by_me,
        "saved_by_me": saved_by_me,
        "created": row["created"],
        "replies": replies,
    }


def _blocked_set(con: Any, viewer_id: int | None) -> set[int]:
    if not viewer_id:
        return set()
    rows = con.execute(
        "SELECT blocked_user_id FROM social_blocks WHERE blocker_id=?",
        (viewer_id,),
    ).fetchall()
    return {int(r["blocked_user_id"]) for r in rows}


def _optional_user(request: Request, con: Any, sha_fn: Any) -> Any | None:
    auth = request.headers.get("Authorization", "").strip()
    if len(auth) > 7 and auth[:7].lower() == "bearer ":
        token = auth[7:].strip()
    elif request.headers.get("X-Session-Transport", "").strip().lower() == "bearer":
        token = ""
    else:
        token = request.cookies.get("session", "")
    if not token:
        return None
    return con.execute(
        "SELECT u.*, s.admin_2fa_verified FROM sessions s JOIN users u ON u.id=s.user_id "
        "WHERE s.token_hash=? AND s.expires>?",
        (sha_fn(token), time.time()),
    ).fetchone()


def register_social_routes(app: Any, conn: Any, current: Any, admin_roles: Any, sha_fn: Any) -> None:
    """Register all Part 1 social, GIF, live chat, moderation & support endpoints."""

    @app.get("/api/social/gifs")
    def social_search_gifs(
        q: str = Query(default=""),
        limit: int = Query(default=12),
        user=Depends(current),
    ):
        return gifs.search_gifs(q, limit)

    @app.get("/api/social/posts")
    def list_social_posts(
        scope: str = Query(default="event"),
        target_type: str = Query(default="market"),
        target_id: str = Query(default="global"),
        author_id: int | None = Query(default=None),
        filter_mode: str = Query(default="all", alias="filter"),
        sort: str = Query(default="newest"),
        limit: int = Query(default=40, ge=1, le=100),
        user=Depends(current),
        con=Depends(conn),
    ):
        viewer_id = int(user["id"])
        blocked = _blocked_set(con, viewer_id)
        params: list[Any] = []
        where = ["p.status='active'"]

        if filter_mode == "saved":
            if not viewer_id:
                raise HTTPException(401, "Please sign in")
            where.append("EXISTS (SELECT 1 FROM social_saves sv WHERE sv.post_id=p.id AND sv.user_id=?)")
            params.append(viewer_id)
        elif filter_mode == "likes" and author_id:
            where.append("EXISTS (SELECT 1 FROM social_likes lk WHERE lk.post_id=p.id AND lk.user_id=?)")
            params.append(author_id)
        elif filter_mode == "replies" and author_id:
            where.append("p.parent_id IS NOT NULL AND p.author_id=?")
            params.append(author_id)
        else:
            where.append("p.parent_id IS NULL")
            if author_id:
                where.append("p.author_id=?")
                params.append(author_id)
            elif scope != "all":
                where.append("p.target_type=? AND p.target_id=?")
                params.extend([target_type, str(target_id)])

        order_sql = (
            "ORDER BY (SELECT COUNT(*) FROM social_likes lk WHERE lk.post_id=p.id) DESC, p.created DESC"
            if sort == "top"
            else "ORDER BY p.created DESC"
        )
        rows = con.execute(
            f"SELECT p.*, u.name AS author_name FROM social_posts p "
            f"JOIN users u ON u.id=p.author_id "
            f"WHERE {' AND '.join(where)} {order_sql} LIMIT ?",
            [*params, limit],
        ).fetchall()
        items = []
        for row in rows:
            if row["author_id"] in blocked:
                continue
            items.append(_serialize_post(con, row, viewer_id, include_replies=(filter_mode != "replies"), blocked_ids=blocked))
        total_count = len(items) + sum(int(it.get("reply_count") or 0) for it in items)
        return {"items": items, "total_count": total_count, "blocked_user_ids": sorted(blocked)}

    @app.post("/api/social/posts")
    def create_social_post(payload: CreatePostIn, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        is_reply = payload.parent_id is not None
        _check_rate_limit(
            f"social:{'reply' if is_reply else 'post'}:{uid}",
            15 if is_reply else 10,
            60,
        )
        if payload.gif_url and not gifs.is_allowed_gif_url(payload.gif_url):
            raise HTTPException(400, "GIF URL is not from an allowed provider.")
        body = _clean_text(payload.body, MAX_POST_LEN, "Comment", allow_empty=bool(payload.gif_url))
        target_type = (
            payload.target_type
            if payload.target_type in ("market", "event", "nba_game", "global", "cluster")
            else "market"
        )
        target_id = str(payload.target_id or "global")[:64]

        with db.tx(con):
            if is_reply:
                parent = con.execute(
                    "SELECT id, target_type, target_id, status FROM social_posts WHERE id=?",
                    (payload.parent_id,),
                ).fetchone()
                if not parent or parent["status"] != "active":
                    raise HTTPException(404, "Parent comment not found.")
                target_type = parent["target_type"]
                target_id = parent["target_id"]
            elif target_type == "cluster":
                if not target_id.isdigit():
                    raise HTTPException(404, "Story not found.")
                sc = con.execute(
                    "SELECT id, status FROM story_clusters WHERE id=?",
                    (int(target_id),),
                ).fetchone()
                if not sc or sc["status"] != "published":
                    raise HTTPException(404, "Story not found.")
            positions = _resolve_verified_positions(
                con, uid, payload.attach_market_ids, target_type, target_id
            )
            cur = con.execute(
                "INSERT INTO social_posts "
                "(target_type, target_id, parent_id, author_id, body, gif_url, gif_title, position_json, status, created) "
                "VALUES (?,?,?,?,?,?,?,?,'active',?)",
                (
                    target_type,
                    target_id,
                    payload.parent_id,
                    uid,
                    body,
                    payload.gif_url,
                    (payload.gif_title or "")[:120] if payload.gif_url else None,
                    json.dumps(positions) if positions else None,
                    time.time(),
                ),
            )
            row = con.execute(
                "SELECT p.*, u.name AS author_name FROM social_posts p "
                "JOIN users u ON u.id=p.author_id WHERE p.id=?",
                (cur.lastrowid,),
            ).fetchone()
        return _serialize_post(con, row, uid, include_replies=True)

    @app.post("/api/social/posts/{post_id}/like")
    def toggle_like(post_id: int, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        _check_rate_limit(f"social:like:{uid}", 60, 60)
        with db.tx(con):
            post = con.execute("SELECT id FROM social_posts WHERE id=? AND status='active'", (post_id,)).fetchone()
            if not post:
                raise HTTPException(404, "Post not found")
            existing = con.execute(
                "SELECT 1 FROM social_likes WHERE post_id=? AND user_id=?",
                (post_id, uid),
            ).fetchone()
            if existing:
                con.execute("DELETE FROM social_likes WHERE post_id=? AND user_id=?", (post_id, uid))
                liked = False
            else:
                con.execute(
                    "INSERT INTO social_likes (post_id, user_id, created) VALUES (?,?,?)",
                    (post_id, uid, time.time()),
                )
                liked = True
            count = con.execute("SELECT COUNT(*) FROM social_likes WHERE post_id=?", (post_id,)).fetchone()[0]
        return {"post_id": post_id, "liked_by_me": liked, "likes_count": count}

    @app.post("/api/social/posts/{post_id}/save")
    def toggle_save(post_id: int, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        _check_rate_limit(f"social:save:{uid}", 60, 60)
        with db.tx(con):
            post = con.execute("SELECT id FROM social_posts WHERE id=? AND status='active'", (post_id,)).fetchone()
            if not post:
                raise HTTPException(404, "Post not found")
            existing = con.execute(
                "SELECT 1 FROM social_saves WHERE post_id=? AND user_id=?",
                (post_id, uid),
            ).fetchone()
            if existing:
                con.execute("DELETE FROM social_saves WHERE post_id=? AND user_id=?", (post_id, uid))
                saved = False
            else:
                con.execute(
                    "INSERT INTO social_saves (post_id, user_id, created) VALUES (?,?,?)",
                    (post_id, uid, time.time()),
                )
                saved = True
        return {"post_id": post_id, "saved_by_me": saved}

    @app.post("/api/social/posts/{post_id}/report")
    def report_post(post_id: int, payload: ReportPostIn, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        _check_rate_limit(f"social:report:{uid}", 10, 60)
        reason = _clean_text(payload.reason, MAX_REPORT_REASON, "Report reason")
        with db.tx(con):
            post = con.execute("SELECT id FROM social_posts WHERE id=?", (post_id,)).fetchone()
            if not post:
                raise HTTPException(404, "Post not found")
            existing = con.execute(
                "SELECT id FROM social_reports WHERE post_id=? AND reporter_id=? AND status='open'",
                (post_id, uid),
            ).fetchone()
            if existing:
                return {"ok": True, "report_id": existing["id"], "already_reported": True}
            cur = con.execute(
                "INSERT INTO social_reports (post_id, target_type, cluster_id, reporter_id, reason, status, created) "
                "VALUES (?,'post',NULL,?,?,'open',?)",
                (post_id, uid, reason, time.time()),
            )
        return {"ok": True, "report_id": cur.lastrowid, "status": "open"}

    @app.delete("/api/social/posts/{post_id}")
    def delete_own_post(post_id: int, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        is_admin = bool(user["is_admin"]) if "is_admin" in user.keys() else False
        with db.tx(con):
            post = con.execute(
                "SELECT id, author_id, status FROM social_posts WHERE id=?",
                (post_id,),
            ).fetchone()
            if not post or post["status"] != "active":
                raise HTTPException(404, "Comment not found")
            if int(post["author_id"]) != uid and not is_admin:
                raise HTTPException(403, "You can only delete your own comments")
            con.execute(
                "UPDATE social_posts SET status='hidden', hidden_reason='deleted_by_author', hidden_by=?, hidden_at=? WHERE id=?",
                (uid, time.time(), post_id),
            )
            con.execute(
                "UPDATE social_posts SET status='hidden', hidden_reason='parent_deleted', hidden_by=?, hidden_at=? WHERE parent_id=? AND status='active'",
                (uid, time.time(), post_id),
            )
        return {"ok": True, "post_id": post_id, "status": "hidden"}

    @app.post("/api/social/stories/{cluster_id}/like")
    def toggle_story_like(cluster_id: int, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        _check_rate_limit(f"social:story_like:{uid}", 60, 60)
        with db.tx(con):
            sc = con.execute(
                "SELECT id FROM story_clusters WHERE id=? AND status='published' AND merged_into_cluster_id IS NULL",
                (cluster_id,),
            ).fetchone()
            if not sc:
                raise HTTPException(404, "Story not found")
            existing = con.execute(
                "SELECT 1 FROM social_story_likes WHERE cluster_id=? AND user_id=?",
                (cluster_id, uid),
            ).fetchone()
            if existing:
                con.execute(
                    "DELETE FROM social_story_likes WHERE cluster_id=? AND user_id=?",
                    (cluster_id, uid),
                )
                liked = False
            else:
                con.execute(
                    "INSERT INTO social_story_likes (cluster_id, user_id, created) VALUES (?,?,?)",
                    (cluster_id, uid, time.time()),
                )
                liked = True
            count = con.execute(
                "SELECT COUNT(*) FROM social_story_likes WHERE cluster_id=?",
                (cluster_id,),
            ).fetchone()[0]
        return {"cluster_id": cluster_id, "liked_by_me": liked, "likes_count": int(count or 0)}

    @app.post("/api/social/stories/{cluster_id}/save")
    def toggle_story_save(cluster_id: int, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        _check_rate_limit(f"social:story_save:{uid}", 60, 60)
        with db.tx(con):
            sc = con.execute(
                "SELECT id FROM story_clusters WHERE id=? AND status='published' AND merged_into_cluster_id IS NULL",
                (cluster_id,),
            ).fetchone()
            if not sc:
                raise HTTPException(404, "Story not found")
            existing = con.execute(
                "SELECT 1 FROM social_story_saves WHERE cluster_id=? AND user_id=?",
                (cluster_id, uid),
            ).fetchone()
            if existing:
                con.execute(
                    "DELETE FROM social_story_saves WHERE cluster_id=? AND user_id=?",
                    (cluster_id, uid),
                )
                saved = False
            else:
                con.execute(
                    "INSERT INTO social_story_saves (cluster_id, user_id, created) VALUES (?,?,?)",
                    (cluster_id, uid, time.time()),
                )
                saved = True
            count = con.execute(
                "SELECT COUNT(*) FROM social_story_saves WHERE cluster_id=?",
                (cluster_id,),
            ).fetchone()[0]
        return {"cluster_id": cluster_id, "saved_by_me": saved, "saves_count": int(count or 0)}

    @app.post("/api/social/stories/{cluster_id}/report")
    def report_story(cluster_id: int, payload: ReportPostIn, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        _check_rate_limit(f"social:story_report:{uid}", 10, 60)
        reason = _clean_text(payload.reason, MAX_REPORT_REASON, "Report reason")
        with db.tx(con):
            sc = con.execute("SELECT id FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
            if not sc:
                raise HTTPException(404, "Story not found")
            existing = con.execute(
                "SELECT id FROM social_reports WHERE target_type='cluster' AND cluster_id=? AND reporter_id=? AND status='open'",
                (cluster_id, uid),
            ).fetchone()
            if existing:
                return {"ok": True, "report_id": existing["id"], "already_reported": True}
            cur = con.execute(
                "INSERT INTO social_reports (post_id, target_type, cluster_id, reporter_id, reason, status, created) "
                "VALUES (NULL,'cluster',?,?,?,'open',?)",
                (cluster_id, uid, reason, time.time()),
            )
        return {"ok": True, "report_id": cur.lastrowid, "status": "open"}

    @app.get("/api/social/blocks")
    def list_blocks(user=Depends(current), con=Depends(conn)):
        rows = con.execute(
            "SELECT b.blocked_user_id, u.name, b.created FROM social_blocks b "
            "JOIN users u ON u.id=b.blocked_user_id WHERE b.blocker_id=? ORDER BY b.created DESC",
            (user["id"],),
        ).fetchall()
        return [
            {
                "user_id": int(r["blocked_user_id"]),
                "handle": r["name"] or f"trader.{r['blocked_user_id']}",
                "created": r["created"],
            }
            for r in rows
        ]

    @app.post("/api/social/blocks/{target_user_id}")
    def block_user(target_user_id: int, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        if target_user_id == uid:
            raise HTTPException(400, "You cannot block yourself.")
        with db.tx(con):
            target = con.execute("SELECT id FROM users WHERE id=?", (target_user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "User not found")
            con.execute(
                "INSERT OR IGNORE INTO social_blocks (blocker_id, blocked_user_id, created) VALUES (?,?,?)",
                (uid, target_user_id, time.time()),
            )
        return {"ok": True, "blocked_user_id": target_user_id}

    @app.delete("/api/social/blocks/{target_user_id}")
    def unblock_user(target_user_id: int, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            con.execute(
                "DELETE FROM social_blocks WHERE blocker_id=? AND blocked_user_id=?",
                (user["id"], target_user_id),
            )
        return {"ok": True, "blocked_user_id": target_user_id}

    @app.post("/api/social/follows/{target_user_id}")
    def follow_user(target_user_id: int, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        if target_user_id == uid:
            raise HTTPException(400, "You cannot follow yourself.")
        with db.tx(con):
            target = con.execute("SELECT id FROM users WHERE id=?", (target_user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "User not found")
            con.execute(
                "INSERT OR IGNORE INTO social_follows (follower_id, followed_user_id, created) VALUES (?,?,?)",
                (uid, target_user_id, time.time()),
            )
        return {"ok": True, "followed_user_id": target_user_id}

    @app.delete("/api/social/follows/{target_user_id}")
    def unfollow_user(target_user_id: int, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            con.execute(
                "DELETE FROM social_follows WHERE follower_id=? AND followed_user_id=?",
                (user["id"], target_user_id),
            )
        return {"ok": True, "followed_user_id": target_user_id}

    @app.get("/api/social/profiles/{user_ref}")
    def get_social_profile(user_ref: str, user=Depends(current), con=Depends(conn)):
        viewer_id = int(user["id"])
        if user_ref.isdigit():
            target = con.execute(
                "SELECT id, name, created FROM users WHERE id=? AND is_admin=0 AND is_bot=0",
                (int(user_ref),),
            ).fetchone()
        else:
            target = con.execute(
                "SELECT id, name, created FROM users WHERE LOWER(name)=LOWER(?) AND is_admin=0 AND is_bot=0",
                (user_ref,),
            ).fetchone()
        if not target:
            raise HTTPException(404, "Trader profile not found")
        tid = int(target["id"])
        followers = con.execute("SELECT COUNT(*) FROM social_follows WHERE followed_user_id=?", (tid,)).fetchone()[0]
        following = con.execute("SELECT COUNT(*) FROM social_follows WHERE follower_id=?", (tid,)).fetchone()[0]
        posts_count = con.execute(
            "SELECT COUNT(*) FROM social_posts WHERE author_id=? AND parent_id IS NULL AND status='active'",
            (tid,),
        ).fetchone()[0]
        is_following = bool(
            con.execute(
                "SELECT 1 FROM social_follows WHERE follower_id=? AND followed_user_id=?",
                (viewer_id, tid),
            ).fetchone()
        )
        rec_rows = con.execute(
            "SELECT u.id, u.name, COUNT(p.id) AS post_count FROM users u "
            "LEFT JOIN social_posts p ON p.author_id=u.id AND p.status='active' "
            "WHERE u.id<>? AND u.is_admin=0 AND u.is_bot=0 "
            "GROUP BY u.id ORDER BY post_count DESC, u.id ASC LIMIT 5",
            (tid,),
        ).fetchall()
        recommended = [
            {
                "user_id": int(r["id"]),
                "handle": r["name"] or f"trader.{r['id']}",
                "posts_count": int(r["post_count"]),
                "is_following": bool(
                    con.execute(
                        "SELECT 1 FROM social_follows WHERE follower_id=? AND followed_user_id=?",
                        (viewer_id, r["id"]),
                    ).fetchone()
                ),
            }
            for r in rec_rows
        ]
        return {
            "user_id": tid,
            "handle": _public_handle(target),
            "followers": followers,
            "following": following,
            "posts_count": posts_count,
            "is_following": is_following,
            "joined": target["created"] if viewer_id == tid else None,
            "recommended": recommended,
        }

    @app.get("/api/social/activity")
    def get_social_activity(
        scope: str = Query(default="event"),
        market_id: int | None = Query(default=None),
        min_amount: int = Query(default=0, ge=0),
        limit: int = Query(default=40, ge=1, le=100),
        user=Depends(current),
        con=Depends(conn),
    ):
        where = ["1=1"]
        params: list[Any] = []
        if scope != "all" and market_id:
            where.append("t.market_id=?")
            params.append(market_id)
        if min_amount > 0:
            where.append("(t.qty * t.yes_price) >= ?")
            params.append(min_amount)
        rows = con.execute(
            f"SELECT t.id, t.market_id, t.yes_price, t.qty, t.created, m.title, "
            f"o.side AS taker_side "
            f"FROM trades t JOIN markets m ON m.id=t.market_id "
            f"LEFT JOIN orders o ON o.id=t.taker_order "
            f"WHERE {' AND '.join(where)} ORDER BY t.created DESC LIMIT ?",
            [*params, limit],
        ).fetchall()
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "market_id": str(r["market_id"]),
                    "title": r["title"],
                    "side": r["taker_side"] or "yes",
                    "contracts": int(r["qty"]),
                    "price_rwf": int(r["yes_price"] if (r["taker_side"] or "yes") == "yes" else 100 - r["yes_price"]),
                    "amount_rwf": int(r["qty"] * (r["yes_price"] if (r["taker_side"] or "yes") == "yes" else 100 - r["yes_price"])),
                    "created": r["created"],
                }
                for r in rows
            ]
        }

    @app.get("/api/social/chat")
    def list_chat(
        scope_type: str = Query(default="global"),
        scope_id: str = Query(default="global"),
        after_id: int = Query(default=0, ge=0),
        limit: int = Query(default=60, ge=1, le=120),
        user=Depends(current),
        con=Depends(conn),
    ):
        blocked = _blocked_set(con, int(user["id"]))
        rows = con.execute(
            "SELECT c.*, u.name AS author_name FROM social_chat_messages c "
            "JOIN users u ON u.id=c.author_id "
            "WHERE c.scope_type=? AND c.scope_id=? AND c.status='active' AND c.id>? "
            "ORDER BY c.id DESC LIMIT ?",
            (scope_type, str(scope_id), after_id, limit),
        ).fetchall()
        items = []
        for r in reversed(rows):
            if r["author_id"] in blocked:
                continue
            items.append(
                {
                    "id": int(r["id"]),
                    "scope_type": r["scope_type"],
                    "scope_id": r["scope_id"],
                    "author_id": int(r["author_id"]),
                    "author_handle": r["author_name"] or f"trader.{r['author_id']}",
                    "body": r["body"],
                    "gif_url": r["gif_url"],
                    "gif_title": r["gif_title"],
                    "positions": json.loads(r["position_json"]) if r["position_json"] else [],
                    "created": r["created"],
                }
            )
        members_count = con.execute(
            "SELECT COUNT(DISTINCT author_id) FROM social_chat_messages WHERE scope_type=? AND scope_id=?",
            (scope_type, str(scope_id)),
        ).fetchone()[0]
        return {"items": items, "members_count": max(1, int(members_count))}

    @app.post("/api/social/chat")
    def post_chat(payload: CreateChatIn, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        _check_rate_limit(f"social:chat:{uid}", 25, 60)
        if payload.gif_url and not gifs.is_allowed_gif_url(payload.gif_url):
            raise HTTPException(400, "GIF URL is not from an allowed provider.")
        body = _clean_text(payload.body, MAX_CHAT_LEN, "Message", allow_empty=bool(payload.gif_url))
        scope_type = payload.scope_type if payload.scope_type in ("market", "event", "nba_game", "global") else "global"
        scope_id = str(payload.scope_id or "global")[:64]
        with db.tx(con):
            positions = _resolve_verified_positions(con, uid, payload.attach_market_ids, scope_type, scope_id)
            cur = con.execute(
                "INSERT INTO social_chat_messages "
                "(scope_type, scope_id, author_id, body, gif_url, gif_title, position_json, status, created) "
                "VALUES (?,?,?,?,?,?,?,'active',?)",
                (
                    scope_type,
                    scope_id,
                    uid,
                    body,
                    payload.gif_url,
                    (payload.gif_title or "")[:120] if payload.gif_url else None,
                    json.dumps(positions) if positions else None,
                    time.time(),
                ),
            )
            r = con.execute(
                "SELECT c.*, u.name AS author_name FROM social_chat_messages c "
                "JOIN users u ON u.id=c.author_id WHERE c.id=?",
                (cur.lastrowid,),
            ).fetchone()
        return {
            "id": int(r["id"]),
            "scope_type": r["scope_type"],
            "scope_id": r["scope_id"],
            "author_id": int(r["author_id"]),
            "author_handle": r["author_name"] or f"trader.{r['author_id']}",
            "body": r["body"],
            "gif_url": r["gif_url"],
            "gif_title": r["gif_title"],
            "positions": json.loads(r["position_json"]) if r["position_json"] else [],
            "created": r["created"],
        }

    @app.get("/api/social/stream")
    async def social_stream(
        request: Request,
        target_type: str = Query(default="market"),
        target_id: str = Query(default="global"),
    ):
        """Lightweight SSE heartbeat notifying clients to refresh social posts & chat."""
        gen_conn = conn()
        con_auth = next(gen_conn)
        try:
            viewer = _optional_user(request, con_auth, sha_fn)
            if not viewer:
                raise HTTPException(401, "Please sign in")
        finally:
            try:
                next(gen_conn)
            except StopIteration:
                pass
        async def gen():
            last_sig = None
            while True:
                if await request.is_disconnected():
                    break
                con_local = db.connect(request.app.state.db_path) if hasattr(request.app.state, "db_path") else None
                try:
                    if con_local is not None:
                        p_max = con_local.execute(
                            "SELECT COALESCE(MAX(id),0), COUNT(*) FROM social_posts WHERE target_type=? AND target_id=? AND status='active'",
                            (target_type, str(target_id)),
                        ).fetchone()
                        c_max = con_local.execute(
                            "SELECT COALESCE(MAX(id),0), COUNT(*) FROM social_chat_messages WHERE scope_type=? AND scope_id=? AND status='active'",
                            (target_type, str(target_id)),
                        ).fetchone()
                        sig = f"{p_max[0]}:{p_max[1]}:{c_max[0]}:{c_max[1]}"
                    else:
                        sig = str(int(time.time() // 5))
                finally:
                    if con_local is not None:
                        con_local.close()
                if sig != last_sig:
                    last_sig = sig
                    yield f"event: social_update\ndata: {json.dumps({'sig': sig, 'target_type': target_type, 'target_id': target_id})}\n\n"
                else:
                    yield ": keepalive\n\n"
                await asyncio.sleep(4)

        return StreamingResponse(gen(), media_type="text/event-stream")

    # ---- Support Messages (User -> Admin) ----
    @app.post("/api/support/messages")
    def create_support_message(payload: SupportMessageIn, user=Depends(current), con=Depends(conn)):
        uid = int(user["id"])
        _check_rate_limit(f"support:create:{uid}", 5, 3600)
        subject = _clean_text(payload.subject, MAX_SUPPORT_SUBJECT, "Subject")
        body = _clean_text(payload.body, MAX_SUPPORT_BODY, "Message")
        locale = payload.locale if payload.locale in ("en", "fr", "rw") else "en"
        topic = (payload.topic or "general").strip()[:60]
        with db.tx(con):
            cur = con.execute(
                "INSERT INTO support_messages "
                "(user_id, topic, subject, body, locale, status, created) "
                "VALUES (?,?,?,?,?,'open',?)",
                (uid, topic, subject, body, locale, time.time()),
            )
            row = con.execute("SELECT * FROM support_messages WHERE id=?", (cur.lastrowid,)).fetchone()
        return {
            "id": int(row["id"]),
            "topic": row["topic"],
            "subject": row["subject"],
            "body": row["body"],
            "locale": row["locale"],
            "status": row["status"],
            "created": row["created"],
        }

    @app.get("/api/support/messages")
    def list_my_support_messages(user=Depends(current), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM support_messages WHERE user_id=? ORDER BY created DESC LIMIT 50",
            (user["id"],),
        ).fetchall()
        return [
            {
                "id": int(r["id"]),
                "topic": r["topic"],
                "subject": r["subject"],
                "body": r["body"],
                "locale": r["locale"],
                "status": r["status"],
                "admin_note": r["admin_note"] or "",
                "created": r["created"],
                "resolved_at": r["resolved_at"],
            }
            for r in rows
        ]

    # ---- Admin Moderation Queue & Support Inbox ----
    @app.get("/api/admin/moderation/queue")
    def admin_moderation_queue(
        user=Depends(admin_roles("cap:moderation_read")),
        con=Depends(conn),
    ):
        rows = con.execute(
            "SELECT r.id AS report_id, r.reason, r.status AS report_status, r.created AS reported_at, "
            "r.target_type AS report_target_type, r.cluster_id AS report_cluster_id, "
            "rep_u.name AS reporter_name, r.reporter_id, "
            "p.id AS post_id, p.target_type AS post_target_type, p.target_id AS post_target_id, "
            "p.body AS post_body, p.gif_url, p.status AS post_status, "
            "p.author_id, auth_u.name AS author_name, auth_u.excluded_until, p.created AS post_created, "
            "sc.title_en AS cluster_title, sc.summary_en AS cluster_summary, sc.category AS cluster_category, "
            "sc.status AS cluster_status, sc.published_at AS cluster_published_at "
            "FROM social_reports r "
            "JOIN users rep_u ON rep_u.id=r.reporter_id "
            "LEFT JOIN social_posts p ON p.id=r.post_id "
            "LEFT JOIN users auth_u ON auth_u.id=p.author_id "
            "LEFT JOIN story_clusters sc ON sc.id=r.cluster_id "
            "ORDER BY CASE WHEN r.status='open' THEN 0 ELSE 1 END, r.created DESC LIMIT 100"
        ).fetchall()
        out = []
        now = time.time()
        for r in rows:
            is_cluster = r["report_target_type"] == "cluster" or r["report_cluster_id"] is not None
            cid = int(r["report_cluster_id"]) if r["report_cluster_id"] is not None else None
            pid = int(r["post_id"]) if r["post_id"] is not None else None
            if is_cluster:
                out.append({
                    "report_id": int(r["report_id"]),
                    "target_kind": "cluster",
                    "reason": r["reason"],
                    "report_status": r["report_status"],
                    "reported_at": r["reported_at"],
                    "reporter_id": int(r["reporter_id"]),
                    "reporter_handle": r["reporter_name"] or f"trader.{r['reporter_id']}",
                    "post_id": None,
                    "cluster_id": cid,
                    "cluster_title": r["cluster_title"] or (f"Story #{cid}" if cid else "Story"),
                    "cluster_category": r["cluster_category"] or "",
                    "cluster_status": r["cluster_status"] or "published",
                    "target_type": "cluster",
                    "target_id": str(cid or ""),
                    "body": r["cluster_title"] or r["cluster_summary"] or "",
                    "gif_url": None,
                    "post_status": r["cluster_status"] or "published",
                    "author_id": None,
                    "author_handle": "Discovery",
                    "author_suspended": False,
                    "post_created": r["cluster_published_at"] or r["reported_at"],
                })
            else:
                out.append({
                    "report_id": int(r["report_id"]),
                    "target_kind": "post",
                    "reason": r["reason"],
                    "report_status": r["report_status"],
                    "reported_at": r["reported_at"],
                    "reporter_id": int(r["reporter_id"]),
                    "reporter_handle": r["reporter_name"] or f"trader.{r['reporter_id']}",
                    "post_id": pid,
                    "cluster_id": int(r["post_target_id"]) if r["post_target_type"] == "cluster" and str(r["post_target_id"]).isdigit() else None,
                    "target_type": r["post_target_type"] or "market",
                    "target_id": r["post_target_id"] or "",
                    "body": r["post_body"] or "",
                    "gif_url": r["gif_url"],
                    "post_status": r["post_status"] or "active",
                    "author_id": int(r["author_id"]) if r["author_id"] is not None else None,
                    "author_handle": r["author_name"] or (f"trader.{r['author_id']}" if r["author_id"] else "user"),
                    "author_suspended": float(r["excluded_until"] or 0) > now,
                    "post_created": r["post_created"] or r["reported_at"],
                })
        return out

    @app.post("/api/admin/moderation/posts/{post_id}/hide")
    def admin_hide_post(
        post_id: int,
        payload: ModerationActionIn,
        user=Depends(admin_roles("cap:moderation_write")),
        con=Depends(conn),
    ):
        reason = _clean_text(payload.reason, 400, "Reason")
        with db.tx(con):
            post = con.execute("SELECT id, status FROM social_posts WHERE id=?", (post_id,)).fetchone()
            if not post:
                raise HTTPException(404, "Post not found")
            con.execute(
                "UPDATE social_posts SET status='hidden', hidden_reason=?, hidden_by=?, hidden_at=? WHERE id=?",
                (reason, user["id"], time.time(), post_id),
            )
            con.execute(
                "UPDATE social_reports SET status='resolved', resolved_by=?, resolved_at=?, note=? "
                "WHERE post_id=? AND status='open'",
                (user["id"], time.time(), reason, post_id),
            )
            _audit(con, int(user["id"]), "moderation.post_hidden", "social_post", post_id, {"reason": reason})
        return {"ok": True, "post_id": post_id, "status": "hidden"}

    @app.post("/api/admin/moderation/posts/{post_id}/restore")
    def admin_restore_post(
        post_id: int,
        payload: ModerationActionIn,
        user=Depends(admin_roles("cap:moderation_write")),
        con=Depends(conn),
    ):
        reason = _clean_text(payload.reason, 400, "Reason")
        with db.tx(con):
            post = con.execute("SELECT id FROM social_posts WHERE id=?", (post_id,)).fetchone()
            if not post:
                raise HTTPException(404, "Post not found")
            con.execute(
                "UPDATE social_posts SET status='active', hidden_reason=NULL, hidden_by=NULL, hidden_at=NULL WHERE id=?",
                (post_id,),
            )
            _audit(con, int(user["id"]), "moderation.post_restored", "social_post", post_id, {"reason": reason})
        return {"ok": True, "post_id": post_id, "status": "active"}

    @app.post("/api/admin/moderation/clusters/{cluster_id}/hide")
    def admin_hide_cluster(
        cluster_id: int,
        payload: ModerationActionIn,
        user=Depends(admin_roles("cap:moderation_write")),
        con=Depends(conn),
    ):
        from . import discovery_search

        reason = _clean_text(payload.reason, 400, "Reason")
        now = time.time()
        with db.tx(con):
            sc = con.execute("SELECT id, status FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
            if not sc:
                raise HTTPException(404, "Story not found")
            con.execute(
                "UPDATE story_clusters SET status='retracted', last_updated_at=? WHERE id=?",
                (now, cluster_id),
            )
            con.execute("UPDATE content_items SET status='retracted' WHERE cluster_id=?", (cluster_id,))
            con.execute(
                "UPDATE social_reports SET status='resolved', resolved_by=?, resolved_at=?, note=? "
                "WHERE target_type='cluster' AND cluster_id=? AND status='open'",
                (user["id"], now, reason, cluster_id),
            )
            con.execute(
                "INSERT INTO content_revisions "
                "(target_type, target_id, action, actor_type, actor_id, before_json, after_json, reason, created_at) "
                "VALUES ('cluster', ?, 'retract', 'human', ?, ?, ?, ?, ?)",
                (
                    cluster_id,
                    user["id"],
                    json.dumps({"status": sc["status"]}),
                    json.dumps({"status": "retracted"}),
                    reason,
                    now,
                ),
            )
            _audit(con, int(user["id"]), "moderation.cluster_hidden", "story_cluster", cluster_id, {"reason": reason})
        discovery_search.invalidate_discovery_cache("moderation_cluster_hidden", cluster_id=cluster_id)
        return {"ok": True, "cluster_id": cluster_id, "status": "retracted"}

    @app.post("/api/admin/moderation/clusters/{cluster_id}/restore")
    def admin_restore_cluster(
        cluster_id: int,
        payload: ModerationActionIn,
        user=Depends(admin_roles("cap:moderation_write")),
        con=Depends(conn),
    ):
        from . import discovery_search

        reason = _clean_text(payload.reason, 400, "Reason")
        now = time.time()
        with db.tx(con):
            sc = con.execute("SELECT id, status, published_at FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
            if not sc:
                raise HTTPException(404, "Story not found")
            pub_ts = sc["published_at"] if sc["published_at"] is not None else now
            con.execute(
                "UPDATE story_clusters SET status='published', published_at=?, last_updated_at=? WHERE id=?",
                (pub_ts, now, cluster_id),
            )
            con.execute("UPDATE content_items SET status='published' WHERE cluster_id=?", (cluster_id,))
            con.execute(
                "INSERT INTO content_revisions "
                "(target_type, target_id, action, actor_type, actor_id, before_json, after_json, reason, created_at) "
                "VALUES ('cluster', ?, 'approve', 'human', ?, ?, ?, ?, ?)",
                (
                    cluster_id,
                    user["id"],
                    json.dumps({"status": sc["status"]}),
                    json.dumps({"status": "published"}),
                    reason,
                    now,
                ),
            )
            _audit(con, int(user["id"]), "moderation.cluster_restored", "story_cluster", cluster_id, {"reason": reason})
        discovery_search.invalidate_discovery_cache("moderation_cluster_restored", cluster_id=cluster_id)
        return {"ok": True, "cluster_id": cluster_id, "status": "published"}

    @app.post("/api/admin/moderation/reports/{report_id}/dismiss")
    def admin_dismiss_report(
        report_id: int,
        payload: ModerationActionIn,
        user=Depends(admin_roles("cap:moderation_write")),
        con=Depends(conn),
    ):
        reason = _clean_text(payload.reason, 400, "Reason")
        with db.tx(con):
            rep = con.execute("SELECT id, post_id, cluster_id FROM social_reports WHERE id=?", (report_id,)).fetchone()
            if not rep:
                raise HTTPException(404, "Report not found")
            con.execute(
                "UPDATE social_reports SET status='dismissed', resolved_by=?, resolved_at=?, note=? WHERE id=?",
                (user["id"], time.time(), reason, report_id),
            )
            _audit(
                con,
                int(user["id"]),
                "moderation.report_dismissed",
                "social_report",
                report_id,
                {
                    "post_id": int(rep["post_id"]) if rep["post_id"] is not None else None,
                    "cluster_id": int(rep["cluster_id"]) if rep["cluster_id"] is not None else None,
                    "reason": reason,
                },
            )
        return {"ok": True, "report_id": report_id, "status": "dismissed"}

    @app.post("/api/admin/moderation/users/{target_user_id}/suspend")
    def admin_suspend_social_user(
        target_user_id: int,
        payload: ModerationActionIn,
        user=Depends(admin_roles("cap:moderation_write")),
        con=Depends(conn),
    ):
        reason = _clean_text(payload.reason, 400, "Reason")
        until = time.time() + payload.days * 86400
        with db.tx(con):
            target = con.execute("SELECT id FROM users WHERE id=?", (target_user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "User not found")
            con.execute("UPDATE users SET excluded_until=? WHERE id=?", (until, target_user_id))
            con.execute("DELETE FROM sessions WHERE user_id=?", (target_user_id,))
            _audit(
                con,
                int(user["id"]),
                "moderation.user_suspended",
                "user",
                target_user_id,
                {"days": payload.days, "reason": reason, "excluded_until": until},
            )
        return {"ok": True, "user_id": target_user_id, "excluded_until": until}

    @app.get("/api/admin/support/messages")
    def admin_list_support(
        user=Depends(admin_roles("cap:support_inbox_read")),
        con=Depends(conn),
    ):
        rows = con.execute(
            "SELECT s.*, u.name AS user_name, u.phone FROM support_messages s "
            "JOIN users u ON u.id=s.user_id "
            "ORDER BY CASE WHEN s.status='open' THEN 0 ELSE 1 END, s.created DESC LIMIT 100"
        ).fetchall()
        return [
            {
                "id": int(r["id"]),
                "user_id": int(r["user_id"]),
                "user_handle": r["user_name"] or f"trader.{r['user_id']}",
                "phone": r["phone"],
                "topic": r["topic"],
                "subject": r["subject"],
                "body": r["body"],
                "locale": r["locale"],
                "status": r["status"],
                "admin_note": r["admin_note"] or "",
                "created": r["created"],
                "resolved_at": r["resolved_at"],
            }
            for r in rows
        ]

    @app.post("/api/admin/support/messages/{message_id}/resolve")
    def admin_resolve_support(
        message_id: int,
        payload: SupportResolveIn,
        user=Depends(admin_roles("cap:support_inbox_write")),
        con=Depends(conn),
    ):
        status = payload.status if payload.status in ("in_progress", "resolved") else "resolved"
        note = _clean_text(payload.admin_note, 600, "Admin note", allow_empty=True)
        with db.tx(con):
            row = con.execute("SELECT id FROM support_messages WHERE id=?", (message_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Support message not found")
            resolved_at = time.time() if status == "resolved" else None
            con.execute(
                "UPDATE support_messages SET status=?, admin_note=?, resolved_by=?, resolved_at=? WHERE id=?",
                (status, note, user["id"], resolved_at, message_id),
            )
            _audit(
                con,
                int(user["id"]),
                "support.message_updated",
                "support_message",
                message_id,
                {"status": status, "note": note},
            )
        return {"ok": True, "id": message_id, "status": status}

    @app.get("/api/social/chat/rooms")
    def list_chat_rooms(
        user=Depends(current),
        con=Depends(conn),
    ):
        viewer_id = int(user["id"])
        rows = con.execute(
            "SELECT r.*, (SELECT COUNT(*) FROM social_chat_members m WHERE m.room_id=r.id) AS members_count "
            "FROM social_chat_rooms r ORDER BY r.created ASC LIMIT 50"
        ).fetchall()
        joined_ids: set[str] = set()
        if viewer_id:
            joined_rows = con.execute(
                "SELECT room_id FROM social_chat_members WHERE user_id=?",
                (viewer_id,),
            ).fetchall()
            joined_ids = {str(x["room_id"]) for x in joined_rows}
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "name": str(r["name"]),
                    "category": str(r["category"]),
                    "description": str(r["description"] or ""),
                    "scope_type": str(r["scope_type"]),
                    "scope_id": str(r["scope_id"]),
                    "members_count": int(r["members_count"] or 0),
                    "is_joined": str(r["id"]) in joined_ids,
                }
                for r in rows
            ]
        }

    @app.post("/api/social/chat/rooms")
    def create_chat_room(
        payload: dict[str, Any],
        user=Depends(current),
        con=Depends(conn),
    ):
        _check_rate_limit(f"room:{user['id']}", 5, 3600)
        name = _clean_text(str(payload.get("name") or ""), 48, "Room name")
        if len(name) < 3:
            raise HTTPException(400, "Room name must be at least 3 characters.")
        category = _clean_text(str(payload.get("category") or "Sports"), 32, "Category")
        description = _clean_text(str(payload.get("description") or ""), 140, "Description", allow_empty=True)
        room_id = f"room-{int(time.time() * 1000)}-{user['id']}"
        now = time.time()
        with db.tx(con):
            con.execute(
                "INSERT INTO social_chat_rooms (id, name, category, description, scope_type, scope_id, created_by, created) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (room_id, name, category, description, "global", room_id, user["id"], now),
            )
            con.execute(
                "INSERT OR IGNORE INTO social_chat_members (room_id, user_id, joined_at) VALUES (?,?,?)",
                (room_id, user["id"], now),
            )
        return {
            "id": room_id,
            "name": name,
            "category": category,
            "description": description,
            "scope_type": "global",
            "scope_id": room_id,
            "members_count": 1,
            "is_joined": True,
        }

    @app.post("/api/social/chat/rooms/{room_id}/join")
    def toggle_join_room(
        room_id: str,
        user=Depends(current),
        con=Depends(conn),
    ):
        with db.tx(con):
            room = con.execute("SELECT id FROM social_chat_rooms WHERE id=?", (room_id,)).fetchone()
            if not room:
                raise HTTPException(404, "Chat room not found")
            existing = con.execute(
                "SELECT 1 FROM social_chat_members WHERE room_id=? AND user_id=?",
                (room_id, user["id"]),
            ).fetchone()
            if existing:
                con.execute(
                    "DELETE FROM social_chat_members WHERE room_id=? AND user_id=?",
                    (room_id, user["id"]),
                )
                return {"ok": True, "is_joined": False}
            con.execute(
                "INSERT INTO social_chat_members (room_id, user_id, joined_at) VALUES (?,?,?)",
                (room_id, user["id"], time.time()),
            )
            return {"ok": True, "is_joined": True}

    @app.get("/api/social/leaderboard")
    def get_social_leaderboard(
        sort: str = Query(default="profit"),
        limit: int = Query(default=30, ge=1, le=100),
        user=Depends(current),
        con=Depends(conn),
    ):
        viewer_id = int(user["id"])
        following_ids: set[int] = set()
        if viewer_id:
            frows = con.execute(
                "SELECT followed_user_id FROM social_follows WHERE follower_id=?",
                (viewer_id,),
            ).fetchall()
            following_ids = {int(r["followed_user_id"]) for r in frows}
        rows = con.execute(
            "SELECT u.id, u.name, "
            "COALESCE((SELECT SUM(t.qty * CASE WHEN o.side = 'yes' THEN t.yes_price ELSE (100 - t.yes_price) END) "
            "  FROM trades t JOIN orders o ON o.id = t.taker_order OR o.id = t.maker_order WHERE o.user_id = u.id), 0) AS volume_rwf, "
            "(SELECT COUNT(*) FROM social_saves s JOIN social_posts p ON p.id = s.post_id WHERE p.author_id = u.id) AS copied_count "
            "FROM social_profile_settings ps "
            "JOIN users u ON u.id = ps.user_id "
            "WHERE ps.leaderboard_opt_in = 1 LIMIT ?",
            (limit,),
        ).fetchall()
        items = [
            {
                "rank": idx + 1,
                "user_id": str(r["id"]),
                "handle": r["name"] or f"trader.{r['id']}",
                "profit_rwf": 0,
                "volume_rwf": int(r["volume_rwf"] or 0),
                "copied_count": int(r["copied_count"] or 0),
                "is_following": int(r["id"]) in following_ids,
            }
            for idx, r in enumerate(rows)
        ]
        if sort == "volume":
            items.sort(key=lambda x: x["volume_rwf"], reverse=True)
        elif sort == "copied":
            items.sort(key=lambda x: x["copied_count"], reverse=True)
        for i, item in enumerate(items):
            item["rank"] = i + 1
        return {"items": items}

    @app.post("/api/social/leaderboard/opt-in")
    def set_leaderboard_opt_in(
        payload: dict[str, Any],
        user=Depends(current),
        con=Depends(conn),
    ):
        opt_in = 1 if bool(payload.get("opt_in")) else 0
        with db.tx(con):
            con.execute(
                "INSERT INTO social_profile_settings (user_id, bio, leaderboard_opt_in, updated) "
                "VALUES (?, '', ?, ?) "
                "ON CONFLICT(user_id) DO UPDATE SET leaderboard_opt_in=excluded.leaderboard_opt_in, updated=excluded.updated",
                (user["id"], opt_in, time.time()),
            )
        return {"ok": True, "leaderboard_opt_in": bool(opt_in)}

    @app.patch("/api/social/profile")
    def update_social_profile(
        payload: dict[str, Any],
        user=Depends(current),
        con=Depends(conn),
    ):
        bio = _clean_text(str(payload.get("bio") or ""), 180, "Bio", allow_empty=True)
        with db.tx(con):
            con.execute(
                "INSERT INTO social_profile_settings (user_id, bio, leaderboard_opt_in, updated) "
                "VALUES (?, ?, 0, ?) "
                "ON CONFLICT(user_id) DO UPDATE SET bio=excluded.bio, updated=excluded.updated",
                (user["id"], bio, time.time()),
            )
        return {"ok": True, "bio": bio}


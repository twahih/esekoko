"""Public market discovery, sports boards, streaming, and read-only partner API routes."""
from __future__ import annotations

import asyncio
import datetime as dt
import json
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse

from .. import branding, db_core as db, engine, pg, sms, worker
from ..config import Settings
from ..container import (
    AppContainer,
    get_api_key_auth,
    get_container,
    get_current_user,
    get_db,
    get_settings,
)
from ..market_views import (
    BROWSE_VALID_FREQ,
    BROWSE_VALID_SORT,
    BROWSE_VALID_STATUS,
    event_sort_key,
    has_traded,
    infer_frequency,
    market_scope,
    market_view,
    serialize_event,
)
from ..security import sha
from ..sources import rpl_official, sportscore
from ..worker_callbacks import _game_timestamp

router = APIRouter()


@router.get("/api/csrf")
def csrf(
    request: Request,
    response: Response,
    container: AppContainer = Depends(get_container),
):
    import secrets

    bearer = container.extract_bearer_token(request)
    if bearer:
        return {"token": container.bearer_csrf_token(bearer)}
    token = secrets.token_urlsafe(32)
    container.set_app_cookie(response, request, "csrf", token, httponly=False, max_age=7 * 86400)
    return {"token": token}


@router.get("/api/config")
def config(
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    logos = con.execute("SELECT value FROM meta WHERE key='logos_enabled'").fetchone()
    return {
        "mode": settings.mode,
        "fee": settings.fee_per_contract,
        "licence": settings.licence_reference,
        "brand": {
            "name": branding.BRAND["name"],
            "default_locale": branding.BRAND["defaultLocale"],
            "locales": branding.BRAND["locales"],
            "logo": {
                "light": "/brand-logo/lockup-light.svg",
                "dark": "/brand-logo/lockup-dark.svg",
            },
        },
        "logos_enabled": logos["value"] == "1" if logos else True,
    }


@router.get("/api/nba/games")
def nba_games(
    date: str = "",
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    rows = con.execute(
        "SELECT * FROM games WHERE sport='basketball' "
        "AND league='national-basketball-association' ORDER BY start_time,id"
    ).fetchall()
    games = []
    published_updated = []
    now = time.time()
    for row in rows:
        start = row["start_time"]
        if date:
            ts = _game_timestamp(start)
            if ts is not None and ts > 1e12:
                ts = ts / 1000.0
            if (
                ts is None
                or dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc).date().isoformat() != date
            ):
                continue
        linked = con.execute(
            "SELECT m.* FROM market_links ml JOIN markets m ON m.id=ml.market_id "
            "WHERE ml.entity_type='game' AND ml.entity_id=? AND m.status<>'draft' "
            "ORDER BY ml.id LIMIT 1",
            (row["id"],),
        ).fetchone()
        if not linked:
            continue
        age = now - (row["last_updated"] or 0)
        freshness = (
            row["freshness"]
            if row["freshness"] == "final"
            else (
                "unavailable"
                if not row["last_updated"]
                else ("stale" if age > (45 if row["status"] == "live" else 900) else "fresh")
            )
        )
        maker = con.execute(
            "SELECT fair_price FROM market_makers WHERE market_id=?",
            (linked["id"],),
        ).fetchone()
        published_updated.append(row["last_updated"] or 0)
        games.append(
            {
                "id": row["id"],
                "provider_id": row["provider_id"],
                "provider_ref": row["provider_ref"],
                "status": row["status"],
                "status_text": row["status_text"],
                "start_time": start,
                "home_score": row["home_score"],
                "away_score": row["away_score"],
                "live_minute": row["live_minute"],
                "periods": json.loads(row["periods_json"]) if row["periods_json"] else None,
                "home_team_name": row["home_team_name"],
                "away_team_name": row["away_team_name"],
                "venue": row["venue"],
                "last_updated": row["last_updated"],
                "freshness": freshness,
                "market": market_view(con, linked),
                "market_draft": False,
                "market_fair_price": maker["fair_price"] if maker else None,
            }
        )
    return {
        "games": games,
        "last_updated": max(published_updated or [0]),
        "attribution": sportscore.ATTRIBUTION,
    }


@router.get("/api/nba/games/{game_id}")
def nba_game(
    game_id: int,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    row = con.execute(
        "SELECT * FROM games WHERE id=? AND sport='basketball' "
        "AND league='national-basketball-association'",
        (game_id,),
    ).fetchone()
    if not row:
        raise HTTPException(404, "No such NBA game")
    linked = con.execute(
        "SELECT m.* FROM market_links ml JOIN markets m ON m.id=ml.market_id "
        "WHERE ml.entity_type='game' AND ml.entity_id=? AND m.status<>'draft' "
        "ORDER BY ml.id LIMIT 1",
        (row["id"],),
    ).fetchone()
    if not linked:
        raise HTTPException(404, "No published market for this NBA game")
    age = time.time() - (row["last_updated"] or 0)
    freshness = (
        row["freshness"]
        if row["freshness"] == "final"
        else (
            "unavailable"
            if not row["last_updated"]
            else ("stale" if age > (45 if row["status"] == "live" else 900) else "fresh")
        )
    )
    maker = con.execute(
        "SELECT fair_price FROM market_makers WHERE market_id=?",
        (linked["id"],),
    ).fetchone()
    return {
        "id": row["id"],
        "provider_id": row["provider_id"],
        "provider_ref": row["provider_ref"],
        "status": row["status"],
        "status_text": row["status_text"],
        "start_time": row["start_time"],
        "home_score": row["home_score"],
        "away_score": row["away_score"],
        "live_minute": row["live_minute"],
        "home_team_name": row["home_team_name"],
        "away_team_name": row["away_team_name"],
        "venue": row["venue"],
        "periods": json.loads(row["periods_json"]) if row["periods_json"] else None,
        "box_score": json.loads(row["box_score_json"]) if row["box_score_json"] else None,
        "last_updated": row["last_updated"],
        "freshness": freshness,
        "market": market_view(con, linked),
        "market_draft": False,
        "market_fair_price": maker["fair_price"] if maker else None,
        "attribution": sportscore.ATTRIBUTION,
    }


@router.get("/api/nba/standings")
def nba_standings(
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    row = con.execute(
        "SELECT * FROM standings WHERE sport='basketball' ORDER BY updated DESC LIMIT 1"
    ).fetchone()
    if not row:
        return {
            "tables": [],
            "last_updated": None,
            "freshness": "unavailable",
            "attribution": sportscore.ATTRIBUTION,
        }
    age = time.time() - row["updated"]
    return {
        "tables": json.loads(row["payload"]),
        "last_updated": row["updated"],
        "freshness": "stale" if age > 86400 else "fresh",
        "attribution": sportscore.ATTRIBUTION,
    }


@router.get("/api/rpl/matches")
def rpl_matches(
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    rows = con.execute(
        "SELECT * FROM games WHERE sport='football' "
        "AND league='rwanda-premier-league' ORDER BY start_time,id"
    ).fetchall()
    matches = []
    published_updated = []
    for row in rows:
        linked_rows = con.execute(
            "SELECT ml.outcome AS outcome_key, m.* FROM market_links ml "
            "JOIN markets m ON m.id=ml.market_id "
            "WHERE ml.entity_type='game' AND ml.entity_id=? AND m.status<>'draft' "
            "ORDER BY ml.id",
            (row["id"],),
        ).fetchall()
        if not linked_rows:
            continue
        markets_out = []
        for lr in linked_rows:
            mv = market_view(con, lr)
            mv["outcome_key"] = lr["outcome_key"]
            markets_out.append(mv)
        published_updated.append(row["last_updated"] or 0)
        matches.append(
            {
                "id": row["id"],
                "provider_ref": row["provider_ref"],
                "season": row["season"],
                "matchweek": row["matchweek"],
                "status": row["status"],
                "status_text": row["status_text"],
                "start_time": row["start_time"],
                "home_team_name": row["home_team_name"],
                "away_team_name": row["away_team_name"],
                "home_score": row["home_score"],
                "away_score": row["away_score"],
                "regulation_only": bool(row["regulation_only"]),
                "last_updated": row["last_updated"],
                "markets": markets_out,
            }
        )
    return {
        "matches": matches,
        "last_updated": max(published_updated or [0]),
        "attribution": sportscore.ATTRIBUTION,
        "official_source": rpl_official.FIXTURES_URL,
    }


@router.get("/api/health")
def health(
    response: Response,
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
    container: AppContainer = Depends(get_container),
):
    result = db.health(con)
    cache_health = container.cache.health()
    pg_health = (
        pg.health()
        if pg.is_configured()
        else {"backend": "postgres", "configured": False, "ok": False}
    )
    sources_rows = con.execute(
        "SELECT health, COUNT(*) AS cnt FROM data_sources GROUP BY health"
    ).fetchall()
    source_counts = {row["health"]: row["cnt"] for row in sources_rows}
    if not result["ok"]:
        response.status_code = 503
    worker_health = worker.get_worker_health(con)
    overall_ok = bool(result["ok"]) and worker_health["worker_status"] != "degraded"
    return {
        "status": "healthy" if overall_ok else "degraded",
        "database": result,
        "cache": cache_health,
        "postgres": pg_health,
        "worker_embedded": worker_health["embedded_worker_enabled"],
        "worker": worker_health,
        "data_sources": {
            "total": sum(source_counts.values()),
            "healthy": source_counts.get("healthy", 0),
            "error": source_counts.get("error", 0),
        },
        "capabilities": sms.delivery_capabilities(
            settings.sms_provider, settings.mode, settings.expose_demo_codes
        ),
    }


@router.get("/api/markets")
def list_markets(
    q: str = "",
    category: str = "",
    status: str = "",
    sort: str = "",
    limit: int | None = None,
    offset: int = 0,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    clauses = ["status<>'draft'"]
    args: list[Any] = []
    if category and category.lower() != "all":
        clauses.append("LOWER(category)=LOWER(?)")
        args.append(category.strip())
    if status and status.lower() != "all":
        clauses.append("status=?")
        args.append(status.strip().lower())
    if q.strip():
        like = f"%{q.strip()}%"
        clauses.append(
            "(title LIKE ? OR title_rw LIKE ? OR title_en LIKE ? OR title_fr LIKE ? "
            "OR rules LIKE ? OR source LIKE ?)"
        )
        args.extend([like, like, like, like, like, like])
    where_sql = " AND ".join(clauses)
    order_sql = "ORDER BY status, closes_at"
    if sort == "newest":
        order_sql = "ORDER BY created DESC, id DESC"
    elif sort == "closing":
        order_sql = "ORDER BY closes_at ASC, id ASC"
    rows = con.execute(f"SELECT * FROM markets WHERE {where_sql} {order_sql}", args).fetchall()
    items = [market_view(con, m) for m in rows]
    if sort == "volume":
        items.sort(key=lambda m: m["volume"], reverse=True)
    elif sort == "trending":
        items.sort(key=lambda m: (m["volume_24h"], m["volume"]), reverse=True)
    offset = max(0, offset)
    if limit is not None:
        limit = max(1, min(200, limit))
        items = items[offset : offset + limit]
    elif offset:
        items = items[offset:]
    return items


@router.get("/api/markets/browse")
def browse_markets(
    q: str = "",
    category: str = "",
    status: str = "open",
    sort: str = "trending",
    reverse: bool = False,
    hide_sports: bool = False,
    frequency: str = "all",
    limit: int = 12,
    offset: int = 0,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    status_norm = (status or "open").strip().lower()
    if status_norm not in BROWSE_VALID_STATUS:
        raise HTTPException(400, "Invalid status filter")
    sort_norm = (sort or "trending").strip().lower()
    if sort_norm not in BROWSE_VALID_SORT:
        raise HTTPException(400, "Invalid sort option")
    freq_norm = (frequency or "all").strip().lower()
    if freq_norm not in BROWSE_VALID_FREQ:
        raise HTTPException(400, "Invalid frequency filter")

    limit_clamped = max(1, min(60, int(limit)))
    offset_clamped = max(0, int(offset))
    now = time.time()
    since_24h = now - 86400

    clauses = ["m.status<>'draft'"]
    args: list[Any] = [since_24h]
    if category and category.strip().lower() != "all":
        clauses.append("LOWER(m.category)=LOWER(?)")
        args.append(category.strip())
    if hide_sports:
        clauses.append("LOWER(m.category)<>'sports'")
    if status_norm == "open":
        clauses.append("m.status='open' AND m.closes_at>?")
        args.append(now)
    elif status_norm == "closed":
        clauses.append("(m.status<>'open' OR m.closes_at<=?)")
        args.append(now)
    if q.strip():
        like = f"%{q.strip()}%"
        clauses.append(
            "(m.title LIKE ? OR m.title_rw LIKE ? OR m.title_en LIKE ? OR m.title_fr LIKE ? "
            "OR m.rules LIKE ? OR m.source LIKE ? OR COALESCE(e.title_en,'') LIKE ? "
            "OR COALESCE(e.title,'') LIKE ?)"
        )
        args.extend([like, like, like, like, like, like, like, like])

    where_sql = " AND ".join(clauses)
    summary_rows = con.execute(
        f"""
        SELECT
            m.id,
            m.event_id,
            m.category,
            m.title_en,
            m.closes_at,
            m.created,
            m.metadata_json,
            e.metadata_json AS ev_metadata_json,
            (SELECT ml.period FROM market_links ml WHERE ml.market_id=m.id ORDER BY ml.id LIMIT 1) AS period,
            COALESCE(t.total_vol, 0) AS total_vol,
            COALESCE(t.vol_24h, 0) AS vol_24h,
            COALESCE(t.max_p - t.min_p, 0) AS price_range,
            (SELECT tr.yes_price FROM trades tr WHERE tr.market_id=m.id ORDER BY tr.id DESC LIMIT 1) AS last_price
        FROM markets m
        LEFT JOIN events e ON e.id = m.event_id
        LEFT JOIN (
            SELECT
                market_id,
                SUM(qty) AS total_vol,
                SUM(CASE WHEN created>=? THEN qty ELSE 0 END) AS vol_24h,
                MAX(yes_price) AS max_p,
                MIN(yes_price) AS min_p
            FROM trades
            GROUP BY market_id
        ) t ON t.market_id = m.id
        WHERE {where_sql}
        """,
        args,
    ).fetchall()

    groups: dict[str, dict[str, Any]] = {}
    for row in summary_rows:
        if freq_norm != "all":
            inferred = infer_frequency(
                row["metadata_json"],
                row["ev_metadata_json"],
                row["title_en"],
                row["period"],
            )
            if inferred != freq_norm:
                continue
        ev_id = row["event_id"]
        gkey = f"ev:{ev_id}" if ev_id is not None else f"m:{row['id']}"
        last_p = row["last_price"] if row["last_price"] is not None else 50
        g = groups.get(gkey)
        if g is None:
            groups[gkey] = {
                "group_key": gkey,
                "event_id": ev_id,
                "market_ids": [int(row["id"])],
                "total_vol": int(row["total_vol"] or 0),
                "vol_24h": int(row["vol_24h"] or 0),
                "max_range": int(row["price_range"] or 0),
                "max_created": float(row["created"] or 0),
                "min_closes": float(row["closes_at"] or 0),
                "best_fifty_dist": abs(int(last_p) - 50),
            }
        else:
            g["market_ids"].append(int(row["id"]))
            g["total_vol"] += int(row["total_vol"] or 0)
            g["vol_24h"] += int(row["vol_24h"] or 0)
            g["max_range"] = max(g["max_range"], int(row["price_range"] or 0))
            g["max_created"] = max(g["max_created"], float(row["created"] or 0))
            g["min_closes"] = min(g["min_closes"], float(row["closes_at"] or 0))
            g["best_fifty_dist"] = min(g["best_fifty_dist"], abs(int(last_p) - 50))

    ordered = list(groups.values())
    if sort_norm == "volume":
        ordered.sort(key=lambda g: (g["total_vol"], g["vol_24h"]), reverse=True)
    elif sort_norm == "volatile":
        ordered.sort(key=lambda g: (g["max_range"], g["vol_24h"], g["total_vol"]), reverse=True)
    elif sort_norm == "new":
        ordered.sort(key=lambda g: (g["max_created"], g["market_ids"][0]), reverse=True)
    elif sort_norm == "closing":
        ordered.sort(key=lambda g: (g["min_closes"], g["market_ids"][0]))
    elif sort_norm == "fifty":
        ordered.sort(key=lambda g: (g["best_fifty_dist"], -g["total_vol"]))
    else:
        ordered.sort(key=lambda g: (g["vol_24h"], g["total_vol"], g["max_created"]), reverse=True)

    if reverse:
        ordered.reverse()

    total = len(ordered)
    page_groups = ordered[offset_clamped : offset_clamped + limit_clamped]
    has_more = (offset_clamped + len(page_groups)) < total

    items_out: list[dict[str, Any]] = []
    for g in page_groups:
        ids = g["market_ids"]
        placeholders = ",".join("?" for _ in ids)
        m_rows = con.execute(
            f"SELECT * FROM markets WHERE id IN ({placeholders}) ORDER BY id",
            ids,
        ).fetchall()
        m_views = [market_view(con, mr) for mr in m_rows]
        m_views.sort(key=event_sort_key)
        ev_obj = None
        if g["event_id"] is not None:
            ev_row = con.execute("SELECT * FROM events WHERE id=?", (g["event_id"],)).fetchone()
            if ev_row:
                ev_keys = set(ev_row.keys())
                meta_raw = ev_row["metadata_json"] if "metadata_json" in ev_keys else None
                try:
                    meta_obj = json.loads(meta_raw) if meta_raw else {}
                except Exception:
                    meta_obj = {}
                ev_obj = {
                    **{
                        k: ev_row[k]
                        for k in (
                            "id",
                            "category",
                            "title",
                            "title_rw",
                            "title_en",
                            "title_fr",
                            "description",
                            "description_rw",
                            "description_en",
                            "description_fr",
                        )
                    },
                    "mutually_exclusive": bool(ev_row["mutually_exclusive"]),
                    "source_key": ev_row["source_key"] if "source_key" in ev_keys else None,
                    "event_kind": ev_row["event_kind"] if "event_kind" in ev_keys else "group",
                    "external_ref": ev_row["external_ref"] if "external_ref" in ev_keys else None,
                    "starts_at": ev_row["starts_at"] if "starts_at" in ev_keys else None,
                    "metadata": meta_obj,
                    "markets": [],
                }
        if m_views:
            items_out.append(
                {
                    "group_key": g["group_key"],
                    "event": ev_obj,
                    "markets": m_views,
                    "primary_market_id": m_views[0]["id"],
                    "total_volume": sum(int(x.get("volume") or 0) for x in m_views),
                }
            )

    return {
        "items": items_out,
        "total": total,
        "limit": limit_clamped,
        "offset": offset_clamped,
        "has_more": has_more,
    }


@router.get("/api/v1/markets")
def partner_markets(
    key: Any = Depends(get_api_key_auth),
    con: Any = Depends(get_db),
):
    rows = con.execute(
        "SELECT * FROM markets WHERE status<>'draft' ORDER BY status, closes_at"
    ).fetchall()
    return [market_view(con, row) for row in rows]


@router.get("/api/v1/markets/{market_id}")
def partner_market(
    market_id: int,
    key: Any = Depends(get_api_key_auth),
    con: Any = Depends(get_db),
):
    row = con.execute(
        "SELECT * FROM markets WHERE id=? AND status<>'draft'",
        (market_id,),
    ).fetchone()
    if not row:
        raise HTTPException(404, "No such market")
    return market_view(con, row)


@router.get("/api/events")
def list_events(
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    events = con.execute("SELECT * FROM events ORDER BY id DESC").fetchall()
    return [serialize_event(con, event) for event in events]


@router.get("/api/events/{event_id}")
def get_event_detail(
    event_id: int,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    row = con.execute("SELECT * FROM events WHERE id=?", (event_id,)).fetchone()
    if not row:
        raise HTTPException(404, "No such event")
    return serialize_event(con, row)


def _require_stream_user(request: Request, container: AppContainer) -> int:
    token = container.extract_session_token(request)
    if not token:
        raise HTTPException(401, "Please sign in")
    con = container.open_connection()
    try:
        row = con.execute(
            "SELECT u.id FROM sessions s JOIN users u ON u.id=s.user_id "
            "WHERE s.token_hash=? AND s.expires>?",
            (sha(token), time.time()),
        ).fetchone()
        if not row:
            raise HTTPException(401, "Please sign in")
        return int(row["id"])
    finally:
        con.close()


@router.get("/api/markets/stream")
async def market_stream(
    request: Request,
    container: AppContainer = Depends(get_container),
):
    _require_stream_user(request, container)

    def _load_market_snapshot() -> str:
        connection = container.open_connection()
        try:
            rows = connection.execute(
                "SELECT * FROM markets WHERE status<>'draft' ORDER BY id"
            ).fetchall()
            return json.dumps([market_view(connection, row) for row in rows])
        finally:
            connection.close()

    async def snapshots():
        while True:
            payload = await asyncio.to_thread(_load_market_snapshot)
            yield f"event: markets\ndata: {payload}\n\n"
            await asyncio.sleep(5)

    return StreamingResponse(
        snapshots(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/api/markets/{market_id}")
def get_market(
    market_id: int,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    m = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not m:
        raise HTTPException(404, "No such market")
    viewer = user
    is_admin = bool(viewer["is_admin"])
    history = con.execute(
        "SELECT yes_price, created FROM trades WHERE market_id=? ORDER BY id DESC LIMIT 200",
        (market_id,),
    ).fetchall()
    recent_trades = con.execute(
        "SELECT t.id, t.yes_price, t.qty, o.side AS taker_side, t.created "
        "FROM trades t JOIN orders o ON o.id=t.taker_order "
        "WHERE t.market_id=? ORDER BY t.id DESC LIMIT 50",
        (market_id,),
    ).fetchall()
    determination = con.execute(
        "SELECT d.*, p.name AS proposer_name, a.name AS approver_name "
        "FROM determinations d JOIN users p ON p.id=d.proposer_id "
        "LEFT JOIN users a ON a.id=d.approver_id "
        "WHERE d.market_id=? ORDER BY d.id DESC LIMIT 1",
        (market_id,),
    ).fetchone()
    det_out = dict(determination) if determination else None
    if det_out and not is_admin:
        for priv_k in ("proposer_id", "approver_id", "proposer_name", "approver_name"):
            det_out.pop(priv_k, None)
    _, _, market_ids = market_scope(con, market_id)
    viewer_has_traded = bool(not is_admin and has_traded(con, viewer["id"], market_ids))
    viewer_disputed = bool(
        not is_admin
        and con.execute(
            "SELECT 1 FROM disputes WHERE market_id=? AND user_id=? LIMIT 1",
            (market_id, viewer["id"]),
        ).fetchone()
    )
    can_dispute = bool(
        viewer_has_traded
        and not viewer_disputed
        and determination
        and determination["status"] in ("approved", "disputed")
        and determination["dispute_until"] is not None
        and determination["dispute_until"] > time.time()
        and m["status"] in ("determined", "disputed")
    )
    disputes_sql = (
        "SELECT d.*, u.name AS user_name FROM disputes d JOIN users u ON u.id=d.user_id "
        "WHERE d.market_id=?"
    )
    disputes_args: list[Any] = [market_id]
    if not is_admin:
        disputes_sql += " AND d.user_id=?"
        disputes_args.append(viewer["id"])
    disputes_sql += " ORDER BY d.id DESC"
    adjustments_sql = "SELECT * FROM settlement_adjustments WHERE market_id=?"
    adjustments_args: list[Any] = [market_id]
    if not is_admin:
        adjustments_sql += " AND user_id=?"
        adjustments_args.append(viewer["id"])
    adjustments_sql += " ORDER BY id DESC"
    audit = [
        dict(r)
        for r in con.execute(
            "SELECT a.*, u.name AS actor_name FROM market_audit a "
            "LEFT JOIN users u ON u.id=a.actor_id WHERE a.market_id=? ORDER BY a.id DESC LIMIT 50",
            (market_id,),
        ).fetchall()
    ]
    if not is_admin:
        audit = [
            {k: row[k] for k in ("id", "action", "from_status", "to_status", "created")}
            for row in audit
        ]
    clarifications_out = [
        dict(r)
        for r in con.execute(
            "SELECT c.*, u.name AS author_name FROM market_clarifications c "
            "JOIN users u ON u.id=c.author_id WHERE c.market_id=? ORDER BY c.id",
            (market_id,),
        ).fetchall()
    ]
    if not is_admin:
        for c_row in clarifications_out:
            c_row.pop("author_id", None)
            c_row["author_name"] = "Exchange Operator"
    open_interest = con.execute(
        "SELECT COALESCE(SUM(yes), 0) FROM positions WHERE market_id=?",
        (market_id,),
    ).fetchone()[0]
    return {
        **market_view(con, m),
        "book": engine.book(con, market_id),
        "full_book": engine.book(con, market_id, limit=99),
        "open_interest": int(open_interest or 0),
        "history": [[r["created"], r["yes_price"]] for r in reversed(history)],
        "recent_trades": [dict(r) for r in recent_trades],
        "determination": det_out,
        "viewer_has_traded": viewer_has_traded,
        "viewer_disputed": viewer_disputed,
        "can_dispute": can_dispute,
        "disputes": [dict(r) for r in con.execute(disputes_sql, disputes_args).fetchall()],
        "adjustments": [dict(r) for r in con.execute(adjustments_sql, adjustments_args).fetchall()],
        "clarifications": clarifications_out,
        "audit": audit,
    }

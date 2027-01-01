"""Stage 3 Public Reader & Discovery API routes (authenticated users).

Strict invariants:
- Every route requires an authenticated session (`current`), matching Stage 1 policy.
- Prediction Cards are returned ONLY when `content_links.status = 'approved'` AND the
  linked market (or at least one market in a linked event) is `open` with `closes_at > now`.
- Feed ranking (`for_you`) is strictly neutral: freshness + followed entities/categories +
  source variety. NEVER uses trading volume, bet counts, or price volatility.
- Watch queue is a finite curated batch backed by `watch_queue_items` and
  `user_watch_progress` with explicit `all_caught_up` state (no infinite scroll).
- Soft-deleted upstream X posts (`deleted_upstream = 1`) are excluded everywhere.
- All excerpts are capped to <= 300 chars with publisher attribution and canonical links.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import json
import math
import re
import time
from typing import Any, Literal

from fastapi import Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from . import ai_pipeline, db, discovery_media, discovery_search, discovery_text, engine

KIGALI_TZ = dt.timezone(dt.timedelta(hours=2))
ALLOWED_CATEGORIES = [
    "Sports",
    "Economy",
    "Culture",
    "Finance",
    "Companies",
    "Weather & farming",
    "Tech & business",
]
_YOUTUBE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{6,20}$")


class FollowBody(BaseModel):
    target_type: Literal["entity", "category", "world_event"]
    target_id: str = Field(min_length=1, max_length=120)


class WatchProgressBody(BaseModel):
    completed: bool = True
    skipped: bool = False


def _truncate_excerpt(text: str | None, limit: int = 300) -> str:
    raw = re.sub(r"\s+", " ", (text or "")).strip()
    if len(raw) <= limit:
        return raw
    return raw[: limit - 1].rstrip() + "…"


def _extract_youtube_id(external_id: str | None, canonical_url: str | None) -> str | None:
    if external_id and _YOUTUBE_ID_RE.match(external_id.strip()):
        return external_id.strip()
    url = (canonical_url or "").strip()
    if not url:
        return None
    m = re.search(r"[?&]v=([A-Za-z0-9_-]{6,20})", url)
    if m:
        return m.group(1)
    m = re.search(r"youtu\.be/([A-Za-z0-9_-]{6,20})", url)
    if m:
        return m.group(1)
    m = re.search(r"youtube(?:-nocookie)?\.com/embed/([A-Za-z0-9_-]{6,20})", url)
    if m:
        return m.group(1)
    return None


def _normalize_to_100(values: list[int]) -> list[int]:
    """Largest-remainder normalization so mutually exclusive chances sum to exactly 100."""
    n = len(values)
    if n == 0:
        return []
    total = sum(max(0, v) for v in values)
    if total <= 0:
        base = 100 // n
        rem = 100 - base * n
        return [base + (1 if i < rem else 0) for i in range(n)]
    raw = [(max(0, v) * 100.0) / total for v in values]
    floors = [int(math.floor(x)) for x in raw]
    rem = 100 - sum(floors)
    order = sorted(range(n), key=lambda i: (raw[i] - floors[i], -i), reverse=True)
    for i in range(rem):
        floors[order[i]] += 1
    return floors


_SPORTS_STOP_TOKENS = frozenset({
    "fc", "sc", "ac", "as", "cf", "bc", "club", "team", "united", "city",
    "rwanda", "kigali", "sport", "sports", "the", "al", "el",
})
_MATCH_VS_RE = re.compile(
    r"^\s*(?P<a>.+?)\s+(?:vs\.?|v\.?)\s+(?P<b>[^—–\-]+?)(?:\s*[—–\-]\s*(?P<rest>.+))?\s*$",
    re.I,
)


def _significant_team_tokens(name: str) -> set[str]:
    tokens = {
        tok
        for tok in re.findall(r"[a-z0-9]{2,}", (name or "").lower())
        if tok not in _SPORTS_STOP_TOKENS
    }
    return tokens


def _team_mentioned_in_text(team_name: str, story_text_lower: str) -> bool:
    if not team_name or not story_text_lower:
        return False
    clean_name = re.sub(r"\s+", " ", team_name.strip().lower())
    if len(clean_name) >= 3 and re.search(rf"(?<![a-z0-9]){re.escape(clean_name)}(?![a-z0-9])", story_text_lower):
        return True
    sig = _significant_team_tokens(clean_name)
    if not sig:
        return False
    # Every significant token of the club/team name must appear (e.g. "hilal" for "Al Hilal SC")
    return all(
        re.search(rf"(?<![a-z0-9]){re.escape(tok)}(?![a-z0-9])", story_text_lower)
        for tok in sig
    )


def _classify_sports_match(
    *,
    category: str,
    title: str,
    story_text: str,
) -> dict[str, Any] | None:
    """For sports match markets/events only: extract teams and verify story relevance."""
    if (category or "").strip().lower() != "sports":
        return None
    m = _MATCH_VS_RE.match(title or "")
    if not m:
        return None
    team_a = m.group("a").strip()
    team_b = m.group("b").strip()
    if not team_a or not team_b or len(team_a) > 60 or len(team_b) > 60:
        return None
    lower_story = (story_text or "").lower()
    if not lower_story.strip():
        relevance = "match"
    else:
        has_a = _team_mentioned_in_text(team_a, lower_story)
        has_b = _team_mentioned_in_text(team_b, lower_story)
        if has_a and has_b:
            relevance = "match"
        elif has_a or has_b:
            relevance = "team_next_match"
        else:
            relevance = "none"
    is_90 = bool(re.search(r"\b90\s*min", title or "", re.I))
    if relevance == "team_next_match":
        ctx_en, ctx_fr, ctx_rw = "Next match", "Prochain match", "Umukino utaha"
    else:
        suffix_en = ", 90 minutes" if is_90 else ""
        suffix_fr = ", 90 minutes" if is_90 else ""
        suffix_rw = ", iminota 90" if is_90 else ""
        ctx_en = f"{team_a} vs {team_b}{suffix_en}"
        ctx_fr = f"{team_a} vs {team_b}{suffix_fr}"
        ctx_rw = f"{team_a} na {team_b}{suffix_rw}"
    return {
        "team_a": team_a,
        "team_b": team_b,
        "relevance": relevance,
        "question_en": "Who do you think will win?",
        "question_fr": "Qui pensez-vous va gagner ?",
        "question_rw": "Utekereza ko ari inde uri butsinde?",
        "context_line_en": ctx_en,
        "context_line_fr": ctx_fr,
        "context_line_rw": ctx_rw,
    }


def _market_quote_snapshot(con, row, fee_per_contract: int) -> dict[str, Any]:
    """Single source of truth matching app/main.py:3649-3658. Never defaults missing prices to 50."""
    mid = int(row["id"])
    b = engine.book(con, mid)
    best_yes_bid = b["yes"][0][0] if b["yes"] else None
    best_no_bid = b["no"][0][0] if b["no"] else None
    ask_yes = (100 - best_no_bid) if best_no_bid is not None else None
    ask_no = (100 - best_yes_bid) if best_yes_bid is not None else None
    midpoint_yes = (
        round((best_yes_bid + ask_yes) / 2)
        if best_yes_bid is not None and ask_yes is not None
        else None
    )
    last_row = con.execute(
        "SELECT yes_price FROM trades WHERE market_id=? ORDER BY id DESC LIMIT 1", (mid,)
    ).fetchone()
    last_yes = int(last_row["yes_price"]) if last_row else None

    if midpoint_yes is not None:
        raw_prob: int | None = int(midpoint_yes)
        price_source = "midpoint"
    elif last_yes is not None:
        raw_prob = int(last_yes)
        price_source = "last_trade"
    elif ask_yes is not None:
        raw_prob = int(ask_yes)
        price_source = "ask"
    elif ask_no is not None:
        raw_prob = int(100 - ask_no)
        price_source = "ask"
    else:
        raw_prob = None
        price_source = "none"

    if raw_prob is not None:
        raw_prob = max(1, min(99, raw_prob))

    keys = set(row.keys())
    return {
        "market_id": mid,
        "event_id": int(row["event_id"]) if "event_id" in keys and row["event_id"] is not None else None,
        "status": str(row["status"] or "open"),
        "title_en": (row["title_en"] if "title_en" in keys and row["title_en"] else row["title"]),
        "title_fr": (row["title_fr"] if "title_fr" in keys and row["title_fr"] else row["title"]),
        "title_rw": (row["title_rw"] if "title_rw" in keys and row["title_rw"] else row["title"]),
        "short_label_en": row["short_label_en"] if "short_label_en" in keys else None,
        "short_label_fr": row["short_label_fr"] if "short_label_fr" in keys else None,
        "short_label_rw": row["short_label_rw"] if "short_label_rw" in keys else None,
        "yes_label_en": row["yes_label_en"] if "yes_label_en" in keys else None,
        "yes_label_fr": row["yes_label_fr"] if "yes_label_fr" in keys else None,
        "yes_label_rw": row["yes_label_rw"] if "yes_label_rw" in keys else None,
        "no_label_en": row["no_label_en"] if "no_label_en" in keys else None,
        "no_label_fr": row["no_label_fr"] if "no_label_fr" in keys else None,
        "no_label_rw": row["no_label_rw"] if "no_label_rw" in keys else None,
        "closes_at": float(row["closes_at"]),
        "best_yes_bid": best_yes_bid,
        "best_no_bid": best_no_bid,
        "ask_yes": ask_yes,
        "ask_no": ask_no,
        "midpoint_yes": midpoint_yes,
        "last_trade_yes": last_yes,
        "has_price": raw_prob is not None,
        "price_source": price_source,
        "probability_pct": raw_prob,
        "fee_per_contract": int(fee_per_contract),
    }


def _build_prediction_cards(
    con,
    approved_links: list[dict[str, Any]],
    *,
    now: float,
    fee_per_contract: int,
    story_text: str = "",
    allow_inactive: bool = False,
) -> list[dict[str, Any]]:
    """Build Prediction Cards STRICTLY from approved content_links with live market pricing."""
    cards: list[dict[str, Any]] = []
    seen_targets: set[tuple[str, int]] = set()

    for link in approved_links:
        if link.get("status") != "approved":
            continue
        link_kind = link.get("link_kind")
        if link_kind and link_kind != "prediction_card":
            continue
        t_type = link.get("target_type")
        t_id = int(link.get("target_id") or 0)
        if t_type not in ("market", "event") or t_id <= 0:
            continue
        if (t_type, t_id) in seen_targets:
            continue

        if t_type == "market":
            if allow_inactive:
                m = con.execute(
                    "SELECT * FROM markets WHERE id=? AND status IN ('open','paused','closed','determined','settled','voided')",
                    (t_id,),
                ).fetchone()
            else:
                m = con.execute(
                    "SELECT * FROM markets WHERE id=? AND status='open' AND closes_at>?",
                    (t_id, now),
                ).fetchone()
            if not m:
                continue
            snap = _market_quote_snapshot(con, m, fee_per_contract)
            match_info = _classify_sports_match(
                category=str(m["category"] or ""),
                title=snap["title_en"],
                story_text=story_text,
            )
            if match_info and match_info["relevance"] == "none":
                # Story mentions neither team in this match — never show an unrelated match card.
                continue

            yes_en = snap["yes_label_en"] or "Yes"
            yes_fr = snap["yes_label_fr"] or ("Oui" if yes_en.lower() == "yes" else yes_en)
            yes_rw = snap["yes_label_rw"] or ("Yego" if yes_en.lower() == "yes" else yes_en)
            no_en = snap["no_label_en"] or "No"
            no_fr = snap["no_label_fr"] or ("Non" if no_en.lower() == "no" else no_en)
            no_rw = snap["no_label_rw"] or ("Oya" if no_en.lower() == "no" else no_en)
            is_yes_no = yes_en.strip().lower() == "yes" and no_en.strip().lower() == "no"

            prob_yes = snap["probability_pct"]
            prob_no = (100 - prob_yes) if prob_yes is not None else None
            seen_targets.add((t_type, t_id))

            q_en = match_info["question_en"] if match_info else snap["title_en"]
            q_fr = match_info["question_fr"] if match_info else snap["title_fr"]
            q_rw = match_info["question_rw"] if match_info else snap["title_rw"]
            ctx_en = match_info["context_line_en"] if match_info else ""
            ctx_fr = match_info["context_line_fr"] if match_info else ""
            ctx_rw = match_info["context_line_rw"] if match_info else ""

            m_status = snap["status"]
            if m_status == "open" and snap["closes_at"] <= now:
                m_status = "closed"

            cards.append({
                "link_id": int(link["id"]),
                "link_status": "approved",
                "target_type": "market",
                "target_id": t_id,
                "event_id": snap["event_id"],
                "category": m["category"],
                "market_status": m_status,
                "title_en": snap["title_en"],
                "title_fr": snap["title_fr"],
                "title_rw": snap["title_rw"],
                "question_en": q_en,
                "question_fr": q_fr,
                "question_rw": q_rw,
                "context_line_en": ctx_en,
                "context_line_fr": ctx_fr,
                "context_line_rw": ctx_rw,
                "is_yes_no": is_yes_no,
                "link_relevance": match_info["relevance"] if match_info else "direct",
                "closes_at": snap["closes_at"],
                "mutually_exclusive": False,
                "has_price": snap["has_price"],
                "price_source": snap["price_source"],
                "fee_per_contract": int(fee_per_contract),
                "options": [
                    {
                        "market_id": snap["market_id"],
                        "side": "yes",
                        "label_en": yes_en,
                        "label_fr": yes_fr,
                        "label_rw": yes_rw,
                        "probability_pct": prob_yes,
                        "has_price": snap["has_price"],
                        "ask_price": snap["ask_yes"],
                        "has_resting_ask": snap["ask_yes"] is not None,
                        "fee_per_contract": int(fee_per_contract),
                    },
                    {
                        "market_id": snap["market_id"],
                        "side": "no",
                        "label_en": no_en,
                        "label_fr": no_fr,
                        "label_rw": no_rw,
                        "probability_pct": prob_no,
                        "has_price": snap["has_price"],
                        "ask_price": snap["ask_no"],
                        "has_resting_ask": snap["ask_no"] is not None,
                        "fee_per_contract": int(fee_per_contract),
                    },
                ],
            })
        else:
            ev = con.execute("SELECT * FROM events WHERE id=?", (t_id,)).fetchone()
            if not ev:
                continue
            if allow_inactive:
                m_rows = con.execute(
                    "SELECT * FROM markets WHERE event_id=? AND status IN ('open','paused','closed','determined','settled','voided') ORDER BY id ASC",
                    (t_id,),
                ).fetchall()
            else:
                m_rows = con.execute(
                    "SELECT * FROM markets WHERE event_id=? AND status='open' AND closes_at>? ORDER BY id ASC",
                    (t_id, now),
                ).fetchall()
            if not m_rows:
                continue
            ekeys = set(ev.keys())
            ev_title_en = ev["title_en"] if "title_en" in ekeys and ev["title_en"] else ev["title"]
            ev_title_fr = ev["title_fr"] if "title_fr" in ekeys and ev["title_fr"] else ev["title"]
            ev_title_rw = ev["title_rw"] if "title_rw" in ekeys and ev["title_rw"] else ev["title"]

            match_info = _classify_sports_match(
                category=str(ev["category"] or ""),
                title=ev_title_en,
                story_text=story_text,
            )
            if match_info and match_info["relevance"] == "none":
                continue

            snaps = [_market_quote_snapshot(con, mr, fee_per_contract) for mr in m_rows]
            is_me = bool(ev["mutually_exclusive"])
            all_priced = all(s["has_price"] and s["probability_pct"] is not None for s in snaps)
            if is_me and len(snaps) >= 2 and all_priced:
                norm = _normalize_to_100([int(s["probability_pct"]) for s in snaps])
                for s, p in zip(snaps, norm):
                    s["probability_pct"] = p

            any_open = any(s["status"] == "open" and s["closes_at"] > now for s in snaps)
            statuses = {s["status"] for s in snaps}
            if any_open:
                ev_status = "open"
            elif "paused" in statuses:
                ev_status = "paused"
            elif "settled" in statuses or "determined" in statuses:
                ev_status = "settled"
            elif "voided" in statuses:
                ev_status = "voided"
            else:
                ev_status = "closed"

            seen_targets.add((t_type, t_id))
            options = []
            for s in snaps:
                lbl_en = s["short_label_en"] or s["title_en"]
                lbl_fr = s["short_label_fr"] or s["title_fr"] or lbl_en
                lbl_rw = s["short_label_rw"] or s["title_rw"] or lbl_en
                options.append({
                    "market_id": s["market_id"],
                    "side": "yes",
                    "label_en": lbl_en,
                    "label_fr": lbl_fr,
                    "label_rw": lbl_rw,
                    "probability_pct": s["probability_pct"],
                    "has_price": s["has_price"],
                    "ask_price": s["ask_yes"],
                    "has_resting_ask": s["ask_yes"] is not None,
                    "fee_per_contract": int(fee_per_contract),
                })

            q_en = match_info["question_en"] if match_info else ev_title_en
            q_fr = match_info["question_fr"] if match_info else ev_title_fr
            q_rw = match_info["question_rw"] if match_info else ev_title_rw
            ctx_en = match_info["context_line_en"] if match_info else ""
            ctx_fr = match_info["context_line_fr"] if match_info else ""
            ctx_rw = match_info["context_line_rw"] if match_info else ""

            cards.append({
                "link_id": int(link["id"]),
                "link_status": "approved",
                "target_type": "event",
                "target_id": t_id,
                "event_id": t_id,
                "category": ev["category"],
                "market_status": ev_status,
                "title_en": ev_title_en,
                "title_fr": ev_title_fr,
                "title_rw": ev_title_rw,
                "question_en": q_en,
                "question_fr": q_fr,
                "question_rw": q_rw,
                "context_line_en": ctx_en,
                "context_line_fr": ctx_fr,
                "context_line_rw": ctx_rw,
                "is_yes_no": False,
                "link_relevance": match_info["relevance"] if match_info else "direct",
                "closes_at": min(s["closes_at"] for s in snaps),
                "mutually_exclusive": is_me,
                "has_price": any(s["has_price"] for s in snaps),
                "fee_per_contract": int(fee_per_contract),
                "options": options,
            })

    return cards


def _serialize_content_item(
    row,
    *,
    watch_item_id: int | None = None,
    source_logo_map: dict[int, str] | None = None,
) -> dict[str, Any]:
    keys = set(row.keys())
    item_id = int(row["id"])
    item_type = row["item_type"]
    canonical_url = row["canonical_url"]
    yt_id = (
        _extract_youtube_id(row["external_id"], canonical_url)
        if item_type == "youtube_video"
        else None
    )
    pub_name = discovery_text.clean_publisher_name(row["publisher_name"], item_type=item_type)
    clean_title = discovery_text.clean_discovery_title(row["title"], max_len=240) or row["title"]
    clean_excerpt = discovery_text.clean_discovery_text(row["excerpt"], max_len=300)
    embeddable = bool(row["embeddable"]) if "embeddable" in keys and row["embeddable"] is not None else True
    ds_id = int(row["data_source_id"]) if "data_source_id" in keys and row["data_source_id"] is not None else None
    raw_logo = (source_logo_map or {}).get(ds_id) if ds_id is not None else None
    logo_proxy = discovery_media.source_logo_proxy_url(ds_id, raw_logo) if raw_logo else None
    thumb_raw = row["thumbnail_url"]
    thumb_proxy = discovery_media.item_image_proxy_url(item_id, thumb_raw) if thumb_raw else None
    return {
        "id": item_id,
        "item_type": item_type,
        "data_source_id": ds_id,
        "source_logo_url": logo_proxy,
        "canonical_url": canonical_url,
        "external_id": row["external_id"],
        "youtube_video_id": yt_id,
        "title": clean_title,
        "excerpt": clean_excerpt,
        "language": row["language"] or "en",
        "publisher_name": pub_name,
        "attribution_text": row["attribution_text"] or "",
        "author": row["author"] or "",
        "channel_id": row["channel_id"],
        "duration_seconds": int(row["duration_seconds"]) if row["duration_seconds"] is not None else None,
        "thumbnail_url": thumb_raw,
        "thumbnail_proxy_url": thumb_proxy,
        "embeddable": embeddable,
        "published_at": float(row["published_at"]),
        "fetched_at": float(row["fetched_at"]),
        "cluster_id": int(row["cluster_id"]) if row["cluster_id"] is not None else None,
        "is_test_data": bool(row["is_test_data"]) if "is_test_data" in keys else False,
        "status": row["status"],
        "watch_queue_item_id": watch_item_id,
    }


def _load_source_logo_map(con, source_ids: set[int]) -> dict[int, str]:
    clean_ids = sorted({int(sid) for sid in source_ids if sid and int(sid) > 0})
    if not clean_ids:
        return {}
    ph = ",".join("?" for _ in clean_ids)
    try:
        rows = con.execute(
            f"SELECT id, logo_url FROM data_sources WHERE id IN ({ph}) AND logo_url IS NOT NULL AND TRIM(logo_url) != ''",
            tuple(clean_ids),
        ).fetchall()
    except Exception:
        return {}
    return {int(r["id"]): str(r["logo_url"]).strip() for r in rows if r["logo_url"]}


def _enrich_cluster(
    con,
    row,
    *,
    now: float,
    fee_per_contract: int,
    followed_entity_ids: set[str],
    followed_categories: set[str],
    followed_world_event_ids: set[str],
    include_discussion: bool = False,
) -> dict[str, Any]:
    cid = int(row["id"])
    item_rows = con.execute(
        "SELECT * FROM content_items "
        "WHERE cluster_id=? AND deleted_upstream=0 AND COALESCE(withdrawn, 0)=0 "
        "AND status NOT IN ('rejected','retracted') "
        "ORDER BY published_at DESC, id DESC",
        (cid,),
    ).fetchall()

    watch_map: dict[int, int] = {}
    if item_rows:
        yt_ids = [int(r["id"]) for r in item_rows if r["item_type"] == "youtube_video"]
        if yt_ids:
            ph = ",".join("?" for _ in yt_ids)
            wq_rows = con.execute(
                f"SELECT id, content_item_id FROM watch_queue_items "
                f"WHERE status='published' AND content_item_id IN ({ph})",
                tuple(yt_ids),
            ).fetchall()
            for wq in wq_rows:
                watch_map[int(wq["content_item_id"])] = int(wq["id"])

    source_ids = {
        int(r["data_source_id"])
        for r in item_rows
        if "data_source_id" in r.keys() and r["data_source_id"] is not None
    }
    if "lead_source_id" in row.keys() and row["lead_source_id"] is not None:
        source_ids.add(int(row["lead_source_id"]))
    source_logo_map = _load_source_logo_map(con, source_ids)

    items = [
        _serialize_content_item(
            r,
            watch_item_id=watch_map.get(int(r["id"])),
            source_logo_map=source_logo_map,
        )
        for r in item_rows
    ]

    link_rows = con.execute(
        "SELECT * FROM content_links "
        "WHERE source_type='cluster' AND source_id=? AND status='approved' "
        "ORDER BY id ASC",
        (cid,),
    ).fetchall()
    approved_links = [dict(lr) for lr in link_rows]

    entity_ids = sorted({
        int(lr["target_id"])
        for lr in approved_links
        if lr["target_type"] == "entity" and lr["target_id"]
    })
    entities: list[dict[str, Any]] = []
    if entity_ids:
        ph = ",".join("?" for _ in entity_ids)
        erows = con.execute(
            f"SELECT id, entity_type, slug, name_en, name_fr, name_rw, category, logo_url "
            f"FROM entities WHERE id IN ({ph}) ORDER BY name_en ASC",
            tuple(entity_ids),
        ).fetchall()
        entities = [
            {
                "id": int(er["id"]),
                "entity_type": er["entity_type"],
                "slug": er["slug"],
                "name_en": er["name_en"],
                "name_fr": er["name_fr"] or er["name_en"],
                "name_rw": er["name_rw"] or er["name_en"],
                "category": er["category"] or "",
                "logo_url": er["logo_url"],
                "is_followed": str(er["id"]) in followed_entity_ids,
            }
            for er in erows
        ]

    clean_title_en = discovery_text.clean_discovery_title(row["title_en"], max_len=180) or row["title_en"]
    clean_title_fr = discovery_text.clean_discovery_title(row["title_fr"] or row["title_en"], max_len=180) or clean_title_en
    clean_title_rw = discovery_text.clean_discovery_title(row["title_rw"] or row["title_en"], max_len=180) or clean_title_en
    clean_sum_en = discovery_text.clean_discovery_text(row["summary_en"] or "", max_len=320)
    clean_sum_fr = discovery_text.clean_discovery_text(row["summary_fr"] or row["summary_en"] or "", max_len=320)
    clean_sum_rw = discovery_text.clean_discovery_text(row["summary_rw"] or row["summary_en"] or "", max_len=320)

    sensitive = discovery_text.is_sensitive_story(clean_title_en, clean_sum_en, items)
    story_text_for_match = " ".join(
        [clean_title_en, clean_sum_en, *(it.get("title") or "" for it in items[:4])]
    )
    prediction_cards = (
        []
        if sensitive
        else _build_prediction_cards(
            con,
            approved_links,
            now=now,
            fee_per_contract=fee_per_contract,
            story_text=story_text_for_match,
            allow_inactive=include_discussion,
        )
    )

    publishers = sorted({it["publisher_name"] for it in items if it["publisher_name"]})
    source_count = max(int(row["source_count"] or 1), len(publishers) or len(items) or 1)
    we_id = row["world_event_id"]

    followed_match = (
        row["category"] in followed_categories
        or any(str(e["id"]) in followed_entity_ids for e in entities)
        or (we_id is not None and str(we_id) in followed_world_event_ids)
    )

    community_posts: list[dict[str, Any]] = []
    if include_discussion:
        target_pairs: list[tuple[str, str]] = [("cluster", str(cid))]
        target_pairs.extend(
            (lr["target_type"], str(lr["target_id"]))
            for lr in approved_links
            if lr["target_type"] in ("market", "event")
        )
        clauses = " OR ".join("(p.target_type=? AND p.target_id=?)" for _ in target_pairs)
        params: list[Any] = []
        for tt, tid in target_pairs:
            params.extend([tt, tid])
        p_rows = con.execute(
            f"SELECT p.id, p.target_type, p.target_id, p.parent_id, p.author_id, p.body, p.created, u.name AS author_name "
            f"FROM social_posts p JOIN users u ON u.id = p.author_id "
            f"WHERE p.status='active' AND p.parent_id IS NULL AND ({clauses}) "
            f"ORDER BY p.created DESC, p.id DESC LIMIT 20",
            tuple(params),
        ).fetchall()
        top_ids = [int(pr["id"]) for pr in p_rows]
        replies_by_parent: dict[int, list[dict[str, Any]]] = {pid: [] for pid in top_ids}
        likes_by_post: dict[int, int] = {}
        if top_ids:
            pid_ph = ",".join("?" for _ in top_ids)
            rep_rows = con.execute(
                f"SELECT p.id, p.target_type, p.target_id, p.parent_id, p.author_id, p.body, p.created, u.name AS author_name "
                f"FROM social_posts p JOIN users u ON u.id = p.author_id "
                f"WHERE p.status='active' AND p.parent_id IN ({pid_ph}) "
                f"ORDER BY p.created ASC, p.id ASC",
                tuple(top_ids),
            ).fetchall()
            all_pids = top_ids + [int(rr["id"]) for rr in rep_rows]
            all_ph = ",".join("?" for _ in all_pids)
            for lr in con.execute(
                f"SELECT post_id, COUNT(*) FROM social_likes WHERE post_id IN ({all_ph}) GROUP BY post_id",
                tuple(all_pids),
            ).fetchall():
                likes_by_post[int(lr[0])] = int(lr[1])
            for rr in rep_rows:
                parent_id = int(rr["parent_id"])
                rid = int(rr["id"])
                replies_by_parent.setdefault(parent_id, []).append(
                    {
                        "id": rid,
                        "target_type": rr["target_type"],
                        "target_id": rr["target_id"],
                        "parent_id": parent_id,
                        "author_id": int(rr["author_id"]),
                        "author_name": rr["author_name"],
                        "author_handle": rr["author_name"] or f"trader.{rr['author_id']}",
                        "body": rr["body"],
                        "likes_count": likes_by_post.get(rid, 0),
                        "created": float(rr["created"]),
                    }
                )
        community_posts = [
            {
                "id": int(pr["id"]),
                "target_type": pr["target_type"],
                "target_id": pr["target_id"],
                "parent_id": None,
                "author_id": int(pr["author_id"]),
                "author_name": pr["author_name"],
                "author_handle": pr["author_name"] or f"trader.{pr['author_id']}",
                "body": pr["body"],
                "likes_count": likes_by_post.get(int(pr["id"]), 0),
                "reply_count": len(replies_by_parent.get(int(pr["id"]), [])),
                "replies": replies_by_parent.get(int(pr["id"]), []),
                "created": float(pr["created"]),
            }
            for pr in p_rows
        ]

    lead_sid = int(row["lead_source_id"]) if "lead_source_id" in set(row.keys()) and row["lead_source_id"] is not None else None
    primary_logo_url = next((it.get("source_logo_url") for it in items if it.get("source_logo_url")), None)
    if not primary_logo_url and lead_sid and lead_sid in source_logo_map:
        primary_logo_url = discovery_media.source_logo_proxy_url(lead_sid, source_logo_map[lead_sid])

    return {
        "id": cid,
        "world_event_id": int(we_id) if we_id is not None else None,
        "category": row["category"],
        "category_lock": bool(row["category_lock"]) if "category_lock" in set(row.keys()) else False,
        "title_en": clean_title_en,
        "title_fr": clean_title_fr,
        "title_rw": clean_title_rw,
        "summary_en": clean_sum_en,
        "summary_fr": clean_sum_fr,
        "summary_rw": clean_sum_rw,
        "summary_origin": row["summary_origin"] or "editorial",
        "status": row["status"],
        "source_count": source_count,
        "publishers": publishers,
        "publisher_logo_url": primary_logo_url,
        "first_seen_at": float(row["first_seen_at"]),
        "last_updated_at": float(row["last_updated_at"]),
        "published_at": float(row["published_at"]) if row["published_at"] is not None else float(row["last_updated_at"]),
        "items": items,
        "entities": entities,
        "prediction_cards": prediction_cards,
        "has_open_market_link": len(prediction_cards) > 0,
        "sensitive_blocked": sensitive,
        "followed_match": followed_match,
        "community_posts": community_posts,
        "likes_count": 0,
        "saves_count": 0,
        "comments_count": 0,
        "liked_by_me": False,
        "saved_by_me": False,
    }


def _attach_social_engagement(con, clusters: list[dict[str, Any]], viewer_id: int) -> list[dict[str, Any]]:
    """Overlay live counts and viewer-specific liked/saved flags without mutating cached dicts."""
    if not clusters:
        return []
    cids = sorted({int(c["id"]) for c in clusters})
    ph = ",".join("?" for _ in cids)
    str_cids = [str(cid) for cid in cids]

    likes_map = {
        int(r[0]): int(r[1])
        for r in con.execute(
            f"SELECT cluster_id, COUNT(*) FROM social_story_likes WHERE cluster_id IN ({ph}) GROUP BY cluster_id",
            tuple(cids),
        ).fetchall()
    }
    saves_map = {
        int(r[0]): int(r[1])
        for r in con.execute(
            f"SELECT cluster_id, COUNT(*) FROM social_story_saves WHERE cluster_id IN ({ph}) GROUP BY cluster_id",
            tuple(cids),
        ).fetchall()
    }
    comments_map = {
        str(r[0]): int(r[1])
        for r in con.execute(
            f"SELECT target_id, COUNT(*) FROM social_posts "
            f"WHERE target_type='cluster' AND status='active' AND target_id IN ({ph}) GROUP BY target_id",
            tuple(str_cids),
        ).fetchall()
    }
    liked_set = {
        int(r[0])
        for r in con.execute(
            f"SELECT cluster_id FROM social_story_likes WHERE user_id=? AND cluster_id IN ({ph})",
            (viewer_id, *cids),
        ).fetchall()
    }
    saved_set = {
        int(r[0])
        for r in con.execute(
            f"SELECT cluster_id FROM social_story_saves WHERE user_id=? AND cluster_id IN ({ph})",
            (viewer_id, *cids),
        ).fetchall()
    }

    # Overlay viewer-specific positions (`user_pick`) onto prediction cards without mutating cache
    market_ids: set[int] = set()
    for c in clusters:
        for pc in c.get("prediction_cards") or []:
            for opt in pc.get("options") or []:
                mid = int(opt.get("market_id") or 0)
                if mid > 0:
                    market_ids.add(mid)
    pos_map: dict[int, tuple[int, int]] = {}
    if market_ids:
        sorted_mids = sorted(market_ids)
        mph = ",".join("?" for _ in sorted_mids)
        for pr in con.execute(
            f"SELECT market_id, yes, no FROM positions WHERE user_id=? AND market_id IN ({mph})",
            (viewer_id, *sorted_mids),
        ).fetchall():
            pos_map[int(pr["market_id"])] = (int(pr["yes"] or 0), int(pr["no"] or 0))

    out: list[dict[str, Any]] = []
    for c in clusters:
        cid = int(c["id"])
        cards_out = []
        for pc in c.get("prediction_cards") or []:
            pick = None
            for opt in pc.get("options") or []:
                mid = int(opt.get("market_id") or 0)
                yes_q, no_q = pos_map.get(mid, (0, 0))
                qty = yes_q if opt.get("side") == "yes" else no_q
                if qty > 0:
                    pick = {
                        "market_id": mid,
                        "side": opt.get("side"),
                        "qty": qty,
                        "label_en": opt.get("label_en"),
                        "label_fr": opt.get("label_fr"),
                        "label_rw": opt.get("label_rw"),
                    }
                    break
            cards_out.append({**pc, "user_pick": pick})
        out.append({
            **c,
            "prediction_cards": cards_out,
            "likes_count": likes_map.get(cid, 0),
            "saves_count": saves_map.get(cid, 0),
            "comments_count": comments_map.get(str(cid), 0),
            "liked_by_me": cid in liked_set,
            "saved_by_me": cid in saved_set,
        })
    return out


def _load_user_follows(con, user_id: int) -> tuple[set[str], set[str], set[str]]:
    rows = con.execute(
        "SELECT target_type, target_id FROM user_follows WHERE user_id=?",
        (user_id,),
    ).fetchall()
    ent: set[str] = set()
    cat: set[str] = set()
    we: set[str] = set()
    for r in rows:
        tt = r["target_type"]
        tid = str(r["target_id"])
        if tt == "entity":
            ent.add(tid)
        elif tt == "category":
            cat.add(tid)
        elif tt == "world_event":
            we.add(tid)
    return ent, cat, we


def register_discovery_public_routes(app, conn, current, settings) -> None:
    """Register authenticated Stage 3 Discovery reader, Watch, Follow & Context endpoints."""
    fee_per_contract = int(getattr(settings, "fee_per_contract", 1))

    @app.get("/api/discovery/feed")
    def get_discovery_feed(
        tab: Literal["for_you", "latest", "following", "saved"] = Query(default="for_you"),
        category: str = Query(default=""),
        q: str = Query(default=""),
        limit: int = Query(default=20, ge=1, le=50),
        offset: int = Query(default=0, ge=0),
        cursor: str | None = Query(default=None, max_length=128),
        user=Depends(current),
        con=Depends(conn),
    ):
        now = time.time()
        uid = int(user["id"])
        f_ent, f_cat, f_we = _load_user_follows(con, uid)
        eff_offset = discovery_search.decode_cursor(cursor) if cursor else int(offset)
        clean_cat = category.strip()
        clean_q = q.strip()
        engine_name = discovery_search.search_engine_name(con)

        use_shared_cache = tab != "saved"
        cache_ver = discovery_search.get_feed_cache_version()
        cache_key = discovery_search.build_feed_cache_key(
            version=cache_ver,
            tab=tab,
            category=clean_cat,
            q=clean_q,
            f_ent=f_ent,
            f_cat=f_cat,
            f_we=f_we,
            limit=limit,
            offset=eff_offset,
        )
        if use_shared_cache:
            cached = discovery_search.get_cached_feed(cache_key)
            if cached is not None:
                return {
                    **cached,
                    "clusters": _attach_social_engagement(con, cached.get("clusters", []), uid),
                    "cache_hit": True,
                }

        if tab == "saved":
            clauses = ["sc.status='published'", "sc.merged_into_cluster_id IS NULL", "sv.user_id=?"]
            params: list[Any] = [uid]
            if clean_cat and clean_cat.lower() != "all":
                clauses.append("LOWER(sc.category)=LOWER(?)")
                params.append(clean_cat)
            rows = con.execute(
                f"SELECT sc.* FROM story_clusters sc "
                f"JOIN social_story_saves sv ON sv.cluster_id = sc.id "
                f"WHERE {' AND '.join(clauses)} "
                "ORDER BY sv.created DESC, sc.id DESC LIMIT 120",
                tuple(params),
            ).fetchall()
        elif clean_q:
            matched_ids = discovery_search.search_cluster_ids(
                con, clean_q, category=clean_cat, limit=120
            )
            rows = []
            if matched_ids:
                ph = ",".join("?" for _ in matched_ids)
                by_id = {
                    int(r["id"]): r
                    for r in con.execute(
                        f"SELECT * FROM story_clusters WHERE id IN ({ph}) "
                        "AND status='published' AND merged_into_cluster_id IS NULL",
                        tuple(matched_ids),
                    ).fetchall()
                }
                rows = [by_id[mid] for mid in matched_ids if mid in by_id]
        else:
            clauses = ["status='published'", "merged_into_cluster_id IS NULL"]
            params: list[Any] = []
            if clean_cat and clean_cat.lower() != "all":
                clauses.append("LOWER(category)=LOWER(?)")
                params.append(clean_cat)
            rows = con.execute(
                f"SELECT * FROM story_clusters WHERE {' AND '.join(clauses)} "
                "ORDER BY published_at DESC, last_updated_at DESC, id DESC LIMIT 120",
                tuple(params),
            ).fetchall()

        clusters = [
            _enrich_cluster(
                con,
                r,
                now=now,
                fee_per_contract=fee_per_contract,
                followed_entity_ids=f_ent,
                followed_categories=f_cat,
                followed_world_event_ids=f_we,
            )
            for r in rows
        ]

        if tab == "following":
            clusters = [c for c in clusters if c["followed_match"]]
        elif tab == "for_you":
            # Strictly neutral ranking: freshness + followed match + source variety.
            # NEVER uses betting volume, trade activity, or price volatility.
            clusters.sort(
                key=lambda c: (
                    discovery_search.compute_neutral_rank_score(c, now=now),
                    c["published_at"],
                    c["id"],
                ),
                reverse=True,
            )
            clusters = discovery_search.apply_diversity_cap(
                clusters, max_consecutive=discovery_search.DIVERSITY_MAX_CONSECUTIVE
            )
        elif tab == "latest":
            clusters.sort(key=lambda c: (c["published_at"], c["id"]), reverse=True)

        total = len(clusters)
        paged = clusters[eff_offset : eff_offset + limit]
        has_more = (eff_offset + len(paged)) < total
        next_cursor = discovery_search.encode_cursor(eff_offset + len(paged)) if has_more else None

        # Right-rail supporting blocks (compact, honest data only)
        upcoming_rows = con.execute(
            "SELECT id, category, title, title_en, title_fr, title_rw, closes_at "
            "FROM markets WHERE status='open' AND closes_at>? "
            "ORDER BY closes_at ASC, id ASC LIMIT 5",
            (now,),
        ).fetchall()
        key_dates = [
            {
                "market_id": int(ur["id"]),
                "category": ur["category"],
                "title_en": ur["title_en"] or ur["title"],
                "title_fr": ur["title_fr"] or ur["title"],
                "title_rw": ur["title_rw"] or ur["title"],
                "closes_at": float(ur["closes_at"]),
            }
            for ur in upcoming_rows
        ]

        obs_rows = con.execute(
            "SELECT id, series_code, period, value, unit, release_type, source_url, source, published, updated "
            "FROM observations ORDER BY COALESCE(published, updated) DESC, id DESC LIMIT 4"
        ).fetchall()

        def _parse_obs_num(val: Any) -> float | None:
            if val is None:
                return None
            try:
                return float(str(val).strip())
            except (TypeError, ValueError):
                return None

        latest_official_data = [
            {
                "id": int(orow["id"]),
                "series_code": orow["series_code"],
                "period": orow["period"] or "",
                "value_num": _parse_obs_num(orow["value"]),
                "value_text": str(orow["value"]) if orow["value"] is not None else None,
                "unit": orow["unit"] or "",
                "release_type": orow["release_type"] or "first_published",
                "source_url": orow["source_url"] or "",
                "published_at": float(orow["published"]) if orow["published"] else None,
                "attribution": (
                    "NISR · CC BY 4.0"
                    if "CPI" in (orow["series_code"] or "").upper()
                    or "NISR" in (orow["source"] or "").upper()
                    else "BNR · CC BY 4.0"
                    if "BNR" in (orow["source"] or "").upper()
                    or "BNR" in (orow["series_code"] or "").upper()
                    else (orow["source"] or "Official Data")
                ),
            }
            for orow in obs_rows
        ]

        wq_rows = con.execute(
            "SELECT w.id AS wq_id, w.batch_date, c.* "
            "FROM watch_queue_items w JOIN content_items c ON c.id = w.content_item_id "
            "WHERE w.status='published' AND c.item_type='youtube_video' "
            "AND c.deleted_upstream=0 AND COALESCE(c.withdrawn, 0)=0 "
            "ORDER BY w.batch_date DESC, w.position ASC, w.id ASC LIMIT 3"
        ).fetchall()
        wq_logo_map = _load_source_logo_map(
            con,
            {
                int(r["data_source_id"])
                for r in wq_rows
                if "data_source_id" in r.keys() and r["data_source_id"] is not None
            },
        )
        latest_watch_clips = [
            _serialize_content_item(r, watch_item_id=int(r["wq_id"]), source_logo_map=wq_logo_map)
            for r in wq_rows
        ]

        social_rows = con.execute(
            "SELECT p.id, p.target_type, p.target_id, p.body, p.created, u.name AS author_name "
            "FROM social_posts p JOIN users u ON u.id = p.author_id "
            "WHERE p.status='active' AND p.parent_id IS NULL "
            "ORDER BY p.created DESC, p.id DESC LIMIT 2"
        ).fetchall()
        community_highlights = [
            {
                "id": int(sr["id"]),
                "target_type": sr["target_type"],
                "target_id": sr["target_id"],
                "body": _truncate_excerpt(sr["body"], 220),
                "author_name": sr["author_name"],
                "created": float(sr["created"]),
            }
            for sr in social_rows
        ]

        ai_posture = ai_pipeline.get_public_ai_posture(con, settings.connector_secret_key)

        payload = {
            "tab": tab,
            "category": clean_cat or "All",
            "total": total,
            "clusters": paged,
            "next_cursor": next_cursor,
            "has_more": has_more,
            "key_dates": key_dates,
            "latest_official_data": latest_official_data,
            "latest_watch_clips": latest_watch_clips,
            "community_highlights": community_highlights,
            "follows_count": len(f_ent) + len(f_cat) + len(f_we),
            "followed_categories": sorted(f_cat),
            "ai_status": "active" if ai_posture["ai_enabled"] else "off",
            "ranking_policy": discovery_search.RANKING_POLICY,
            "diversity_cap": discovery_search.DIVERSITY_MAX_CONSECUTIVE,
            "search_engine": engine_name,
            "cache_hit": False,
        }
        if use_shared_cache:
            discovery_search.set_cached_feed(cache_key, payload)
        return {
            **payload,
            "clusters": _attach_social_engagement(con, paged, uid),
        }

    @app.get("/api/discovery/stream")
    async def discovery_stream(
        request: Request,
        user=Depends(current),
    ):
        """Authenticated SSE stream notifying readers when Discovery feed updates."""
        async def events():
            last_version = ""
            for _ in range(30):
                if await request.is_disconnected():
                    break
                cur_version = discovery_search.get_feed_cache_version()
                if cur_version != last_version:
                    last_version = cur_version
                    msg = json.dumps({
                        "event": "discovery_update",
                        "version": cur_version,
                        "ts": time.time(),
                        "ranking_policy": discovery_search.RANKING_POLICY,
                    })
                    yield f"event: discovery\ndata: {msg}\n\n"
                else:
                    yield ": keepalive\n\n"
                await asyncio.sleep(2)

        return StreamingResponse(
            events(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.get("/api/discovery/stories/{cluster_id}")
    def get_story_detail(
        cluster_id: int,
        user=Depends(current),
        con=Depends(conn),
    ):
        now = time.time()
        uid = int(user["id"])
        f_ent, f_cat, f_we = _load_user_follows(con, uid)

        row = con.execute("SELECT * FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Story not found")

        redirected_from: int | None = None
        if row["merged_into_cluster_id"]:
            redirected_from = cluster_id
            target = con.execute(
                "SELECT * FROM story_clusters WHERE id=?",
                (int(row["merged_into_cluster_id"]),),
            ).fetchone()
            if target:
                row = target

        if row["status"] != "published":
            raise HTTPException(404, "Story is not published")

        story = _enrich_cluster(
            con,
            row,
            now=now,
            fee_per_contract=fee_per_contract,
            followed_entity_ids=f_ent,
            followed_categories=f_cat,
            followed_world_event_ids=f_we,
            include_discussion=True,
        )
        story = _attach_social_engagement(con, [story], uid)[0]
        if redirected_from is not None:
            story["redirected_from_cluster_id"] = redirected_from

        # Linked official observations (if any content_item references an observation or world event)
        obs_rows = con.execute(
            "SELECT o.id, o.series_code, o.period, o.value, o.unit, "
            "o.release_type, o.source_url, o.published, o.updated "
            "FROM content_links cl JOIN observations o ON o.id = cl.source_id "
            "WHERE cl.source_type='observation' AND cl.target_type='world_event' "
            "AND cl.status='approved' AND cl.target_id=? "
            "ORDER BY COALESCE(o.published, o.updated) DESC LIMIT 6",
            (int(story["world_event_id"] or 0),),
        ).fetchall() if story["world_event_id"] else []

        def _parse_story_obs_num(val: Any) -> float | None:
            if val is None:
                return None
            try:
                return float(str(val).strip())
            except (TypeError, ValueError):
                return None

        story["official_observations"] = [
            {
                "id": int(orow["id"]),
                "series_code": orow["series_code"],
                "period": orow["period"] or "",
                "value_num": _parse_story_obs_num(orow["value"]),
                "value_text": str(orow["value"]) if orow["value"] is not None else None,
                "unit": orow["unit"] or "",
                "release_type": orow["release_type"] or "first_published",
                "source_url": orow["source_url"] or "",
                "published_at": float(orow["published"]) if orow["published"] else None,
            }
            for orow in obs_rows
        ]
        # Overlay viewer-specific liked_by_me on community_posts & replies
        c_posts = story.get("community_posts") or []
        all_post_ids: list[int] = []
        for cp in c_posts:
            all_post_ids.append(int(cp["id"]))
            for rep in cp.get("replies") or []:
                all_post_ids.append(int(rep["id"]))
        if all_post_ids:
            pph = ",".join("?" for _ in all_post_ids)
            liked_post_ids = {
                int(lr[0])
                for lr in con.execute(
                    f"SELECT post_id FROM social_likes WHERE user_id=? AND post_id IN ({pph})",
                    (uid, *all_post_ids),
                ).fetchall()
            }
            for cp in c_posts:
                cp["liked_by_me"] = int(cp["id"]) in liked_post_ids
                for rep in cp.get("replies") or []:
                    rep["liked_by_me"] = int(rep["id"]) in liked_post_ids
        return story

    @app.get("/api/discovery/watch")
    def get_watch_queue(
        item_id: int | None = Query(default=None, ge=1),
        user=Depends(current),
        con=Depends(conn),
    ):
        uid = int(user["id"])
        rows = con.execute(
            "SELECT w.id AS wq_id, w.batch_date, w.position, w.status AS wq_status, "
            "c.*, sc.status AS cluster_status, sc.title_en AS cluster_title_en, "
            "sc.title_fr AS cluster_title_fr, sc.title_rw AS cluster_title_rw, "
            "p.completed_at, p.skipped "
            "FROM watch_queue_items w "
            "JOIN content_items c ON c.id = w.content_item_id "
            "LEFT JOIN story_clusters sc ON sc.id = c.cluster_id "
            "LEFT JOIN user_watch_progress p "
            "  ON p.watch_queue_item_id = w.id AND p.user_id = ? "
            "WHERE w.status = 'published' AND c.item_type = 'youtube_video' "
            "AND c.deleted_upstream = 0 AND COALESCE(c.withdrawn, 0) = 0 "
            "ORDER BY w.batch_date DESC, w.position ASC, w.id ASC",
            (uid,),
        ).fetchall()

        saved_cluster_ids = {
            int(sr[0])
            for sr in con.execute(
                "SELECT cluster_id FROM social_story_saves WHERE user_id=?",
                (uid,),
            ).fetchall()
        }

        # Restrict to the latest active batch (finite daily queue, max 12)
        batch_date = rows[0]["batch_date"] if rows else dt.datetime.now(KIGALI_TZ).strftime("%Y-%m-%d")
        batch_rows = [r for r in rows if r["batch_date"] == batch_date][:12]

        watch_logo_map = _load_source_logo_map(
            con,
            {
                int(r["data_source_id"])
                for r in batch_rows
                if "data_source_id" in r.keys() and r["data_source_id"] is not None
            },
        )
        items = []
        completed_count = 0
        for r in batch_rows:
            is_completed = r["completed_at"] is not None and not bool(r["skipped"])
            is_skipped = bool(r["skipped"])
            if is_completed or is_skipped:
                completed_count += 1
            ser = _serialize_content_item(r, watch_item_id=int(r["wq_id"]), source_logo_map=watch_logo_map)
            linked_story_id = (
                int(r["cluster_id"])
                if r["cluster_id"] is not None and r["cluster_status"] == "published"
                else None
            )
            items.append({
                **ser,
                "watch_queue_item_id": int(r["wq_id"]),
                "batch_date": r["batch_date"],
                "position": int(r["position"] or 0),
                "completed": is_completed,
                "skipped": is_skipped,
                "completed_at": float(r["completed_at"]) if r["completed_at"] is not None else None,
                "linked_story_id": linked_story_id,
                "linked_story_title_en": r["cluster_title_en"] if linked_story_id else None,
                "linked_story_title_fr": r["cluster_title_fr"] if linked_story_id else None,
                "linked_story_title_rw": r["cluster_title_rw"] if linked_story_id else None,
                "saved_by_me": bool(linked_story_id and linked_story_id in saved_cluster_ids),
            })

        focus_item = None
        if item_id is not None:
            for it in items:
                if int(it["id"]) == item_id:
                    focus_item = it
                    break
            if focus_item is None:
                f_row = con.execute(
                    "SELECT c.*, sc.status AS cluster_status, sc.title_en AS cluster_title_en, "
                    "sc.title_fr AS cluster_title_fr, sc.title_rw AS cluster_title_rw "
                    "FROM content_items c LEFT JOIN story_clusters sc ON sc.id = c.cluster_id "
                    "WHERE c.id=? AND c.item_type='youtube_video' AND c.deleted_upstream=0 AND COALESCE(c.withdrawn, 0)=0 "
                    "AND (sc.status='published' OR c.status='published') LIMIT 1",
                    (item_id,),
                ).fetchone()
                if f_row:
                    ser = _serialize_content_item(f_row, watch_item_id=None)
                    linked_story_id = (
                        int(f_row["cluster_id"])
                        if f_row["cluster_id"] is not None and f_row["cluster_status"] == "published"
                        else None
                    )
                    focus_item = {
                        **ser,
                        "watch_queue_item_id": None,
                        "batch_date": batch_date,
                        "position": 0,
                        "completed": False,
                        "skipped": False,
                        "completed_at": None,
                        "linked_story_id": linked_story_id,
                        "linked_story_title_en": f_row["cluster_title_en"] if linked_story_id else None,
                        "linked_story_title_fr": f_row["cluster_title_fr"] if linked_story_id else None,
                        "linked_story_title_rw": f_row["cluster_title_rw"] if linked_story_id else None,
                        "saved_by_me": bool(linked_story_id and linked_story_id in saved_cluster_ids),
                    }

        # Attach prediction cards from linked published clusters so Watch uses the exact same shared component
        watch_now = time.time()
        all_watch_items = list(items) + ([focus_item] if focus_item is not None else [])
        watch_cids = sorted({
            int(it["linked_story_id"])
            for it in all_watch_items
            if it.get("linked_story_id")
        })
        watch_cards_by_cid: dict[int, list[dict[str, Any]]] = {}
        if watch_cids:
            cph = ",".join("?" for _ in watch_cids)
            cl_rows = {
                int(cr["id"]): cr
                for cr in con.execute(
                    f"SELECT id, title_en, summary_en FROM story_clusters WHERE id IN ({cph}) AND status='published'",
                    tuple(watch_cids),
                ).fetchall()
            }
            link_rows_by_cid: dict[int, list[dict[str, Any]]] = {}
            for lr in con.execute(
                f"SELECT * FROM content_links WHERE source_type='cluster' AND status='approved' AND source_id IN ({cph}) ORDER BY id ASC",
                tuple(watch_cids),
            ).fetchall():
                link_rows_by_cid.setdefault(int(lr["source_id"]), []).append(dict(lr))
            tmp_clusters = []
            for cid in watch_cids:
                cr = cl_rows.get(cid)
                if not cr:
                    continue
                story_txt = f"{cr['title_en'] or ''} {cr['summary_en'] or ''}"
                if discovery_text.is_sensitive_story(cr["title_en"] or "", cr["summary_en"] or "", []):
                    continue
                pcs = _build_prediction_cards(
                    con,
                    link_rows_by_cid.get(cid, []),
                    now=watch_now,
                    fee_per_contract=fee_per_contract,
                    story_text=story_txt,
                    allow_inactive=True,
                )
                if pcs:
                    tmp_clusters.append({"id": cid, "prediction_cards": pcs})
            if tmp_clusters:
                for enriched in _attach_social_engagement(con, tmp_clusters, uid):
                    watch_cards_by_cid[int(enriched["id"])] = enriched["prediction_cards"]

        for it in items:
            lid = it.get("linked_story_id")
            it["prediction_cards"] = watch_cards_by_cid.get(int(lid), []) if lid else []
        if focus_item is not None:
            flid = focus_item.get("linked_story_id")
            focus_item["prediction_cards"] = watch_cards_by_cid.get(int(flid), []) if flid else []

        total_count = len(items)
        all_caught_up = total_count > 0 and completed_count >= total_count
        return {
            "batch_date": batch_date,
            "items": items,
            "focus_item": focus_item,
            "total_count": total_count,
            "completed_count": completed_count,
            "all_caught_up": all_caught_up,
            "finite": True,
        }

    @app.post("/api/discovery/watch/{watch_queue_item_id}/progress")
    def record_watch_progress(
        watch_queue_item_id: int,
        body: WatchProgressBody,
        user=Depends(current),
        con=Depends(conn),
    ):
        uid = int(user["id"])
        wq = con.execute(
            "SELECT id, batch_date FROM watch_queue_items WHERE id=? AND status='published'",
            (watch_queue_item_id,),
        ).fetchone()
        if not wq:
            raise HTTPException(404, "Watch item not found")

        now = time.time()
        with db.tx(con):
            existing = con.execute(
                "SELECT 1 FROM user_watch_progress WHERE user_id=? AND watch_queue_item_id=?",
                (uid, watch_queue_item_id),
            ).fetchone()
            if existing:
                con.execute(
                    "UPDATE user_watch_progress SET completed_at=?, skipped=? "
                    "WHERE user_id=? AND watch_queue_item_id=?",
                    (now, int(bool(body.skipped)), uid, watch_queue_item_id),
                )
            else:
                con.execute(
                    "INSERT INTO user_watch_progress (user_id, watch_queue_item_id, completed_at, skipped) "
                    "VALUES (?, ?, ?, ?)",
                    (uid, watch_queue_item_id, now, int(bool(body.skipped))),
                )

        batch_rows = con.execute(
            "SELECT w.id, p.completed_at FROM watch_queue_items w "
            "LEFT JOIN user_watch_progress p ON p.watch_queue_item_id=w.id AND p.user_id=? "
            "WHERE w.batch_date=? AND w.status='published'",
            (uid, wq["batch_date"]),
        ).fetchall()
        total_count = len(batch_rows)
        completed_count = sum(1 for r in batch_rows if r["completed_at"] is not None)
        return {
            "ok": True,
            "watch_queue_item_id": watch_queue_item_id,
            "completed": bool(body.completed and not body.skipped),
            "skipped": bool(body.skipped),
            "completed_count": completed_count,
            "total_count": total_count,
            "all_caught_up": total_count > 0 and completed_count >= total_count,
        }

    @app.post("/api/discovery/watch/reset")
    def reset_watch_progress(
        user=Depends(current),
        con=Depends(conn),
    ):
        uid = int(user["id"])
        with db.tx(con):
            con.execute("DELETE FROM user_watch_progress WHERE user_id=?", (uid,))
        return {"ok": True}

    @app.get("/api/discovery/entities")
    def list_public_entities(
        category: str = Query(default=""),
        q: str = Query(default=""),
        user=Depends(current),
        con=Depends(conn),
    ):
        uid = int(user["id"])
        f_ent, f_cat, _ = _load_user_follows(con, uid)
        clauses = ["status='active'"]
        params: list[Any] = []
        if category.strip() and category.strip().lower() != "all":
            clauses.append("LOWER(category)=LOWER(?)")
            params.append(category.strip())
        if q.strip():
            like = f"%{q.strip()}%"
            clauses.append("(name_en LIKE ? OR name_fr LIKE ? OR name_rw LIKE ? OR slug LIKE ?)")
            params.extend([like, like, like, like])
        rows = con.execute(
            f"SELECT id, entity_type, slug, name_en, name_fr, name_rw, category, logo_url "
            f"FROM entities WHERE {' AND '.join(clauses)} ORDER BY category ASC, name_en ASC LIMIT 120",
            tuple(params),
        ).fetchall()
        return {
            "entities": [
                {
                    "id": int(r["id"]),
                    "entity_type": r["entity_type"],
                    "slug": r["slug"],
                    "name_en": r["name_en"],
                    "name_fr": r["name_fr"] or r["name_en"],
                    "name_rw": r["name_rw"] or r["name_en"],
                    "category": r["category"] or "",
                    "logo_url": r["logo_url"],
                    "is_followed": str(r["id"]) in f_ent,
                }
                for r in rows
            ],
            "categories": [
                {"key": c, "is_followed": c in f_cat}
                for c in ALLOWED_CATEGORIES
            ],
        }

    @app.get("/api/discovery/follows")
    def get_user_follows(
        user=Depends(current),
        con=Depends(conn),
    ):
        uid = int(user["id"])
        f_ent, f_cat, f_we = _load_user_follows(con, uid)
        followed_entities: list[dict[str, Any]] = []
        if f_ent:
            ids = [int(x) for x in f_ent if x.isdigit()]
            if ids:
                ph = ",".join("?" for _ in ids)
                erows = con.execute(
                    f"SELECT id, entity_type, slug, name_en, name_fr, name_rw, category, logo_url "
                    f"FROM entities WHERE id IN ({ph}) ORDER BY name_en ASC",
                    tuple(ids),
                ).fetchall()
                followed_entities = [
                    {
                        "id": int(r["id"]),
                        "entity_type": r["entity_type"],
                        "slug": r["slug"],
                        "name_en": r["name_en"],
                        "name_fr": r["name_fr"] or r["name_en"],
                        "name_rw": r["name_rw"] or r["name_en"],
                        "category": r["category"] or "",
                        "logo_url": r["logo_url"],
                        "is_followed": True,
                    }
                    for r in erows
                ]
        return {
            "entities": followed_entities,
            "categories": sorted(f_cat),
            "world_events": sorted(f_we),
            "all_categories": [
                {"key": c, "is_followed": c in f_cat}
                for c in ALLOWED_CATEGORIES
            ],
        }

    @app.post("/api/discovery/follows")
    def add_user_follow(
        body: FollowBody,
        user=Depends(current),
        con=Depends(conn),
    ):
        uid = int(user["id"])
        tid = body.target_id.strip()
        if body.target_type == "category" and tid not in ALLOWED_CATEGORIES:
            raise HTTPException(400, "Unknown category")
        if body.target_type == "entity":
            if not tid.isdigit() or not con.execute(
                "SELECT 1 FROM entities WHERE id=?", (int(tid),)
            ).fetchone():
                raise HTTPException(404, "Entity not found")
        now = time.time()
        with db.tx(con):
            con.execute(
                "INSERT OR IGNORE INTO user_follows (user_id, target_type, target_id, created_at) "
                "VALUES (?, ?, ?, ?)",
                (uid, body.target_type, tid, now),
            )
        return {"ok": True, "target_type": body.target_type, "target_id": tid}

    @app.delete("/api/discovery/follows")
    def remove_user_follow(
        target_type: Literal["entity", "category", "world_event"] = Query(...),
        target_id: str = Query(..., min_length=1, max_length=120),
        user=Depends(current),
        con=Depends(conn),
    ):
        uid = int(user["id"])
        with db.tx(con):
            con.execute(
                "DELETE FROM user_follows WHERE user_id=? AND target_type=? AND target_id=?",
                (uid, target_type, target_id.strip()),
            )
        return {"ok": True, "target_type": target_type, "target_id": target_id.strip()}

    @app.get("/api/discovery/context")
    def get_market_or_event_context(
        market_id: int | None = Query(default=None, ge=1),
        event_id: int | None = Query(default=None, ge=1),
        user=Depends(current),
        con=Depends(conn),
    ):
        if market_id is None and event_id is None:
            raise HTTPException(400, "market_id or event_id is required")
        now = time.time()
        uid = int(user["id"])
        f_ent, f_cat, f_we = _load_user_follows(con, uid)

        cluster_ids: set[int] = set()
        resolved_event_id = event_id
        if market_id is not None:
            m_row = con.execute(
                "SELECT event_id, world_event_id FROM markets WHERE id=?", (market_id,)
            ).fetchone()
            if m_row:
                if resolved_event_id is None and m_row["event_id"] is not None:
                    resolved_event_id = int(m_row["event_id"])
                if m_row["world_event_id"] is not None:
                    for cr in con.execute(
                        "SELECT id FROM story_clusters WHERE world_event_id=? AND status='published'",
                        (int(m_row["world_event_id"]),),
                    ).fetchall():
                        cluster_ids.add(int(cr["id"]))
            for lr in con.execute(
                "SELECT source_id FROM content_links "
                "WHERE source_type='cluster' AND target_type='market' AND target_id=? AND status='approved'",
                (market_id,),
            ).fetchall():
                cluster_ids.add(int(lr["source_id"]))

        if resolved_event_id is not None:
            ev_row = con.execute(
                "SELECT world_event_id FROM events WHERE id=?", (resolved_event_id,)
            ).fetchone()
            if ev_row and ev_row["world_event_id"] is not None:
                for cr in con.execute(
                    "SELECT id FROM story_clusters WHERE world_event_id=? AND status='published'",
                    (int(ev_row["world_event_id"]),),
                ).fetchall():
                    cluster_ids.add(int(cr["id"]))
            for lr in con.execute(
                "SELECT source_id FROM content_links "
                "WHERE source_type='cluster' AND target_type='event' AND target_id=? AND status='approved'",
                (resolved_event_id,),
            ).fetchall():
                cluster_ids.add(int(lr["source_id"]))

        stories: list[dict[str, Any]] = []
        if cluster_ids:
            ph = ",".join("?" for _ in cluster_ids)
            crows = con.execute(
                f"SELECT * FROM story_clusters WHERE id IN ({ph}) AND status='published' "
                "AND merged_into_cluster_id IS NULL ORDER BY published_at DESC, id DESC LIMIT 12",
                tuple(sorted(cluster_ids)),
            ).fetchall()
            stories = [
                _enrich_cluster(
                    con,
                    cr,
                    now=now,
                    fee_per_contract=fee_per_contract,
                    followed_entity_ids=f_ent,
                    followed_categories=f_cat,
                    followed_world_event_ids=f_we,
                )
                for cr in crows
            ]

        return {
            "market_id": market_id,
            "event_id": resolved_event_id,
            "stories": _attach_social_engagement(con, stories, uid),
        }

    @app.get("/api/discovery/search")
    def unified_discovery_search(
        q: str = Query(default="", max_length=160),
        limit: int = Query(default=10, ge=1, le=25),
        cursor: str | None = Query(default=None, max_length=128),
        user=Depends(current),
        con=Depends(conn),
    ):
        now = time.time()
        uid = int(user["id"])
        f_ent, f_cat, f_we = _load_user_follows(con, uid)
        clean_q = q.strip()
        q_lower = clean_q.lower()
        eff_offset = discovery_search.decode_cursor(cursor) if cursor else 0
        engine_name = discovery_search.search_engine_name(con)

        if clean_q:
            all_story_ids = discovery_search.search_cluster_ids(con, clean_q, limit=120)
            total_stories = len(all_story_ids)
            page_ids = all_story_ids[eff_offset : eff_offset + limit]
            story_rows = []
            if page_ids:
                ph = ",".join("?" for _ in page_ids)
                by_id = {
                    int(r["id"]): r
                    for r in con.execute(
                        f"SELECT * FROM story_clusters WHERE id IN ({ph}) "
                        "AND status='published' AND merged_into_cluster_id IS NULL",
                        tuple(page_ids),
                    ).fetchall()
                }
                story_rows = [by_id[mid] for mid in page_ids if mid in by_id]
            matched_stories = [
                _enrich_cluster(
                    con,
                    sr,
                    now=now,
                    fee_per_contract=fee_per_contract,
                    followed_entity_ids=f_ent,
                    followed_categories=f_cat,
                    followed_world_event_ids=f_we,
                )
                for sr in story_rows
            ]
            has_more_stories = (eff_offset + len(matched_stories)) < total_stories
            next_cursor = (
                discovery_search.encode_cursor(eff_offset + len(matched_stories))
                if has_more_stories
                else None
            )
        else:
            story_rows = con.execute(
                "SELECT * FROM story_clusters "
                "WHERE status='published' AND merged_into_cluster_id IS NULL "
                "ORDER BY published_at DESC, id DESC LIMIT ?",
                (min(limit, 5),),
            ).fetchall()
            matched_stories = [
                _enrich_cluster(
                    con,
                    sr,
                    now=now,
                    fee_per_contract=fee_per_contract,
                    followed_entity_ids=f_ent,
                    followed_categories=f_cat,
                    followed_world_event_ids=f_we,
                )
                for sr in story_rows
            ]
            has_more_stories = False
            next_cursor = None

        if clean_q:
            ent_ids = discovery_search.search_entity_ids(con, clean_q, limit=limit)
            ent_rows = []
            if ent_ids:
                ph = ",".join("?" for _ in ent_ids)
                by_eid = {
                    int(r["id"]): r
                    for r in con.execute(
                        f"SELECT id, entity_type, slug, name_en, name_fr, name_rw, category, logo_url "
                        f"FROM entities WHERE id IN ({ph}) AND status='active'",
                        tuple(ent_ids),
                    ).fetchall()
                }
                ent_rows = [by_eid[eid] for eid in ent_ids if eid in by_eid]
        else:
            ent_rows = con.execute(
                "SELECT id, entity_type, slug, name_en, name_fr, name_rw, category, logo_url "
                "FROM entities WHERE status='active' ORDER BY name_en ASC LIMIT ?",
                (limit,),
            ).fetchall()

        matched_entities = [
            {
                "id": int(er["id"]),
                "entity_type": er["entity_type"],
                "slug": er["slug"],
                "name_en": er["name_en"],
                "name_fr": er["name_fr"] or er["name_en"],
                "name_rw": er["name_rw"] or er["name_en"],
                "category": er["category"] or "",
                "logo_url": er["logo_url"],
                "is_followed": str(er["id"]) in f_ent,
            }
            for er in ent_rows
        ]

        matched_topics = [
            {"key": c, "is_followed": c in f_cat}
            for c in ALLOWED_CATEGORIES
            if not q_lower or q_lower in c.lower()
        ]

        m_rows = con.execute(
            "SELECT * FROM markets WHERE status='open' AND closes_at>? "
            "ORDER BY created DESC, id DESC LIMIT 120",
            (now,),
        ).fetchall()
        matched_markets = []
        for mr in m_rows:
            keys = set(mr.keys())
            hay = " ".join([
                mr["title"] or "",
                (mr["title_en"] if "title_en" in keys and mr["title_en"] else "") or "",
                (mr["title_fr"] if "title_fr" in keys and mr["title_fr"] else "") or "",
                (mr["title_rw"] if "title_rw" in keys and mr["title_rw"] else "") or "",
                mr["category"] or "",
                mr["source"] or "",
            ]).lower()
            if not q_lower or q_lower in hay:
                snap = _market_quote_snapshot(con, mr, fee_per_contract)
                matched_markets.append({
                    **snap,
                    "category": mr["category"],
                    "source": mr["source"] or "",
                })
                if len(matched_markets) >= limit:
                    break

        return {
            "query": clean_q,
            "search_engine": engine_name,
            "next_cursor": next_cursor,
            "has_more": has_more_stories,
            "stories": _attach_social_engagement(con, matched_stories, uid),
            "entities": matched_entities,
            "topics": matched_topics,
            "markets": matched_markets,
        }

    # ---- Same-Origin Media & Publisher Logo Serving (CSP-safe, DB-allowlisted) ----

    @app.get("/api/discovery/source-logos/{filename}")
    def serve_source_logo(filename: str):
        resolved = discovery_media.resolve_source_logo_file(getattr(settings, "db_path", None), filename)
        if resolved is None:
            raise HTTPException(404, "Logo not found")
        path, mime = resolved
        return FileResponse(
            path,
            media_type=mime,
            headers={
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "public, max-age=86400",
            },
        )

    @app.get("/api/discovery/media/source/{source_id}")
    def serve_source_media_logo(source_id: int, con=Depends(conn)):
        row = con.execute("SELECT logo_url FROM data_sources WHERE id=?", (source_id,)).fetchone()
        if not row or not row["logo_url"]:
            raise HTTPException(404, "Source logo not found")
        logo_url = str(row["logo_url"]).strip()
        db_path = getattr(settings, "db_path", None)
        if discovery_media.is_local_logo_url(logo_url):
            filename = logo_url[len("/api/discovery/source-logos/") :].strip()
            resolved = discovery_media.resolve_source_logo_file(db_path, filename)
            if resolved is None:
                raise HTTPException(404, "Logo file missing")
            path, mime = resolved
        else:
            try:
                path, mime = discovery_media.fetch_and_cache_remote_image(db_path, logo_url)
            except Exception:
                raise HTTPException(404, "Source logo unavailable")
        return FileResponse(
            path,
            media_type=mime,
            headers={
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "public, max-age=86400",
            },
        )

    @app.get("/api/discovery/media/item/{item_id}")
    def serve_item_media_image(item_id: int, con=Depends(conn)):
        row = con.execute(
            "SELECT thumbnail_url FROM content_items WHERE id=? AND deleted_upstream=0 AND COALESCE(withdrawn, 0)=0",
            (item_id,),
        ).fetchone()
        if not row or not row["thumbnail_url"]:
            raise HTTPException(404, "Article image not found")
        raw_url = str(row["thumbnail_url"]).strip()
        db_path = getattr(settings, "db_path", None)
        try:
            path, mime = discovery_media.fetch_and_cache_remote_image(db_path, raw_url)
        except Exception:
            raise HTTPException(404, "Article image unavailable")
        return FileResponse(
            path,
            media_type=mime,
            headers={
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "public, max-age=86400",
            },
        )


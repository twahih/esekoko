"""Stage 2 Discovery Schema Seeding, Editorial Desk & Ingestion Ops Routes.

Strict invariants:
- Zero AI calls and zero X API billing in Stage 2 ("AI off — manual review active").
- `content_operator` role can curate stories, edit trilingual summaries, approve soft
  `content_links`, curate `watch_queue_items`, and escalate a Market Opportunity note into
  `suggestions`, while NEVER creating, opening, modifying, settling markets, touching
  `market_links`, or viewing user PII.
- Every editorial mutation writes to immutable `content_revisions` and `admin_audit`.
"""
from __future__ import annotations

import base64
import datetime as dt
import json
import re
import time
from typing import Any, Literal

from fastapi import Depends, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import ai_pipeline, connectors, db, discovery_clustering, discovery_media, discovery_search
from .sources import REGISTRY as SOURCE_REGISTRY, normalize_config as normalize_source_config
from .sources import rss_atom, x_api, youtube_api

KIGALI_TZ = dt.timezone(dt.timedelta(hours=2))
NEWS_RSS_V1_MAX = 3


class DiscoverySourceCreateBody(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    feed_url: str = Field(default="", max_length=600)
    channel_ref: str | None = Field(default=None, max_length=600)
    x_handle: str | None = Field(default=None, max_length=200)
    feed_kind: Literal["news_rss", "official_rss", "youtube_api", "youtube_atom", "x_api"] = "news_rss"
    publisher_name: str = Field(default="", max_length=120)
    default_category: str = Field(default="Economy", min_length=2, max_length=60)
    language: Literal["en", "fr", "rw"] = "en"
    attribution_license: str = Field(default="", max_length=120)
    poll_interval_seconds: int | None = Field(default=None, ge=0, le=86400)
    max_results: int = Field(default=10, ge=1, le=100)
    request_limit: int | None = Field(default=None, ge=1, le=100000)
    api_key: str | None = Field(default=None, max_length=400)
    include_replies: bool = False
    include_retweets: bool = False
    enabled: bool = True
    reason: str = Field(default="Configure allowlisted Discovery source", min_length=3, max_length=400)


class DiscoverySourceUpdateBody(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    feed_url: str | None = Field(default=None, max_length=600)
    channel_ref: str | None = Field(default=None, max_length=600)
    x_handle: str | None = Field(default=None, max_length=200)
    publisher_name: str | None = Field(default=None, max_length=120)
    attribution_license: str | None = Field(default=None, max_length=120)
    request_limit: int | None = Field(default=None, ge=1, le=100000)
    api_key: str | None = Field(default=None, max_length=400)
    clear_secret: bool = False
    enabled: bool | None = None
    poll_interval_seconds: int | None = Field(default=None, ge=0, le=86400)
    max_results: int | None = Field(default=None, ge=1, le=100)
    default_category: str | None = Field(default=None, min_length=2, max_length=60)
    language: Literal["en", "fr", "rw"] | None = None
    include_replies: bool | None = None
    include_retweets: bool | None = None
    reason: str = Field(default="Update Discovery source configuration", min_length=3, max_length=400)


class DiscoverySourceLifecycleBody(BaseModel):
    reason: str = Field(default="Manage Discovery source lifecycle", min_length=3, max_length=400)
    enable: bool = False


class DiscoveryItemsWithdrawBody(BaseModel):
    item_ids: list[int] = Field(min_length=1, max_length=100)
    reason: str = Field(min_length=3, max_length=400)


class DiscoverySourceIngestBody(BaseModel):
    xml_payload: str | None = Field(default=None, max_length=2_000_000)
    is_test_data: bool = False
    robots_text: str | None = Field(default=None, max_length=64_000)


class DiscoveryFixtureIngestBody(BaseModel):
    feed_url: str = Field(min_length=10, max_length=600)
    feed_kind: Literal["news_rss", "official_rss", "youtube_atom"] = "news_rss"
    publisher_name: str = Field(min_length=2, max_length=120)
    default_category: str = Field(default="Economy", min_length=2, max_length=60)
    language: Literal["en", "fr", "rw"] = "en"
    attribution_license: str = Field(default="", max_length=120)
    xml_payload: str = Field(min_length=20, max_length=2_000_000)
    is_test_data: bool = True


class ClusterUpdateBody(BaseModel):
    category: str | None = Field(default=None, min_length=2, max_length=60)
    title_en: str | None = Field(default=None, max_length=240)
    title_fr: str | None = Field(default=None, max_length=240)
    title_rw: str | None = Field(default=None, max_length=240)
    summary_en: str | None = Field(default=None, max_length=2000)
    summary_fr: str | None = Field(default=None, max_length=2000)
    summary_rw: str | None = Field(default=None, max_length=2000)
    world_event_id: int | None = None
    revert_to_excerpt: bool = False
    reason: str = Field(default="Manual editorial summary edit", min_length=3, max_length=400)


class ClusterDecisionBody(BaseModel):
    action: Literal["approve_publish", "hold", "reject", "retract"]
    reason: str = Field(min_length=3, max_length=400)


class SoftLinkCreateBody(BaseModel):
    target_type: Literal["entity", "world_event", "market", "event"]
    target_id: int = Field(ge=1)
    link_kind: Literal["about", "official_release", "prediction_card"] = "about"
    approve_immediately: bool = False
    reason: str = Field(default="Editorial soft link curation", min_length=3, max_length=400)


class SoftLinkDecisionBody(BaseModel):
    decision: Literal["approve", "reject"]
    reason: str = Field(default="Editorial soft link review", min_length=3, max_length=400)


class WatchQueueAddBody(BaseModel):
    content_item_id: int = Field(ge=1)
    batch_date: str | None = Field(default=None, max_length=16)
    position: int | None = Field(default=None, ge=0, le=200)
    status: Literal["scheduled", "published", "archived"] = "published"
    reason: str = Field(default="Curated YouTube clip for Watch queue", min_length=3, max_length=400)


class EscalateOpportunityBody(BaseModel):
    title: str = Field(min_length=6, max_length=240)
    category: str = Field(default="Economy", min_length=2, max_length=60)
    notes: str = Field(default="", max_length=1500)


class ClusterSplitBody(BaseModel):
    content_item_id: int = Field(ge=1)
    title_en: str | None = Field(default=None, max_length=240)
    category: str | None = Field(default=None, max_length=60)
    reason: str = Field(default="Manual editorial split", min_length=3, max_length=400)


class ClusterMergeBody(BaseModel):
    target_cluster_id: int = Field(ge=1)
    reason: str = Field(default="Manual editorial merge", min_length=3, max_length=400)


class AiProviderConfigBody(BaseModel):
    provider: Literal["nvidia", "gemini", "openai", "anthropic", "openai_compatible"]
    model: str = Field(min_length=1, max_length=160)
    base_url: str | None = Field(default=None, max_length=400)
    api_key: str | None = Field(default=None, max_length=400)
    clear_api_key: bool = False
    enabled: bool = True
    monthly_cap_usd: float = Field(default=10.0, ge=0.0, le=500.0)


class AiProviderTestBody(BaseModel):
    provider: Literal["nvidia", "gemini", "openai", "anthropic", "openai_compatible"] | None = None
    model: str | None = Field(default=None, max_length=160)
    base_url: str | None = Field(default=None, max_length=400)
    api_key: str | None = Field(default=None, max_length=400)


class AiBenchmarkBody(BaseModel):
    limit: int = Field(default=50, ge=1, le=50)


class ItemClusterLockBody(BaseModel):
    locked: bool
    reason: str = Field(default="Toggle editorial cluster lock", min_length=3, max_length=400)


class ClusteringRunBody(BaseModel):
    reason: str = Field(default="Manual trigger of deterministic clustering pass", min_length=3, max_length=400)


class SourceLogoUploadBody(BaseModel):
    data_base64: str = Field(min_length=8, max_length=4_000_000)
    filename: str | None = Field(default=None, max_length=160)
    reason: str = Field(default="Upload publisher logo", min_length=3, max_length=400)


class MediaBackfillBody(BaseModel):
    limit_items: int = Field(default=20, ge=1, le=50)
    limit_sources: int = Field(default=10, ge=1, le=30)


def _slugify(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return cleaned or "entity"


def _mask_discovery_config(cfg: dict[str, Any] | None) -> dict[str, Any]:
    raw = dict(cfg or {})
    has_secret = bool(str(raw.get("api_key") or raw.get("bearer_token") or "").strip())
    raw.pop("api_key", None)
    raw.pop("bearer_token", None)
    raw["has_custom_secret"] = has_secret
    raw["secret_preview"] = "********" if has_secret else ""
    return raw


def _schedule_mode_for_source(row: Any, cfg: dict[str, Any]) -> str:
    if "archived" in row.keys() and int(row["archived"] or 0):
        return "archived"
    if not bool(row["enabled"]):
        return "paused"
    poll_secs = cfg.get("poll_interval_seconds")
    if poll_secs is not None and int(poll_secs) == 0:
        return "manual"
    return "scheduled"


def _canonical_address_keys(source_key: str, cfg: dict[str, Any]) -> tuple[str, set[str]]:
    feed_kind = str(cfg.get("feed_kind") or "")
    keys: set[str] = set()
    primary = ""
    if source_key.startswith("x_api") or feed_kind == "x_api":
        uid = str(cfg.get("resolved_user_id") or "").strip()
        uname = str(cfg.get("resolved_username") or "").strip().lstrip("@").lower()
        if uid:
            keys.add(f"x:id:{uid}")
            primary = primary or f"x:id:{uid}"
        if uname:
            keys.add(f"x:user:{uname}")
            primary = primary or f"x:user:{uname}"
        ref = str(cfg.get("handle") or cfg.get("feed_url") or uname or uid).strip()
        if ref:
            try:
                parsed = x_api.parse_account_reference(ref)
                if parsed.get("user_id"):
                    keys.add(f"x:id:{parsed['user_id']}")
                    primary = primary or f"x:id:{parsed['user_id']}"
                if parsed.get("username"):
                    keys.add(f"x:user:{parsed['username'].lower()}")
                    primary = primary or f"x:user:{parsed['username'].lower()}"
                canon = parsed.get("canonical_input", "").lower().rstrip("/")
                if canon:
                    keys.add(f"x:url:{canon}")
                    primary = primary or f"x:url:{canon}"
            except Exception:
                keys.add(f"x:raw:{ref.lower()}")
                primary = primary or f"x:raw:{ref.lower()}"
        return primary or "x:unknown", keys

    if source_key.startswith("youtube_data_api") or feed_kind in ("youtube_api", "youtube_atom"):
        cid = str(cfg.get("resolved_channel_id") or "").strip()
        if cid:
            keys.add(f"yt:id:{cid}")
            primary = primary or f"yt:id:{cid}"
        ref = str(cfg.get("channel_input") or cfg.get("feed_url") or cid).strip()
        if ref:
            try:
                parsed = youtube_api.parse_channel_reference(ref)
                if parsed.get("channel_id"):
                    keys.add(f"yt:id:{parsed['channel_id']}")
                    primary = primary or f"yt:id:{parsed['channel_id']}"
                elif parsed.get("kind") == "handle":
                    keys.add(f"yt:handle:{str(parsed['value']).lower()}")
                elif parsed.get("kind") == "username":
                    keys.add(f"yt:user:{str(parsed['value']).lower()}")
                canon = str(parsed.get("canonical_input") or "").lower().rstrip("/")
                if canon:
                    keys.add(f"yt:url:{canon}")
                    primary = primary or f"yt:url:{canon}"
            except Exception:
                keys.add(f"yt:raw:{ref.lower()}")
                primary = primary or f"yt:raw:{ref.lower()}"
        return primary or "yt:unknown", keys

    raw_url = str(cfg.get("feed_url") or "").strip()
    if raw_url:
        try:
            canon = rss_atom.canonicalize_feed_address(raw_url)
            keys.add(f"rss:{canon}")
            return f"rss:{canon}", keys
        except Exception:
            keys.add(f"rss:{raw_url.lower().rstrip('/')}")
            return f"rss:{raw_url.lower().rstrip('/')}", keys
    return "rss:unknown", keys


def _find_duplicate_groups(con, secret_key: str) -> tuple[dict[int, list[int]], list[dict[str, Any]]]:
    rows = con.execute(
        "SELECT id, source_key, name, enabled, config_encrypted "
        "FROM data_sources WHERE (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%') "
        "AND COALESCE(archived, 0)=0 ORDER BY id ASC"
    ).fetchall()
    by_id: dict[int, dict[str, Any]] = {}
    key_to_ids: dict[str, list[int]] = {}
    for row in rows:
        sid = int(row["id"])
        try:
            cfg = connectors.decrypt_config(row["config_encrypted"], secret_key)
        except Exception:
            cfg = {}
        primary, match_keys = _canonical_address_keys(str(row["source_key"] or ""), cfg)
        by_id[sid] = {
            "id": sid,
            "name": row["name"],
            "source_key": row["source_key"],
            "enabled": bool(row["enabled"]),
            "canonical_address": primary,
            "keys": match_keys,
        }
        for mk in match_keys:
            key_to_ids.setdefault(mk, []).append(sid)

    adj: dict[int, set[int]] = {sid: set() for sid in by_id}
    for sids in key_to_ids.values():
        if len(sids) > 1:
            for a in sids:
                for b in sids:
                    if a != b:
                        adj[a].add(b)

    visited: set[int] = set()
    groups: list[dict[str, Any]] = []
    for sid in sorted(by_id):
        if sid in visited or not adj[sid]:
            continue
        stack = [sid]
        comp: list[int] = []
        while stack:
            cur = stack.pop()
            if cur in visited:
                continue
            visited.add(cur)
            comp.append(cur)
            stack.extend(sorted(adj[cur] - visited))
        comp.sort()
        groups.append({
            "canonical_address": by_id[comp[0]]["canonical_address"],
            "source_ids": comp,
            "sources": [
                {
                    "id": s,
                    "name": by_id[s]["name"],
                    "source_key": by_id[s]["source_key"],
                    "enabled": by_id[s]["enabled"],
                }
                for s in comp
            ],
        })
    dup_map = {sid: sorted(neighbors) for sid, neighbors in adj.items() if neighbors}
    return dup_map, groups


def _compute_source_item_impact(con, source_id: int) -> dict[str, Any]:
    item_rows = con.execute(
        "SELECT id, cluster_id FROM content_items WHERE data_source_id=?",
        (source_id,),
    ).fetchall()
    total_items = len(item_rows)
    preserved_ids: list[int] = []
    disposable_ids: list[int] = []
    market_linked_count = 0
    user_activity_count = 0

    for row in item_rows:
        iid = int(row["id"])
        cid = int(row["cluster_id"]) if row["cluster_id"] is not None else None
        has_market_link = bool(
            con.execute(
                "SELECT 1 FROM content_links WHERE ((source_type='item' AND source_id=?) OR "
                "(source_type='cluster' AND source_id=?)) AND target_type IN ('market','event') LIMIT 1",
                (iid, cid or -1),
            ).fetchone()
        )
        if not has_market_link and cid is not None:
            has_market_link = bool(
                con.execute(
                    "SELECT 1 FROM story_clusters sc JOIN market_links ml "
                    "ON ml.entity_type='world_event' AND ml.entity_id=sc.world_event_id "
                    "WHERE sc.id=? AND sc.world_event_id IS NOT NULL LIMIT 1",
                    (cid,),
                ).fetchone()
            )
        has_user_activity = bool(
            con.execute(
                "SELECT 1 FROM user_watch_progress p JOIN watch_queue_items w ON w.id=p.watch_queue_item_id "
                "WHERE w.content_item_id=? LIMIT 1",
                (iid,),
            ).fetchone()
            or con.execute(
                "SELECT 1 FROM social_posts WHERE (target_type IN ('item','content_item') AND target_id=?) "
                "OR (target_type IN ('cluster','story_cluster') AND target_id=?) LIMIT 1",
                (str(iid), str(cid or -1)),
            ).fetchone()
            or con.execute(
                "SELECT 1 FROM social_reports sr JOIN social_posts sp ON sp.id=sr.post_id "
                "WHERE (sp.target_type IN ('item','content_item') AND sp.target_id=?) "
                "OR (sp.target_type IN ('cluster','story_cluster') AND sp.target_id=?) LIMIT 1",
                (str(iid), str(cid or -1)),
            ).fetchone()
            or (
                cid is not None
                and (
                    con.execute("SELECT 1 FROM social_story_likes WHERE cluster_id=? LIMIT 1", (cid,)).fetchone()
                    or con.execute("SELECT 1 FROM social_story_saves WHERE cluster_id=? LIMIT 1", (cid,)).fetchone()
                )
            )
        )
        if has_market_link:
            market_linked_count += 1
        if has_user_activity:
            user_activity_count += 1
        if has_market_link or has_user_activity:
            preserved_ids.append(iid)
        else:
            disposable_ids.append(iid)

    sync_jobs_count = int(
        con.execute("SELECT COUNT(*) FROM sync_jobs WHERE source_id=?", (source_id,)).fetchone()[0]
    )
    sync_runs_count = int(
        con.execute("SELECT COUNT(*) FROM sync_runs WHERE source_id=?", (source_id,)).fetchone()[0]
    )
    return {
        "source_id": source_id,
        "sync_jobs_count": sync_jobs_count,
        "sync_runs_count": sync_runs_count,
        "total_items_count": total_items,
        "preserved_items_count": len(preserved_ids),
        "disposable_items_count": len(disposable_ids),
        "market_linked_items_count": market_linked_count,
        "user_activity_items_count": user_activity_count,
        "preserved_item_ids": preserved_ids,
        "disposable_item_ids": disposable_ids,
    }


def _upsert_entity(
    con,
    *,
    entity_type: str,
    slug: str,
    name_en: str,
    name_fr: str = "",
    name_rw: str = "",
    category: str = "",
    logo_url: str | None = None,
    external_ref: str | None = None,
    metadata: dict[str, Any] | None = None,
    aliases: list[tuple[str, str]] | None = None,
    now: float | None = None,
) -> int:
    ts = time.time() if now is None else float(now)
    existing = con.execute("SELECT id FROM entities WHERE slug=?", (slug,)).fetchone()
    if existing:
        entity_id = int(existing["id"])
    else:
        entity_id = int(
            con.execute(
                "INSERT INTO entities "
                "(entity_type, slug, name_en, name_fr, name_rw, category, logo_url, external_ref, metadata_json, status, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)",
                (
                    entity_type,
                    slug,
                    name_en,
                    name_fr or name_en,
                    name_rw or name_en,
                    category,
                    logo_url,
                    external_ref,
                    json.dumps(metadata or {}, sort_keys=True, separators=(",", ":")),
                    ts,
                    ts,
                ),
            ).lastrowid
        )

    all_aliases: list[tuple[str, str]] = [(name_en, "en")]
    if name_fr and name_fr != name_en:
        all_aliases.append((name_fr, "fr"))
    if name_rw and name_rw != name_en:
        all_aliases.append((name_rw, "rw"))
    if aliases:
        all_aliases.extend(aliases)

    for alias_text, locale in all_aliases:
        cleaned = (alias_text or "").strip()
        if not cleaned:
            continue
        con.execute(
            "INSERT OR IGNORE INTO entity_aliases (entity_id, alias, locale) VALUES (?, ?, ?)",
            (entity_id, cleaned, locale or "any"),
        )
    return entity_id


def seed_initial_entities(con, *, now: float | None = None) -> int:
    """Idempotently seed entities & entity_aliases from Sports teams, leagues, Rwanda institutions, and RSE tickers."""
    ts = time.time() if now is None else float(now)
    count = 0

    static_entities: list[dict[str, Any]] = [
        {
            "entity_type": "league",
            "slug": "league-nba",
            "name_en": "NBA",
            "name_fr": "NBA",
            "name_rw": "NBA",
            "category": "Sports",
            "aliases": [("National Basketball Association", "en")],
        },
        {
            "entity_type": "league",
            "slug": "league-rpl",
            "name_en": "Rwanda Premier League",
            "name_fr": "Rwanda Premier League",
            "name_rw": "Shampiyona y'u Rwanda",
            "category": "Sports",
            "aliases": [("RPL", "any"), ("Primus National League", "en")],
        },
        {
            "entity_type": "institution",
            "slug": "inst-nisr",
            "name_en": "NISR",
            "name_fr": "NISR",
            "name_rw": "NISR",
            "category": "Economy",
            "aliases": [
                ("National Institute of Statistics of Rwanda", "en"),
                ("Institut National de la Statistique du Rwanda", "fr"),
                ("statistics.gov.rw", "any"),
            ],
        },
        {
            "entity_type": "institution",
            "slug": "inst-bnr",
            "name_en": "BNR",
            "name_fr": "BNR",
            "name_rw": "BNR",
            "category": "Finance",
            "aliases": [
                ("National Bank of Rwanda", "en"),
                ("Banque Nationale du Rwanda", "fr"),
                ("Banki Nkuru y'u Rwanda", "rw"),
                ("Central Bank of Rwanda", "en"),
                ("bnr.rw", "any"),
            ],
        },
        {
            "entity_type": "institution",
            "slug": "inst-ferwafa",
            "name_en": "FERWAFA",
            "name_fr": "FERWAFA",
            "name_rw": "FERWAFA",
            "category": "Sports",
            "aliases": [("Rwanda Football Federation", "en"), ("ferwafa.rw", "any")],
        },
        {
            "entity_type": "institution",
            "slug": "inst-rdb",
            "name_en": "Rwanda Development Board",
            "name_fr": "Rwanda Development Board",
            "name_rw": "RDB",
            "category": "Companies",
            "aliases": [("RDB", "any"), ("rdb.rw", "any")],
        },
        {
            "entity_type": "institution",
            "slug": "inst-meteo-rwanda",
            "name_en": "Meteo Rwanda",
            "name_fr": "Meteo Rwanda",
            "name_rw": "Meteo Rwanda",
            "category": "Weather & farming",
            "aliases": [("Rwanda Meteorology Agency", "en"), ("meteorwanda.gov.rw", "any")],
        },
        {
            "entity_type": "institution",
            "slug": "inst-rse",
            "name_en": "Rwanda Stock Exchange",
            "name_fr": "Bourse du Rwanda",
            "name_rw": "Isoko ry'Imari ry'u Rwanda",
            "category": "Companies",
            "aliases": [("RSE", "any"), ("rse.rw", "any")],
        },
        {
            "entity_type": "company",
            "slug": "company-bk-group",
            "name_en": "BK Group",
            "name_fr": "BK Group",
            "name_rw": "BK Group",
            "category": "Companies",
            "aliases": [("BOK", "any"), ("Bank of Kigali", "en")],
        },
        {
            "entity_type": "company",
            "slug": "company-mtn-rwanda",
            "name_en": "MTN Rwanda",
            "name_fr": "MTN Rwanda",
            "name_rw": "MTN Rwanda",
            "category": "Tech & business",
            "aliases": [("MTNR", "any"), ("MTN Rwandacell", "en")],
        },
        {
            "entity_type": "company",
            "slug": "company-bralirwa",
            "name_en": "Bralirwa",
            "name_fr": "Bralirwa",
            "name_rw": "Bralirwa",
            "category": "Companies",
            "aliases": [("BLR", "any")],
        },
        {
            "entity_type": "company",
            "slug": "company-im-bank-rwanda",
            "name_en": "I&M Bank Rwanda",
            "name_fr": "I&M Bank Rwanda",
            "name_rw": "I&M Bank Rwanda",
            "category": "Companies",
            "aliases": [("IMR", "any")],
        },
        {
            "entity_type": "company",
            "slug": "company-cimerwa",
            "name_en": "CIMERWA",
            "name_fr": "CIMERWA",
            "name_rw": "CIMERWA",
            "category": "Companies",
            "aliases": [("CMR", "any")],
        },
        {
            "entity_type": "metric",
            "slug": "metric-rwanda-urban-cpi",
            "name_en": "Urban CPI Inflation",
            "name_fr": "Indice des prix a la consommation urbain",
            "name_rw": "Ibiciro ku masoko yo mu mijyi (CPI)",
            "category": "Economy",
            "aliases": [("Urban CPI", "en"), ("CPI YoY", "en"), ("inflation", "en")],
        },
        {
            "entity_type": "metric",
            "slug": "metric-bnr-cbr",
            "name_en": "BNR Central Bank Rate",
            "name_fr": "Taux directeur de la BNR",
            "name_rw": "Inyungu fatizo ya BNR",
            "category": "Finance",
            "aliases": [("Central Bank Rate", "en"), ("CBR", "any"), ("MPC", "any")],
        },
        {
            "entity_type": "metric",
            "slug": "metric-bnr-usd-rwf",
            "name_en": "USD/RWF Official Exchange Rate",
            "name_fr": "Taux de change officiel USD/RWF",
            "name_rw": "Ivunjisha rya USD/RWF",
            "category": "Finance",
            "aliases": [("USD/RWF", "any"), ("exchange rate", "en")],
        },
    ]

    for spec in static_entities:
        _upsert_entity(con, now=ts, **spec)
        count += 1

    # Seed from existing teams table (NBA + Rwanda Premier League).
    try:
        teams = con.execute("SELECT id, sport, code, name, short_name, logo_url FROM teams ORDER BY id").fetchall()
    except Exception:
        teams = []
    for team in teams:
        sport = (team["sport"] or "sports").lower()
        code = (team["code"] or "").strip()
        name = (team["name"] or code or f"Team {team['id']}").strip()
        short_name = (team["short_name"] or "").strip()
        slug = f"team-{_slugify(sport)}-{_slugify(code or name)}"
        aliases: list[tuple[str, str]] = []
        if code and len(code) >= 3:
            aliases.append((code, "any"))
        if short_name and short_name != name:
            aliases.append((short_name, "en"))
        _upsert_entity(
            con,
            entity_type="team",
            slug=slug,
            name_en=name,
            name_fr=name,
            name_rw=name,
            category="Sports",
            logo_url=team["logo_url"],
            external_ref=f"team:{team['id']}",
            metadata={"sport": sport, "code": code, "team_id": team["id"]},
            aliases=aliases,
            now=ts,
        )
        count += 1

    return count


def _require_step_up_local(user, settings) -> None:
    raw_ts = None
    try:
        raw_ts = user["admin_2fa_verified_at"]
    except (KeyError, IndexError):
        raw_ts = None
    verified_at = float(raw_ts) if raw_ts is not None else None
    ttl = int(settings.admin_step_up_ttl_seconds)
    expires_at = (verified_at + ttl) if verified_at is not None else None
    valid = bool(verified_at is not None and expires_at is not None and expires_at > time.time())
    if not valid:
        raise HTTPException(
            403,
            {
                "detail": "Fresh TOTP step-up verification required for this action",
                "code": "step_up_required",
                "step_up_ttl_seconds": ttl,
            },
        )


def _today_cat_date() -> str:
    return dt.datetime.now(KIGALI_TZ).strftime("%Y-%m-%d")


def _record_revision(
    con,
    *,
    target_type: str,
    target_id: int,
    action: str,
    actor_id: int | None,
    before: Any = None,
    after: Any = None,
    reason: str = "",
    actor_type: str = "human",
    now: float | None = None,
) -> int:
    ts = time.time() if now is None else float(now)
    return int(
        con.execute(
            "INSERT INTO content_revisions "
            "(target_type, target_id, action, actor_type, actor_id, before_json, after_json, reason, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                target_type,
                int(target_id),
                action,
                actor_type,
                actor_id,
                json.dumps(before, sort_keys=True, separators=(",", ":")) if before is not None else None,
                json.dumps(after, sort_keys=True, separators=(",", ":")) if after is not None else None,
                reason[:400],
                ts,
            ),
        ).lastrowid
    )


def register_discovery_ops_routes(
    app,
    *,
    conn,
    settings,
    admin_roles,
    write_audit,
) -> None:
    """Mount Stage 2 Discovery Desk & Ingestion APIs onto FastAPI `app`."""

    @app.get("/api/admin/v2/discovery/overview")
    def discovery_overview(
        user=Depends(admin_roles("cap:discovery_read")),
        con=Depends(conn),
    ):
        counts_row = con.execute(
            "SELECT "
            "SUM(CASE WHEN status IN ('draft','in_review') AND merged_into_cluster_id IS NULL THEN 1 ELSE 0 END) AS needs_review, "
            "SUM(CASE WHEN status='conflict' AND merged_into_cluster_id IS NULL THEN 1 ELSE 0 END) AS conflicts, "
            "SUM(CASE WHEN status='published' AND merged_into_cluster_id IS NULL THEN 1 ELSE 0 END) AS approved, "
            "SUM(CASE WHEN status='retracted' AND merged_into_cluster_id IS NULL THEN 1 ELSE 0 END) AS retracted, "
            "SUM(CASE WHEN status='rejected' AND merged_into_cluster_id IS NULL THEN 1 ELSE 0 END) AS rejected "
            "FROM story_clusters"
        ).fetchone()
        watch_candidates = con.execute(
            "SELECT COUNT(*) FROM content_items WHERE item_type='youtube_video' AND deleted_upstream=0 AND status != 'retracted'"
        ).fetchone()[0]
        watch_queued = con.execute(
            "SELECT COUNT(*) FROM watch_queue_items WHERE status IN ('scheduled','published')"
        ).fetchone()[0]
        entity_total = con.execute("SELECT COUNT(*) FROM entities WHERE status='active'").fetchone()[0]
        rss_sources = con.execute(
            "SELECT id, source_key, name, enabled, COALESCE(archived, 0) AS archived, archived_at, "
            "config_encrypted, health, last_success, last_error, "
            "requests_used_today, request_limit, updated "
            "FROM data_sources WHERE (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%') "
            "ORDER BY COALESCE(archived, 0) ASC, id DESC"
        ).fetchall()
        dup_map, duplicate_groups = _find_duplicate_groups(con, settings.connector_secret_key)
        sources_out = []
        news_rss_count = 0
        for srow in rss_sources:
            try:
                cfg = connectors.decrypt_config(srow["config_encrypted"], settings.connector_secret_key)
            except Exception:
                cfg = {}
            if cfg.get("feed_kind") == "news_rss" and not int(srow["archived"] or 0):
                news_rss_count += 1
            next_row = con.execute(
                "SELECT next_run, schedule_seconds, backoff_until FROM sync_jobs WHERE source_id=? ORDER BY next_run ASC LIMIT 1",
                (srow["id"],),
            ).fetchone()
            sources_out.append({
                "id": srow["id"],
                "source_key": srow["source_key"],
                "name": srow["name"],
                "enabled": bool(srow["enabled"]),
                "archived": bool(srow["archived"]),
                "archived_at": srow["archived_at"],
                "schedule_mode": _schedule_mode_for_source(srow, cfg),
                "health": srow["health"],
                "last_success": srow["last_success"],
                "last_error": srow["last_error"],
                "requests_used_today": int(srow["requests_used_today"] or 0),
                "request_limit": int(srow["request_limit"] or 0),
                "next_run": next_row["next_run"] if next_row else None,
                "backoff_until": next_row["backoff_until"] if next_row else None,
                "duplicate_of_ids": dup_map.get(int(srow["id"]), []),
                "config": _mask_discovery_config(cfg),
            })

        month_start_ts = dt.datetime.now(dt.timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0).timestamp()
        usage_row = con.execute(
            "SELECT COALESCE(SUM(input_tokens_or_units), 0) AS in_units, "
            "COALESCE(SUM(output_tokens), 0) AS out_tokens, "
            "COALESCE(SUM(estimated_usd), 0.0) AS spend_usd "
            "FROM ai_usage_ledger WHERE service != 'x_api' AND created_at >= ?",
            (month_start_ts,),
        ).fetchone()
        x_usage = x_api.get_monthly_usage_summary(
            con,
            budget_usd=float(getattr(settings, "x_monthly_budget_usd", x_api.get_monthly_budget_usd())),
        )
        x_counts = con.execute(
            "SELECT "
            "SUM(CASE WHEN deleted_upstream=0 THEN 1 ELSE 0 END) AS active_posts, "
            "SUM(CASE WHEN deleted_upstream=1 THEN 1 ELSE 0 END) AS deleted_posts "
            "FROM content_items WHERE item_type='x_post'"
        ).fetchone()
        x_has_token = x_api.has_bearer_token()
        if x_usage["budget_exhausted"]:
            x_label = f"Paused — monthly cap reached (${x_usage['monthly_spend_usd']:.2f} / ${x_usage['monthly_cap_usd']:.2f})"
        elif x_has_token:
            x_label = "Live — official API v2 (AI excluded)"
        else:
            x_label = "Ready — backend X_BEARER_TOKEN unset"

        ai_posture = ai_pipeline.get_public_ai_posture(con, settings.connector_secret_key)

        return {
            "counts": {
                "needs_review": int(counts_row["needs_review"] or 0),
                "conflicts": int(counts_row["conflicts"] or 0),
                "watch_candidates": int(watch_candidates or 0),
                "watch_queued": int(watch_queued or 0),
                "approved": int(counts_row["approved"] or 0),
                "retracted": int(counts_row["retracted"] or 0),
                "rejected": int(counts_row["rejected"] or 0),
                "entities": int(entity_total or 0),
            },
            "ai_posture": ai_posture,
            "x_posture": {
                "x_enabled": bool(x_has_token and not x_usage["budget_exhausted"]),
                "bearer_token_configured": x_has_token,
                "status_label": x_label,
                "monthly_spend_usd": x_usage["monthly_spend_usd"],
                "monthly_cap_usd": x_usage["monthly_cap_usd"],
                "remaining_usd": x_usage["remaining_usd"],
                "budget_exhausted": x_usage["budget_exhausted"],
                "posts_read_month": x_usage["posts_read_month"],
                "profiles_read_month": x_usage["profiles_read_month"],
                "active_x_posts": int(x_counts["active_posts"] or 0),
                "deleted_x_posts": int(x_counts["deleted_posts"] or 0),
                "ai_training_policy": "strictly_excluded",
                "default_poll_interval_seconds": int(
                    getattr(settings, "x_poll_interval_seconds", x_api.DEFAULT_POLL_INTERVAL_SECONDS)
                ),
            },
            "youtube_posture": {
                "api_key_configured": youtube_api.has_api_key(),
                "default_poll_interval_seconds": int(
                    getattr(settings, "youtube_poll_interval_seconds", youtube_api.DEFAULT_POLL_INTERVAL_SECONDS)
                ),
            },
            "source_caps": {
                "news_rss_configured": news_rss_count,
                "news_rss_limit": NEWS_RSS_V1_MAX,
            },
            "sources": sources_out,
        }

    @app.get("/api/admin/v2/discovery/queue")
    def discovery_queue(
        bucket: str = "needs_review",
        item_type: str = "",
        category: str = "",
        q: str = "",
        limit: int = Query(default=40, ge=1, le=100),
        user=Depends(admin_roles("cap:discovery_read")),
        con=Depends(conn),
    ):
        clauses = ["c.merged_into_cluster_id IS NULL"]
        args: list[Any] = []

        if bucket == "needs_review":
            clauses.append("c.status IN ('draft','in_review')")
        elif bucket == "conflicts":
            clauses.append("c.status='conflict'")
        elif bucket == "approved":
            clauses.append("c.status='published'")
        elif bucket == "retracted":
            clauses.append("c.status='retracted'")
        elif bucket == "rejected":
            clauses.append("c.status='rejected'")
        elif bucket == "watch_candidates":
            clauses.append("EXISTS (SELECT 1 FROM content_items ci WHERE ci.cluster_id=c.id AND ci.item_type='youtube_video' AND ci.deleted_upstream=0)")
        elif bucket != "all":
            raise HTTPException(400, "Invalid bucket filter")

        if item_type:
            if item_type not in ("article", "official_data", "youtube_video", "x_post"):
                raise HTTPException(400, "Invalid item_type filter")
            clauses.append("EXISTS (SELECT 1 FROM content_items ci WHERE ci.cluster_id=c.id AND ci.item_type=?)")
            args.append(item_type)

        if category:
            clauses.append("c.category=?")
            args.append(category)

        if q.strip():
            like = f"%{q.strip()}%"
            clauses.append(
                "(c.title_en LIKE ? OR c.summary_en LIKE ? OR "
                "EXISTS (SELECT 1 FROM content_items ci WHERE ci.cluster_id=c.id AND (ci.title LIKE ? OR ci.publisher_name LIKE ?)))"
            )
            args.extend([like, like, like, like])

        where_sql = " AND ".join(clauses)
        rows = con.execute(
            f"SELECT c.* FROM story_clusters c WHERE {where_sql} "
            "ORDER BY c.last_updated_at DESC, c.id DESC LIMIT ?",
            (*args, limit),
        ).fetchall()

        items_out = []
        for c in rows:
            cid = int(c["id"])
            lead = con.execute(
                "SELECT id, item_type, canonical_url, publisher_name, attribution_text, language, excerpt, "
                "thumbnail_url, channel_id, published_at, is_test_data, raw_payload_id, "
                "COALESCE(withdrawn, 0) AS withdrawn, withdrawn_at "
                "FROM content_items WHERE cluster_id=? ORDER BY COALESCE(withdrawn, 0) ASC, published_at DESC, id ASC LIMIT 1",
                (cid,),
            ).fetchone()
            item_count = con.execute("SELECT COUNT(*) FROM content_items WHERE cluster_id=?", (cid,)).fetchone()[0]
            withdrawn_count = con.execute(
                "SELECT COUNT(*) FROM content_items WHERE cluster_id=? AND COALESCE(withdrawn, 0)=1",
                (cid,),
            ).fetchone()[0]
            link_rows = con.execute(
                "SELECT cl.id, cl.target_type, cl.target_id, cl.link_kind, cl.status "
                "FROM content_links cl WHERE cl.source_type='cluster' AND cl.source_id=? ORDER BY cl.id",
                (cid,),
            ).fetchall()
            watch_row = None
            if lead:
                watch_row = con.execute(
                    "SELECT id, batch_date, status FROM watch_queue_items WHERE content_item_id=? AND status != 'archived' LIMIT 1",
                    (lead["id"],),
                ).fetchone()

            items_out.append({
                "id": cid,
                "category": c["category"],
                "category_lock": bool(c["category_lock"]) if "category_lock" in c.keys() else False,
                "title_en": c["title_en"],
                "title_fr": c["title_fr"],
                "title_rw": c["title_rw"],
                "summary_en": c["summary_en"],
                "summary_fr": c["summary_fr"],
                "summary_rw": c["summary_rw"],
                "summary_origin": c["summary_origin"],
                "status": c["status"],
                "source_count": int(c["source_count"] or 1),
                "first_seen_at": c["first_seen_at"],
                "last_updated_at": c["last_updated_at"],
                "published_at": c["published_at"],
                "item_count": int(item_count or 0),
                "withdrawn_count": int(withdrawn_count or 0),
                "lead_item": dict(lead) if lead else None,
                "links": [dict(lr) for lr in link_rows],
                "watch_queue_item": dict(watch_row) if watch_row else None,
            })

        return {"items": items_out, "bucket": bucket}

    @app.get("/api/admin/v2/discovery/clusters/{cluster_id}")
    def discovery_cluster_detail(
        cluster_id: int,
        user=Depends(admin_roles("cap:discovery_read")),
        con=Depends(conn),
    ):
        cluster = con.execute("SELECT * FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
        if not cluster:
            raise HTTPException(404, "Story cluster not found")

        content_rows = con.execute(
            "SELECT ci.*, rp.sha256 AS payload_sha256, rp.fetched AS payload_fetched_at, "
            "rp.http_status AS payload_http_status, rp.url AS payload_url "
            "FROM content_items ci LEFT JOIN raw_payloads rp ON rp.id = ci.raw_payload_id "
            "WHERE ci.cluster_id=? ORDER BY ci.published_at DESC, ci.id ASC",
            (cluster_id,),
        ).fetchall()

        items_out = []
        for row in content_rows:
            d = dict(row)
            w_row = con.execute(
                "SELECT id, batch_date, position, status FROM watch_queue_items WHERE content_item_id=? ORDER BY id DESC LIMIT 1",
                (row["id"],),
            ).fetchone()
            d["watch_queue_item"] = dict(w_row) if w_row else None
            items_out.append(d)

        link_rows = con.execute(
            "SELECT cl.* FROM content_links cl "
            "WHERE cl.source_type='cluster' AND cl.source_id=? ORDER BY cl.id ASC",
            (cluster_id,),
        ).fetchall()
        links_out = []
        for lr in link_rows:
            ld = dict(lr)
            target_label = f"{lr['target_type']} #{lr['target_id']}"
            target_status = None
            if lr["target_type"] == "entity":
                ent = con.execute("SELECT name_en, entity_type FROM entities WHERE id=?", (lr["target_id"],)).fetchone()
                if ent:
                    target_label = f"{ent['name_en']} ({ent['entity_type']})"
            elif lr["target_type"] == "market":
                mkt = con.execute("SELECT title, status, category FROM markets WHERE id=?", (lr["target_id"],)).fetchone()
                if mkt:
                    target_label = mkt["title"]
                    target_status = mkt["status"]
            elif lr["target_type"] == "event":
                ev = con.execute("SELECT title, category FROM events WHERE id=?", (lr["target_id"],)).fetchone()
                if ev:
                    target_label = ev["title"]
            elif lr["target_type"] == "world_event":
                we = con.execute("SELECT title_en, status FROM world_events WHERE id=?", (lr["target_id"],)).fetchone()
                if we:
                    target_label = we["title_en"]
                    target_status = we["status"]
            ld["target_label"] = target_label
            ld["target_status"] = target_status
            links_out.append(ld)

        revs = con.execute(
            "SELECT cr.*, u.name AS actor_name "
            "FROM content_revisions cr LEFT JOIN users u ON u.id = cr.actor_id "
            "WHERE cr.target_type='cluster' AND cr.target_id=? "
            "ORDER BY cr.created_at DESC, cr.id DESC LIMIT 40",
            (cluster_id,),
        ).fetchall()

        return {
            "cluster": dict(cluster),
            "items": items_out,
            "links": links_out,
            "revisions": [dict(r) for r in revs],
        }

    @app.patch("/api/admin/v2/discovery/clusters/{cluster_id}")
    def discovery_cluster_update(
        cluster_id: int,
        body: ClusterUpdateBody,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        existing = con.execute("SELECT * FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Story cluster not found")

        now = time.time()
        updates: dict[str, Any] = {"summary_origin": "editorial", "last_updated_at": now}
        if body.revert_to_excerpt:
            lead = con.execute(
                "SELECT title, excerpt, language FROM content_items WHERE cluster_id=? ORDER BY id ASC LIMIT 1",
                (cluster_id,),
            ).fetchone()
            if not lead:
                raise HTTPException(400, "No ingested content item available to revert excerpt")
            excerpt = (lead["excerpt"] or "")[:rss_atom.EXCERPT_MAX_CHARS]
            lang = lead["language"] or "en"
            updates["summary_en"] = excerpt if lang == "en" or not existing["summary_en"] else existing["summary_en"]
            if lang == "fr":
                updates["summary_fr"] = excerpt
            elif lang == "rw":
                updates["summary_rw"] = excerpt
        else:
            for field in ("category", "title_en", "title_fr", "title_rw", "summary_en", "summary_fr", "summary_rw", "world_event_id"):
                val = getattr(body, field)
                if val is not None:
                    updates[field] = val.strip() if isinstance(val, str) else val
            if "category" in updates:
                updates["category_lock"] = 1

        before = {k: existing[k] for k in updates.keys() if k in existing.keys()}
        set_sql = ", ".join(f"{k}=?" for k in updates.keys())
        with db.tx(con):
            con.execute(
                f"UPDATE story_clusters SET {set_sql} WHERE id=?",
                (*updates.values(), cluster_id),
            )
            _record_revision(
                con,
                target_type="cluster",
                target_id=cluster_id,
                action="edit",
                actor_id=user["id"],
                before=before,
                after=updates,
                reason=body.reason,
                now=now,
            )
            write_audit(
                con,
                user["id"],
                "discovery-cluster-edited",
                "story_cluster",
                cluster_id,
                {"updated_fields": sorted(updates.keys()), "revert_to_excerpt": body.revert_to_excerpt},
                reason=body.reason,
            )

        updated = con.execute("SELECT * FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
        discovery_search.invalidate_discovery_cache("cluster_edited", cluster_id=cluster_id)
        return {"cluster": dict(updated)}

    @app.post("/api/admin/v2/discovery/clusters/{cluster_id}/decision")
    def discovery_cluster_decision(
        cluster_id: int,
        body: ClusterDecisionBody,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        existing = con.execute("SELECT * FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Story cluster not found")

        status_map = {
            "approve_publish": "published",
            "hold": "in_review",
            "reject": "rejected",
            "retract": "retracted",
        }
        next_status = status_map[body.action]
        now = time.time()
        published_at = now if next_status == "published" else existing["published_at"]

        with db.tx(con):
            con.execute(
                "UPDATE story_clusters SET status=?, published_at=?, reviewed_by=?, reviewed_at=?, last_updated_at=? WHERE id=?",
                (next_status, published_at, user["id"], now, now, cluster_id),
            )
            con.execute(
                "UPDATE content_items SET status=? WHERE cluster_id=?",
                (next_status, cluster_id),
            )
            rev_action = {
                "approve_publish": "approve",
                "hold": "edit",
                "reject": "reject",
                "retract": "retract",
            }[body.action]
            _record_revision(
                con,
                target_type="cluster",
                target_id=cluster_id,
                action=rev_action,
                actor_id=user["id"],
                before={"status": existing["status"]},
                after={"status": next_status},
                reason=body.reason,
                now=now,
            )
            write_audit(
                con,
                user["id"],
                f"discovery-cluster-{body.action}",
                "story_cluster",
                cluster_id,
                {"from_status": existing["status"], "to_status": next_status},
                reason=body.reason,
            )

        updated = con.execute("SELECT * FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
        discovery_search.invalidate_discovery_cache(f"cluster_{body.action}", cluster_id=cluster_id)
        return {"cluster": dict(updated)}

    @app.post("/api/admin/v2/discovery/clusters/{cluster_id}/links")
    def discovery_create_soft_link(
        cluster_id: int,
        body: SoftLinkCreateBody,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        cluster = con.execute("SELECT id FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
        if not cluster:
            raise HTTPException(404, "Story cluster not found")

        table_map = {
            "entity": "entities",
            "world_event": "world_events",
            "market": "markets",
            "event": "events",
        }
        target_row = con.execute(
            f"SELECT id FROM {table_map[body.target_type]} WHERE id=?",
            (body.target_id,),
        ).fetchone()
        if not target_row:
            raise HTTPException(404, f"Target {body.target_type} #{body.target_id} not found")

        now = time.time()
        status = "approved" if body.approve_immediately else "suggested"
        approved_by = user["id"] if body.approve_immediately else None
        approved_at = now if body.approve_immediately else None

        with db.tx(con):
            existing = con.execute(
                "SELECT * FROM content_links "
                "WHERE source_type='cluster' AND source_id=? AND target_type=? AND target_id=? LIMIT 1",
                (cluster_id, body.target_type, body.target_id),
            ).fetchone()
            if existing:
                link_id = int(existing["id"])
                con.execute(
                    "UPDATE content_links SET link_kind=?, origin='human', status=?, approved_by=?, approved_at=? WHERE id=?",
                    (body.link_kind, status, approved_by, approved_at, link_id),
                )
            else:
                link_id = int(
                    con.execute(
                        "INSERT INTO content_links "
                        "(source_type, source_id, target_type, target_id, link_kind, confidence, origin, "
                        "approved_by, approved_at, status, created_at) "
                        "VALUES ('cluster', ?, ?, ?, ?, 1.0, 'human', ?, ?, ?, ?)",
                        (cluster_id, body.target_type, body.target_id, body.link_kind, approved_by, approved_at, status, now),
                    ).lastrowid
                )
            _record_revision(
                con,
                target_type="cluster",
                target_id=cluster_id,
                action="link",
                actor_id=user["id"],
                after={"link_id": link_id, "target_type": body.target_type, "target_id": body.target_id, "status": status},
                reason=body.reason,
                now=now,
            )
            write_audit(
                con,
                user["id"],
                "discovery-soft-link-created",
                "content_link",
                link_id,
                {"cluster_id": cluster_id, "target_type": body.target_type, "target_id": body.target_id, "status": status},
                reason=body.reason,
            )

        row = con.execute("SELECT * FROM content_links WHERE id=?", (link_id,)).fetchone()
        return {"link": dict(row)}

    @app.post("/api/admin/v2/discovery/links/{link_id}/decision")
    def discovery_link_decision(
        link_id: int,
        body: SoftLinkDecisionBody,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        existing = con.execute("SELECT * FROM content_links WHERE id=?", (link_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Soft content link not found")
        next_status = "approved" if body.decision == "approve" else "rejected"
        now = time.time()
        with db.tx(con):
            con.execute(
                "UPDATE content_links SET status=?, approved_by=?, approved_at=? WHERE id=?",
                (next_status, user["id"], now, link_id),
            )
            if existing["source_type"] == "cluster":
                _record_revision(
                    con,
                    target_type="cluster",
                    target_id=int(existing["source_id"]),
                    action="link",
                    actor_id=user["id"],
                    before={"link_id": link_id, "status": existing["status"]},
                    after={"link_id": link_id, "status": next_status},
                    reason=body.reason,
                    now=now,
                )
            write_audit(
                con,
                user["id"],
                f"discovery-soft-link-{body.decision}",
                "content_link",
                link_id,
                {"from_status": existing["status"], "to_status": next_status, "target_type": existing["target_type"], "target_id": existing["target_id"]},
                reason=body.reason,
            )
        row = con.execute("SELECT * FROM content_links WHERE id=?", (link_id,)).fetchone()
        if existing["source_type"] == "cluster":
            discovery_search.invalidate_discovery_cache("soft_link_updated", cluster_id=int(existing["source_id"]))
        return {"link": dict(row)}

    @app.get("/api/admin/v2/discovery/watch-queue")
    def discovery_watch_queue_list(
        batch_date: str | None = None,
        user=Depends(admin_roles("cap:discovery_read")),
        con=Depends(conn),
    ):
        clauses = ["w.status != 'archived'"]
        args: list[Any] = []
        if batch_date:
            clauses.append("w.batch_date=?")
            args.append(batch_date)
        where_sql = " AND ".join(clauses)
        rows = con.execute(
            f"SELECT w.*, ci.title, ci.canonical_url, ci.external_id, ci.publisher_name, "
            f"ci.thumbnail_url, ci.cluster_id "
            f"FROM watch_queue_items w JOIN content_items ci ON ci.id = w.content_item_id "
            f"WHERE {where_sql} ORDER BY w.batch_date DESC, w.position ASC, w.id ASC",
            args,
        ).fetchall()
        return {"items": [dict(r) for r in rows]}

    @app.post("/api/admin/v2/discovery/watch-queue")
    def discovery_watch_queue_add(
        body: WatchQueueAddBody,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        ci = con.execute("SELECT * FROM content_items WHERE id=?", (body.content_item_id,)).fetchone()
        if not ci:
            raise HTTPException(404, "Content item not found")
        if ci["item_type"] != "youtube_video":
            raise HTTPException(400, "Only YouTube video items can be added to the finite Watch queue")

        bdate = (body.batch_date or "").strip() or _today_cat_date()
        now = time.time()
        pos = body.position
        if pos is None:
            max_pos = con.execute(
                "SELECT COALESCE(MAX(position), -1) FROM watch_queue_items WHERE batch_date=? AND status != 'archived'",
                (bdate,),
            ).fetchone()[0]
            pos = int(max_pos) + 1

        with db.tx(con):
            existing = con.execute(
                "SELECT id FROM watch_queue_items WHERE content_item_id=? AND status != 'archived' LIMIT 1",
                (body.content_item_id,),
            ).fetchone()
            if existing:
                wid = int(existing["id"])
                con.execute(
                    "UPDATE watch_queue_items SET batch_date=?, position=?, status=?, curated_by=? WHERE id=?",
                    (bdate, pos, body.status, user["id"], wid),
                )
            else:
                wid = int(
                    con.execute(
                        "INSERT INTO watch_queue_items "
                        "(content_item_id, batch_date, position, status, curated_by, created_at) "
                        "VALUES (?, ?, ?, ?, ?, ?)",
                        (body.content_item_id, bdate, pos, body.status, user["id"], now),
                    ).lastrowid
                )
            if ci["cluster_id"]:
                _record_revision(
                    con,
                    target_type="cluster",
                    target_id=int(ci["cluster_id"]),
                    action="watch_curate",
                    actor_id=user["id"],
                    after={"watch_queue_item_id": wid, "batch_date": bdate, "status": body.status},
                    reason=body.reason,
                    now=now,
                )
            write_audit(
                con,
                user["id"],
                "discovery-watch-queue-curated",
                "watch_queue_item",
                wid,
                {"content_item_id": body.content_item_id, "batch_date": bdate, "status": body.status},
                reason=body.reason,
            )

        row = con.execute("SELECT * FROM watch_queue_items WHERE id=?", (wid,)).fetchone()
        discovery_search.invalidate_discovery_cache("watch_queue_updated")
        return {"item": dict(row)}

    @app.delete("/api/admin/v2/discovery/watch-queue/{item_id}")
    def discovery_watch_queue_remove(
        item_id: int,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        existing = con.execute("SELECT * FROM watch_queue_items WHERE id=?", (item_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Watch queue item not found")
        with db.tx(con):
            con.execute("UPDATE watch_queue_items SET status='archived' WHERE id=?", (item_id,))
            write_audit(
                con,
                user["id"],
                "discovery-watch-queue-removed",
                "watch_queue_item",
                item_id,
                {"content_item_id": existing["content_item_id"]},
                reason="Removed clip from active Watch batch",
            )
        discovery_search.invalidate_discovery_cache("watch_queue_updated")
        return {"ok": True, "id": item_id}

    @app.post("/api/admin/v2/discovery/clusters/{cluster_id}/escalate")
    def discovery_escalate_opportunity(
        cluster_id: int,
        body: EscalateOpportunityBody,
        user=Depends(admin_roles("cap:discovery_escalate")),
        con=Depends(conn),
    ):
        cluster = con.execute("SELECT * FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
        if not cluster:
            raise HTTPException(404, "Story cluster not found")
        now = time.time()
        note_body = f"Escalated from Discovery Cluster #{cluster_id}: {body.notes.strip() or cluster['title_en']}"
        with db.tx(con):
            suggestion_id = int(
                con.execute(
                    "INSERT INTO suggestions "
                    "(user_id, question, description, category, determination_criteria, "
                    "resolution_source, target_close_at, status, admin_note, created, updated) "
                    "VALUES (?, ?, ?, ?, ?, ?, NULL, 'submitted', ?, ?, ?)",
                    (
                        user["id"],
                        body.title.strip(),
                        note_body[:1500],
                        body.category,
                        f"Editorial Market Opportunity from cluster #{cluster_id}",
                        "Official / Attributed Discovery Cluster",
                        f"Escalated from Discovery cluster #{cluster_id} (awaits Market Operations review)",
                        now,
                        now,
                    ),
                ).lastrowid
            )
            write_audit(
                con,
                user["id"],
                "discovery-market-opportunity-escalated",
                "suggestion",
                suggestion_id,
                {"cluster_id": cluster_id, "category": body.category},
                reason=f"Escalated cluster #{cluster_id} for market consideration",
            )
        return {"ok": True, "suggestion_id": suggestion_id, "cluster_id": cluster_id}

    @app.get("/api/admin/v2/discovery/entities")
    def discovery_list_entities(
        q: str = "",
        user=Depends(admin_roles("cap:discovery_read")),
        con=Depends(conn),
    ):
        if q.strip():
            like = f"%{q.strip()}%"
            rows = con.execute(
                "SELECT id, entity_type, slug, name_en, name_fr, name_rw, category "
                "FROM entities WHERE status='active' AND (name_en LIKE ? OR slug LIKE ?) "
                "ORDER BY id ASC LIMIT 50",
                (like, like),
            ).fetchall()
        else:
            rows = con.execute(
                "SELECT id, entity_type, slug, name_en, name_fr, name_rw, category "
                "FROM entities WHERE status='active' ORDER BY id ASC LIMIT 50"
            ).fetchall()
        return {"items": [dict(r) for r in rows]}

    @app.get("/api/admin/v2/discovery/markets")
    def discovery_list_linkable_markets(
        q: str = "",
        user=Depends(admin_roles("cap:discovery_read")),
        con=Depends(conn),
    ):
        clauses = ["status IN ('open','paused','draft')"]
        args: list[Any] = []
        if q.strip():
            clauses.append("(title LIKE ? OR category LIKE ?)")
            like = f"%{q.strip()}%"
            args.extend([like, like])
        rows = con.execute(
            f"SELECT id, category, title, status, closes_at, event_id FROM markets WHERE {' AND '.join(clauses)} "
            "ORDER BY id DESC LIMIT 40",
            args,
        ).fetchall()
        return {"items": [dict(r) for r in rows]}

    @app.get("/api/admin/v2/discovery/sources")
    def discovery_list_sources(
        include_archived: bool = True,
        user=Depends(admin_roles("cap:discovery_read", "cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        archive_clause = "" if include_archived else "AND COALESCE(archived, 0)=0 "
        rows = con.execute(
            "SELECT id, source_key, name, enabled, COALESCE(archived, 0) AS archived, archived_at, "
            "config_encrypted, health, last_success, last_error, logo_url, "
            "requests_used_today, request_limit, created, updated "
            "FROM data_sources WHERE (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%') "
            f"{archive_clause}ORDER BY COALESCE(archived, 0) ASC, id DESC"
        ).fetchall()
        dup_map, duplicate_groups = _find_duplicate_groups(con, settings.connector_secret_key)
        items = []
        for row in rows:
            try:
                cfg = connectors.decrypt_config(row["config_encrypted"], settings.connector_secret_key)
            except Exception:
                cfg = {}
            next_row = con.execute(
                "SELECT next_run, schedule_seconds, backoff_until FROM sync_jobs WHERE source_id=? ORDER BY next_run ASC LIMIT 1",
                (row["id"],),
            ).fetchone()
            last_run_row = con.execute(
                "SELECT id, job_type, started, ended, outcome, http_status, requests_used, records_changed, error "
                "FROM sync_runs WHERE source_id=? ORDER BY id DESC LIMIT 1",
                (row["id"],),
            ).fetchone()
            raw_logo = row["logo_url"] if "logo_url" in row.keys() else None
            items.append({
                "id": row["id"],
                "source_key": row["source_key"],
                "name": row["name"],
                "logo_url": raw_logo,
                "logo_proxy_url": discovery_media.source_logo_proxy_url(int(row["id"]), raw_logo),
                "enabled": bool(row["enabled"]),
                "archived": bool(row["archived"]),
                "archived_at": row["archived_at"],
                "schedule_mode": _schedule_mode_for_source(row, cfg),
                "health": row["health"],
                "last_success": row["last_success"],
                "last_error": row["last_error"],
                "requests_used_today": int(row["requests_used_today"] or 0),
                "request_limit": int(row["request_limit"] or 0),
                "next_run": next_row["next_run"] if next_row else None,
                "backoff_until": next_row["backoff_until"] if next_row else None,
                "schedule_seconds": int(next_row["schedule_seconds"]) if next_row else None,
                "latest_run": dict(last_run_row) if last_run_row else None,
                "duplicate_of_ids": dup_map.get(int(row["id"]), []),
                "config": _mask_discovery_config(cfg),
            })
        return {
            "items": items,
            "duplicate_groups": duplicate_groups,
            "definition": SOURCE_REGISTRY.get("rss_atom"),
            "youtube_definition": SOURCE_REGISTRY.get("youtube_data_api"),
            "x_definition": SOURCE_REGISTRY.get("x_api"),
            "youtube_api_configured": youtube_api.has_api_key(),
            "x_bearer_token_configured": x_api.has_bearer_token(),
        }

    def _assert_no_duplicate_source(con, source_key: str, cfg: dict[str, Any], *, exclude_id: int | None = None) -> None:
        _, cand_keys = _canonical_address_keys(source_key, cfg)
        if not cand_keys:
            return
        rows = con.execute(
            "SELECT id, source_key, name, config_encrypted FROM data_sources "
            "WHERE (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%') "
            "AND COALESCE(archived, 0)=0"
        ).fetchall()
        for existing in rows:
            eid = int(existing["id"])
            if exclude_id is not None and eid == exclude_id:
                continue
            try:
                ecfg = connectors.decrypt_config(existing["config_encrypted"], settings.connector_secret_key)
            except Exception:
                ecfg = {}
            _, ekeys = _canonical_address_keys(str(existing["source_key"] or ""), ecfg)
            if cand_keys & ekeys:
                raise HTTPException(
                    409,
                    f"Duplicate feed or channel address: already registered on '{existing['name']}' (#{eid})",
                )

    @app.get("/api/admin/v2/discovery/sources/{source_id}")
    def discovery_get_source(
        source_id: int,
        user=Depends(admin_roles("cap:discovery_read", "cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        row = con.execute(
            "SELECT id, source_key, name, enabled, COALESCE(archived, 0) AS archived, archived_at, "
            "config_encrypted, health, last_success, last_error, logo_url, "
            "requests_used_today, request_limit, created, updated "
            "FROM data_sources WHERE id=? AND (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%')",
            (source_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Discovery feed source not found")
        try:
            cfg = connectors.decrypt_config(row["config_encrypted"], settings.connector_secret_key)
        except Exception:
            cfg = {}
        dup_map, _ = _find_duplicate_groups(con, settings.connector_secret_key)
        next_row = con.execute(
            "SELECT next_run, schedule_seconds, backoff_until FROM sync_jobs WHERE source_id=? ORDER BY next_run ASC LIMIT 1",
            (source_id,),
        ).fetchone()
        runs = con.execute(
            "SELECT id, source_id, job_type, started, ended, outcome, http_status, requests_used, records_changed, error "
            "FROM sync_runs WHERE source_id=? ORDER BY id DESC LIMIT 25",
            (source_id,),
        ).fetchall()
        impact = _compute_source_item_impact(con, source_id)
        raw_logo = row["logo_url"] if "logo_url" in row.keys() else None
        return {
            "id": row["id"],
            "source_key": row["source_key"],
            "name": row["name"],
            "logo_url": raw_logo,
            "logo_proxy_url": discovery_media.source_logo_proxy_url(int(row["id"]), raw_logo),
            "enabled": bool(row["enabled"]),
            "archived": bool(row["archived"]),
            "archived_at": row["archived_at"],
            "schedule_mode": _schedule_mode_for_source(row, cfg),
            "health": row["health"],
            "last_success": row["last_success"],
            "last_error": row["last_error"],
            "requests_used_today": int(row["requests_used_today"] or 0),
            "request_limit": int(row["request_limit"] or 0),
            "next_run": next_row["next_run"] if next_row else None,
            "backoff_until": next_row["backoff_until"] if next_row else None,
            "schedule_seconds": int(next_row["schedule_seconds"]) if next_row else None,
            "duplicate_of_ids": dup_map.get(int(row["id"]), []),
            "config": _mask_discovery_config(cfg),
            "runs": [dict(r) for r in runs],
            "impact": {k: v for k, v in impact.items() if not k.endswith("_ids")},
        }

    @app.get("/api/admin/v2/discovery/sources/{source_id}/runs")
    def discovery_source_runs(
        source_id: int,
        limit: int = Query(default=50, ge=1, le=200),
        user=Depends(admin_roles("cap:discovery_read", "cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        row = con.execute(
            "SELECT id FROM data_sources WHERE id=? AND (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%')",
            (source_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Discovery feed source not found")
        runs = con.execute(
            "SELECT id, source_id, job_type, started, ended, outcome, http_status, requests_used, records_changed, error "
            "FROM sync_runs WHERE source_id=? ORDER BY id DESC LIMIT ?",
            (source_id, limit),
        ).fetchall()
        return {"source_id": source_id, "items": [dict(r) for r in runs]}

    @app.post("/api/admin/v2/discovery/sources")
    def discovery_add_source(
        body: DiscoverySourceCreateBody,
        user=Depends(admin_roles("cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        _require_step_up_local(user, settings)
        is_youtube = body.feed_kind in ("youtube_api", "youtube_atom")
        is_x = body.feed_kind == "x_api"
        now = time.time()
        base_slug = re.sub(r"[^a-z0-9_]+", "_", body.name.strip().lower()).strip("_") or "feed"
        custom_secret = str(body.api_key or "").strip()

        if is_x:
            raw_handle = (body.x_handle or body.channel_ref or body.feed_url or "").strip()
            try:
                parsed_x = x_api.parse_account_reference(raw_handle)
            except x_api.XApiError as exc:
                raise HTTPException(exc.status_code, str(exc))

            resolved_uid = parsed_x.get("user_id") or ""
            resolved_username = parsed_x.get("username") or ""
            resolved_name = body.publisher_name.strip()
            canon_url = parsed_x["canonical_input"]

            effective_x_token = custom_secret or x_api.get_bearer_token()
            if effective_x_token:
                try:
                    info = x_api.resolve_user(
                        raw_handle,
                        bearer_token=effective_x_token,
                        con=con,
                        budget_usd=float(getattr(settings, "x_monthly_budget_usd", x_api.get_monthly_budget_usd())),
                    )
                    resolved_uid = info["user_id"]
                    resolved_username = info["username"]
                    canon_url = info["canonical_url"]
                    if not resolved_name:
                        resolved_name = info["name"]
                except x_api.XApiError as exc:
                    raise HTTPException(exc.status_code, str(exc))

            default_poll = int(
                getattr(settings, "x_poll_interval_seconds", x_api.DEFAULT_POLL_INTERVAL_SECONDS)
            )
            poll_secs = x_api._normalize_poll_interval(body.poll_interval_seconds, default_poll)
            max_results = x_api._normalize_max_results(body.max_results, x_api.DEFAULT_MAX_RESULTS)
            pub_name = resolved_name or (f"@{resolved_username}" if resolved_username else body.name.strip())

            cfg = normalize_source_config(
                "x_api",
                {
                    "handle": raw_handle,
                    "feed_url": canon_url,
                    "feed_kind": "x_api",
                    "publisher_name": pub_name,
                    "default_category": body.default_category.strip() or "Economy",
                    "language": body.language,
                    "attribution_license": "Official X API v2 (AI excluded)",
                    "poll_interval_seconds": poll_secs,
                    "max_results": max_results,
                    "include_replies": bool(body.include_replies),
                    "include_retweets": bool(body.include_retweets),
                    "resolved_user_id": resolved_uid,
                    "resolved_username": resolved_username,
                    "resolved_display_name": resolved_name,
                    "since_id": "",
                    "ai_training_allowed": False,
                },
            )
            if custom_secret:
                cfg["bearer_token"] = custom_secret
            _assert_no_duplicate_source(con, "x_api", cfg)
            encrypted = connectors.encrypt_config(cfg, settings.connector_secret_key)
            limit = int(body.request_limit or (SOURCE_REGISTRY["x_api"].get("request_limits") or {}).get("requests_per_day") or 500)
            source_key = f"x_api_{base_slug}"[:40]
            collision = con.execute("SELECT id FROM data_sources WHERE source_key = ?", (source_key,)).fetchone()
            if collision:
                source_key = f"x_api_{base_slug}_{int(now)}"[:60]

            with db.tx(con):
                source_id = int(
                    con.execute(
                        "INSERT INTO data_sources "
                        "(source_key, name, enabled, config_encrypted, health, requests_used_today, request_limit, created, updated) "
                        "VALUES (?, ?, ?, ?, 'unknown', 0, ?, ?, ?)",
                        (source_key, body.name.strip(), int(body.enabled), encrypted, limit, now, now),
                    ).lastrowid
                )
                if body.enabled and poll_secs > 0:
                    con.execute(
                        "INSERT INTO sync_jobs "
                        "(source_id, job_type, schedule_seconds, next_run, lease_owner, lease_expiry) "
                        "VALUES (?, 'discovery_poll', ?, ?, NULL, NULL)",
                        (source_id, poll_secs, now),
                    )
                write_audit(
                    con,
                    user["id"],
                    "discovery-source-allowlisted",
                    "data_source",
                    source_id,
                    {
                        "source_type": "x_api",
                        "handle": raw_handle,
                        "resolved_user_id": resolved_uid or None,
                        "poll_interval_seconds": poll_secs,
                        "publisher": pub_name,
                        "ai_training_allowed": False,
                    },
                    reason=body.reason,
                )

            return {"id": source_id, "source_key": source_key, "name": body.name.strip(), "config": _mask_discovery_config(cfg), "enabled": body.enabled}

        if is_youtube:
            raw_ref = (body.channel_ref or body.feed_url or "").strip()
            try:
                parsed_ref = youtube_api.parse_channel_reference(raw_ref)
            except youtube_api.YouTubeApiError as exc:
                raise HTTPException(exc.status_code, str(exc))

            resolved_channel_id = parsed_ref.get("channel_id") or ""
            uploads_playlist_id = (
                f"UU{resolved_channel_id[2:]}"
                if resolved_channel_id.startswith("UC")
                else ""
            )
            resolved_title = body.publisher_name.strip()
            canon_url = parsed_ref["canonical_input"]

            effective_yt_key = custom_secret or youtube_api.get_api_key()
            if effective_yt_key:
                try:
                    info = youtube_api.resolve_channel(raw_ref, api_key=effective_yt_key)
                    resolved_channel_id = info["channel_id"]
                    uploads_playlist_id = info["uploads_playlist_id"]
                    canon_url = info["canonical_url"]
                    if not resolved_title:
                        resolved_title = info["channel_title"]
                except youtube_api.YouTubeApiError as exc:
                    raise HTTPException(exc.status_code, str(exc))

            default_poll = int(
                getattr(settings, "youtube_poll_interval_seconds", youtube_api.DEFAULT_POLL_INTERVAL_SECONDS)
            )
            poll_secs = youtube_api._normalize_poll_interval(body.poll_interval_seconds, default_poll)
            max_results = youtube_api._normalize_max_results(body.max_results, youtube_api.DEFAULT_MAX_RESULTS)
            pub_name = resolved_title or body.name.strip()

            cfg = normalize_source_config(
                "youtube_data_api",
                {
                    "channel_input": raw_ref,
                    "feed_url": canon_url,
                    "feed_kind": "youtube_api",
                    "publisher_name": pub_name,
                    "default_category": body.default_category.strip() or "Culture",
                    "language": body.language,
                    "attribution_license": body.attribution_license.strip(),
                    "poll_interval_seconds": poll_secs,
                    "max_results": max_results,
                    "resolved_channel_id": resolved_channel_id,
                    "uploads_playlist_id": uploads_playlist_id,
                    "resolved_channel_title": resolved_title,
                },
            )
            if custom_secret:
                cfg["api_key"] = custom_secret
            _assert_no_duplicate_source(con, "youtube_data_api", cfg)
            encrypted = connectors.encrypt_config(cfg, settings.connector_secret_key)
            limit = int(body.request_limit or (SOURCE_REGISTRY["youtube_data_api"].get("request_limits") or {}).get("requests_per_day") or 500)
            source_key = f"youtube_data_api_{base_slug}"[:40]
            collision = con.execute("SELECT id FROM data_sources WHERE source_key = ?", (source_key,)).fetchone()
            if collision:
                source_key = f"youtube_data_api_{base_slug}_{int(now)}"[:60]

            with db.tx(con):
                source_id = int(
                    con.execute(
                        "INSERT INTO data_sources "
                        "(source_key, name, enabled, config_encrypted, health, requests_used_today, request_limit, created, updated) "
                        "VALUES (?, ?, ?, ?, 'unknown', 0, ?, ?, ?)",
                        (source_key, body.name.strip(), int(body.enabled), encrypted, limit, now, now),
                    ).lastrowid
                )
                if body.enabled and poll_secs > 0:
                    con.execute(
                        "INSERT INTO sync_jobs "
                        "(source_id, job_type, schedule_seconds, next_run, lease_owner, lease_expiry) "
                        "VALUES (?, 'discovery_poll', ?, ?, NULL, NULL)",
                        (source_id, poll_secs, now),
                    )
                write_audit(
                    con,
                    user["id"],
                    "discovery-source-allowlisted",
                    "data_source",
                    source_id,
                    {
                        "source_type": "youtube_data_api",
                        "channel_input": raw_ref,
                        "resolved_channel_id": resolved_channel_id or None,
                        "poll_interval_seconds": poll_secs,
                        "publisher": pub_name,
                    },
                    reason=body.reason,
                )

            return {"id": source_id, "source_key": source_key, "name": body.name.strip(), "config": _mask_discovery_config(cfg), "enabled": body.enabled}

        # Standard RSS / Official RSS path (preserves robots.txt & V1 3-news-RSS cap)
        if len(body.publisher_name.strip()) < 2:
            raise HTTPException(400, "Publisher name is required (at least 2 characters)")
        try:
            canon_url = rss_atom.validate_feed_url(body.feed_url)
        except rss_atom.RssAtomError as exc:
            raise HTTPException(400, str(exc))

        if body.feed_kind == "news_rss":
            existing_sources = con.execute(
                "SELECT config_encrypted FROM data_sources WHERE source_key LIKE 'rss_atom%' AND enabled=1 AND COALESCE(archived, 0)=0"
            ).fetchall()
            active_news = 0
            for srow in existing_sources:
                try:
                    c = connectors.decrypt_config(srow["config_encrypted"], settings.connector_secret_key)
                except Exception:
                    c = {}
                if c.get("feed_kind") == "news_rss":
                    active_news += 1
            if active_news >= NEWS_RSS_V1_MAX and body.enabled:
                raise HTTPException(400, f"Version 1 allows at most {NEWS_RSS_V1_MAX} active news RSS feeds")

        poll_secs = rss_atom._normalize_poll_interval(
            body.poll_interval_seconds, rss_atom.DEFAULT_POLL_INTERVAL_SECONDS
        )
        cfg = normalize_source_config(
            "rss_atom",
            {
                "feed_url": canon_url,
                "feed_kind": body.feed_kind,
                "publisher_name": body.publisher_name.strip(),
                "default_category": body.default_category.strip(),
                "language": body.language,
                "attribution_license": body.attribution_license.strip(),
                "poll_interval_seconds": poll_secs,
                "max_results": body.max_results,
            },
        )
        _assert_no_duplicate_source(con, "rss_atom", cfg)
        encrypted = connectors.encrypt_config(cfg, settings.connector_secret_key)
        limit = int(body.request_limit or (SOURCE_REGISTRY["rss_atom"].get("request_limits") or {}).get("requests_per_day") or 120)

        source_key = f"rss_atom_{base_slug}"[:40]
        collision = con.execute("SELECT id FROM data_sources WHERE source_key = ?", (source_key,)).fetchone()
        if collision:
            source_key = f"rss_atom_{base_slug}_{int(now)}"[:60]

        with db.tx(con):
            source_id = int(
                con.execute(
                    "INSERT INTO data_sources "
                    "(source_key, name, enabled, config_encrypted, health, requests_used_today, request_limit, created, updated) "
                    "VALUES (?, ?, ?, ?, 'unknown', 0, ?, ?, ?)",
                    (source_key, body.name.strip(), int(body.enabled), encrypted, limit, now, now),
                ).lastrowid
            )
            if body.enabled and poll_secs > 0:
                con.execute(
                    "INSERT INTO sync_jobs "
                    "(source_id, job_type, schedule_seconds, next_run, lease_owner, lease_expiry) "
                    "VALUES (?, 'discovery_poll', ?, ?, NULL, NULL)",
                    (source_id, poll_secs, now),
                )
            write_audit(
                con,
                user["id"],
                "discovery-source-allowlisted",
                "data_source",
                source_id,
                {"feed_url": canon_url, "feed_kind": body.feed_kind, "publisher": body.publisher_name, "poll_interval_seconds": poll_secs},
                reason=body.reason,
            )

        return {"id": source_id, "source_key": source_key, "name": body.name.strip(), "config": _mask_discovery_config(cfg), "enabled": body.enabled}

    @app.patch("/api/admin/v2/discovery/sources/{source_id}")
    def discovery_update_source(
        source_id: int,
        body: DiscoverySourceUpdateBody,
        user=Depends(admin_roles("cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        _require_step_up_local(user, settings)
        row = con.execute(
            "SELECT * FROM data_sources WHERE id=? AND (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%')",
            (source_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Discovery feed source not found")

        cfg = connectors.decrypt_config(row["config_encrypted"], settings.connector_secret_key)
        skey = str(row["source_key"] or "")
        is_yt_api = skey.startswith("youtube_data_api") or cfg.get("feed_kind") == "youtube_api"
        is_yt = is_yt_api or cfg.get("feed_kind") == "youtube_atom"
        is_x = skey.startswith("x_api") or cfg.get("feed_kind") == "x_api"
        is_archived = bool("archived" in row.keys() and int(row["archived"] or 0))
        new_name = body.name.strip() if body.name is not None else str(row["name"])
        new_limit = int(body.request_limit) if body.request_limit is not None else int(row["request_limit"] or 120)
        new_enabled = bool(row["enabled"]) if body.enabled is None else bool(body.enabled)
        if is_archived and new_enabled:
            raise HTTPException(400, "Restore archived source before enabling")

        # Secret handling: blank preserves existing secret; clear_secret removes it
        if body.clear_secret:
            cfg.pop("api_key", None)
            cfg.pop("bearer_token", None)
        elif body.api_key is not None and body.api_key.strip() and body.api_key.strip() != "********":
            if is_x:
                cfg["bearer_token"] = body.api_key.strip()
            else:
                cfg["api_key"] = body.api_key.strip()

        # Snapshot address keys before applying edits so pause/unrelated edits always succeed on existing duplicates.
        _, old_address_keys = _canonical_address_keys(skey, cfg)

        # Address / handle / channel editing
        if is_x:
            new_handle = (body.x_handle if body.x_handle is not None else body.feed_url)
            if new_handle is not None and new_handle.strip():
                try:
                    parsed_x = x_api.parse_account_reference(new_handle.strip())
                except x_api.XApiError as exc:
                    raise HTTPException(exc.status_code, str(exc))
                cfg["handle"] = new_handle.strip()
                cfg["feed_url"] = parsed_x["canonical_input"]
                cfg["resolved_user_id"] = parsed_x.get("user_id") or ""
                cfg["resolved_username"] = parsed_x.get("username") or ""
                eff_token = str(cfg.get("bearer_token") or "") or x_api.get_bearer_token()
                if eff_token:
                    try:
                        info = x_api.resolve_user(new_handle.strip(), bearer_token=eff_token, con=con)
                        cfg["resolved_user_id"] = info["user_id"]
                        cfg["resolved_username"] = info["username"]
                        cfg["resolved_display_name"] = info["name"]
                        cfg["feed_url"] = info["canonical_url"]
                    except x_api.XApiError:
                        pass
        elif is_yt_api:
            new_ref = (body.channel_ref if body.channel_ref is not None else body.feed_url)
            if new_ref is not None and new_ref.strip():
                try:
                    parsed_yt = youtube_api.parse_channel_reference(new_ref.strip())
                except youtube_api.YouTubeApiError as exc:
                    raise HTTPException(exc.status_code, str(exc))
                cfg["channel_input"] = new_ref.strip()
                cfg["feed_url"] = parsed_yt["canonical_input"]
                cid = parsed_yt.get("channel_id") or ""
                cfg["resolved_channel_id"] = cid
                cfg["uploads_playlist_id"] = f"UU{cid[2:]}" if cid.startswith("UC") else ""
                eff_key = str(cfg.get("api_key") or "") or youtube_api.get_api_key()
                if eff_key:
                    try:
                        info = youtube_api.resolve_channel(new_ref.strip(), api_key=eff_key)
                        cfg["resolved_channel_id"] = info["channel_id"]
                        cfg["uploads_playlist_id"] = info["uploads_playlist_id"]
                        cfg["resolved_channel_title"] = info["channel_title"]
                        cfg["feed_url"] = info["canonical_url"]
                    except youtube_api.YouTubeApiError:
                        pass
        else:
            if body.feed_url is not None and body.feed_url.strip():
                try:
                    cfg["feed_url"] = rss_atom.validate_feed_url(body.feed_url.strip())
                except rss_atom.RssAtomError as exc:
                    raise HTTPException(400, str(exc))

        if body.publisher_name is not None:
            cfg["publisher_name"] = body.publisher_name.strip()
        if body.attribution_license is not None:
            cfg["attribution_license"] = body.attribution_license.strip()

        if body.poll_interval_seconds is not None:
            if is_yt:
                cfg["poll_interval_seconds"] = youtube_api._normalize_poll_interval(body.poll_interval_seconds)
            elif is_x:
                cfg["poll_interval_seconds"] = x_api._normalize_poll_interval(body.poll_interval_seconds)
            else:
                cfg["poll_interval_seconds"] = rss_atom._normalize_poll_interval(body.poll_interval_seconds)
        if body.max_results is not None:
            cfg["max_results"] = (
                x_api._normalize_max_results(body.max_results)
                if is_x
                else youtube_api._normalize_max_results(body.max_results)
            )
        if body.default_category is not None:
            cfg["default_category"] = body.default_category.strip()
        if body.language is not None:
            cfg["language"] = body.language
        if is_x:
            if body.include_replies is not None:
                cfg["include_replies"] = bool(body.include_replies)
            if body.include_retweets is not None:
                cfg["include_retweets"] = bool(body.include_retweets)
            cfg["ai_training_allowed"] = False

        _, new_address_keys = _canonical_address_keys(skey, cfg)
        if not is_archived and new_address_keys != old_address_keys:
            _assert_no_duplicate_source(con, skey, cfg, exclude_id=source_id)

        now = time.time()
        encrypted = connectors.encrypt_config(cfg, settings.connector_secret_key)
        raw_poll = cfg.get("poll_interval_seconds")
        poll_secs = (
            rss_atom.DEFAULT_POLL_INTERVAL_SECONDS
            if raw_poll is None and not is_x and not is_yt
            else int(raw_poll or 0)
        )

        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET name=?, enabled=?, request_limit=?, config_encrypted=?, updated=? WHERE id=?",
                (new_name, int(new_enabled), new_limit, encrypted, now, source_id),
            )
            existing_job = con.execute(
                "SELECT id, next_run, schedule_seconds FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll' LIMIT 1",
                (source_id,),
            ).fetchone()
            if not is_archived and new_enabled and poll_secs > 0:
                if existing_job:
                    prev_next = existing_job["next_run"]
                    target_next = min(float(prev_next), now + poll_secs) if prev_next is not None else now
                    con.execute(
                        "UPDATE sync_jobs SET schedule_seconds=?, next_run=?, backoff_until=NULL WHERE id=?",
                        (poll_secs, target_next, existing_job["id"]),
                    )
                else:
                    con.execute(
                        "INSERT INTO sync_jobs "
                        "(source_id, job_type, schedule_seconds, next_run, lease_owner, lease_expiry) "
                        "VALUES (?, 'discovery_poll', ?, ?, NULL, NULL)",
                        (source_id, poll_secs, now),
                    )
            elif existing_job and (is_archived or not new_enabled or poll_secs <= 0):
                con.execute("DELETE FROM sync_jobs WHERE id=?", (existing_job["id"],))
            write_audit(
                con,
                user["id"],
                "discovery-source-updated",
                "data_source",
                source_id,
                {
                    "name": new_name,
                    "enabled": new_enabled,
                    "request_limit": new_limit,
                    "poll_interval_seconds": poll_secs,
                    "max_results": cfg.get("max_results"),
                    "default_category": cfg.get("default_category"),
                    "language": cfg.get("language"),
                    "has_custom_secret": bool(cfg.get("api_key") or cfg.get("bearer_token")),
                },
                reason=body.reason,
            )

        return {"id": source_id, "name": new_name, "enabled": new_enabled, "request_limit": new_limit, "config": _mask_discovery_config(cfg)}

    @app.post("/api/admin/v2/discovery/sources/{source_id}/archive")
    def discovery_archive_source(
        source_id: int,
        body: DiscoverySourceLifecycleBody | None = None,
        user=Depends(admin_roles("cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        _require_step_up_local(user, settings)
        row = con.execute(
            "SELECT * FROM data_sources WHERE id=? AND (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%')",
            (source_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Discovery feed source not found")
        now = time.time()
        reason = (body.reason if body else "Archive Discovery source").strip()
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET archived=1, archived_at=?, enabled=0, updated=? WHERE id=?",
                (now, now, source_id),
            )
            con.execute("DELETE FROM sync_jobs WHERE source_id=?", (source_id,))
            write_audit(
                con,
                user["id"],
                "discovery-source-archived",
                "data_source",
                source_id,
                {"name": row["name"], "source_key": row["source_key"]},
                reason=reason,
            )
        return {"ok": True, "id": source_id, "archived": True, "enabled": False}

    @app.post("/api/admin/v2/discovery/sources/{source_id}/restore")
    def discovery_restore_source(
        source_id: int,
        body: DiscoverySourceLifecycleBody | None = None,
        user=Depends(admin_roles("cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        _require_step_up_local(user, settings)
        row = con.execute(
            "SELECT * FROM data_sources WHERE id=? AND (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%')",
            (source_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Discovery feed source not found")
        cfg = connectors.decrypt_config(row["config_encrypted"], settings.connector_secret_key)
        _assert_no_duplicate_source(con, str(row["source_key"] or ""), cfg, exclude_id=source_id)
        now = time.time()
        enable_after = bool(body.enable) if body else False
        reason = (body.reason if body else "Restore archived Discovery source").strip()
        skey = str(row["source_key"] or "")
        is_x = skey.startswith("x_api") or cfg.get("feed_kind") == "x_api"
        is_yt = skey.startswith("youtube_data_api") or cfg.get("feed_kind") == "youtube_api"
        raw_poll = cfg.get("poll_interval_seconds")
        poll_secs = (
            rss_atom.DEFAULT_POLL_INTERVAL_SECONDS
            if raw_poll is None and not is_x and not is_yt
            else int(raw_poll or 0)
        )
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET archived=0, archived_at=NULL, enabled=?, updated=? WHERE id=?",
                (1 if enable_after else 0, now, source_id),
            )
            if enable_after and poll_secs > 0:
                con.execute(
                    "INSERT INTO sync_jobs "
                    "(source_id, job_type, schedule_seconds, next_run, lease_owner, lease_expiry) "
                    "VALUES (?, 'discovery_poll', ?, ?, NULL, NULL)",
                    (source_id, poll_secs, now),
                )
            write_audit(
                con,
                user["id"],
                "discovery-source-restored",
                "data_source",
                source_id,
                {"name": row["name"], "enabled": enable_after},
                reason=reason,
            )
        return {"ok": True, "id": source_id, "archived": False, "enabled": enable_after}

    @app.get("/api/admin/v2/discovery/sources/{source_id}/delete-preview")
    def discovery_delete_source_preview(
        source_id: int,
        user=Depends(admin_roles("cap:discovery_read", "cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        row = con.execute(
            "SELECT id, name, source_key FROM data_sources WHERE id=? "
            "AND (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%')",
            (source_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Discovery feed source not found")
        impact = _compute_source_item_impact(con, source_id)
        return {
            "id": int(row["id"]),
            "name": row["name"],
            "source_key": row["source_key"],
            **{k: v for k, v in impact.items() if not k.endswith("_ids")},
        }

    @app.delete("/api/admin/v2/discovery/sources/{source_id}")
    def discovery_delete_source(
        source_id: int,
        reason: str = Query(default="Delete Discovery feed source", min_length=3, max_length=400),
        user=Depends(admin_roles("cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        _require_step_up_local(user, settings)
        row = con.execute(
            "SELECT * FROM data_sources WHERE id=? AND (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%')",
            (source_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Discovery feed source not found")
        impact = _compute_source_item_impact(con, source_id)
        disposable_ids = impact["disposable_item_ids"]
        preserved_ids = impact["preserved_item_ids"]
        now = time.time()
        with db.tx(con):
            con.execute("DELETE FROM sync_jobs WHERE source_id=?", (source_id,))
            affected_cluster_ids: set[int] = set()
            if disposable_ids:
                ph = ",".join("?" for _ in disposable_ids)
                for cr in con.execute(
                    f"SELECT DISTINCT cluster_id FROM content_items WHERE id IN ({ph}) AND cluster_id IS NOT NULL",
                    tuple(disposable_ids),
                ).fetchall():
                    affected_cluster_ids.add(int(cr[0]))
                con.execute(
                    f"DELETE FROM watch_queue_items WHERE content_item_id IN ({ph})",
                    tuple(disposable_ids),
                )
                con.execute(
                    f"DELETE FROM content_links WHERE source_type='item' AND source_id IN ({ph})",
                    tuple(disposable_ids),
                )
                con.execute(
                    f"DELETE FROM content_items WHERE id IN ({ph})",
                    tuple(disposable_ids),
                )
            if preserved_ids:
                ph = ",".join("?" for _ in preserved_ids)
                con.execute(
                    f"UPDATE content_items SET data_source_id=NULL WHERE id IN ({ph})",
                    tuple(preserved_ids),
                )
            for cid in sorted(affected_cluster_ids):
                rem = int(
                    con.execute("SELECT COUNT(*) FROM content_items WHERE cluster_id=?", (cid,)).fetchone()[0]
                )
                if rem == 0:
                    has_links = con.execute(
                        "SELECT 1 FROM content_links WHERE source_type='cluster' AND source_id=? AND target_type IN ('market','event') LIMIT 1",
                        (cid,),
                    ).fetchone()
                    if not has_links:
                        con.execute("DELETE FROM content_links WHERE source_type='cluster' AND source_id=?", (cid,))
                        con.execute("UPDATE story_clusters SET merged_into_cluster_id=NULL WHERE merged_into_cluster_id=?", (cid,))
                        con.execute("DELETE FROM story_clusters WHERE id=?", (cid,))
                        continue
                con.execute(
                    "UPDATE story_clusters SET source_count=?, last_updated_at=? WHERE id=?",
                    (max(1, rem), now, cid),
                )
            con.execute(
                "UPDATE story_clusters SET lead_source_id=NULL WHERE lead_source_id=?",
                (source_id,),
            )
            con.execute(
                "UPDATE raw_payloads SET run_id=NULL WHERE run_id IN (SELECT id FROM sync_runs WHERE source_id=?)",
                (source_id,),
            )
            con.execute("DELETE FROM sync_runs WHERE source_id=?", (source_id,))
            con.execute("DELETE FROM data_sources WHERE id=?", (source_id,))
            write_audit(
                con,
                user["id"],
                "discovery-source-deleted",
                "data_source",
                source_id,
                {
                    "name": row["name"],
                    "source_key": row["source_key"],
                    "sync_jobs_deleted": impact["sync_jobs_count"],
                    "sync_runs_deleted": impact["sync_runs_count"],
                    "disposable_items_deleted": len(disposable_ids),
                    "preserved_items_kept": len(preserved_ids),
                },
                reason=reason.strip(),
            )
        discovery_search.invalidate_discovery_cache("source_deleted")
        return {
            "ok": True,
            "id": source_id,
            "deleted_items_count": len(disposable_ids),
            "preserved_items_count": len(preserved_ids),
            "sync_jobs_deleted": impact["sync_jobs_count"],
            "sync_runs_deleted": impact["sync_runs_count"],
        }

    @app.post("/api/admin/v2/discovery/sources/{source_id}/test")
    def discovery_test_source(
        source_id: int,
        user=Depends(admin_roles("cap:discovery_read", "cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        row = con.execute(
            "SELECT * FROM data_sources WHERE id=? AND (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%')",
            (source_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Discovery feed source not found")
        cfg = connectors.decrypt_config(row["config_encrypted"], settings.connector_secret_key)
        is_yt = row["source_key"].startswith("youtube_data_api") or cfg.get("feed_kind") == "youtube_api"
        is_x = row["source_key"].startswith("x_api") or cfg.get("feed_kind") == "x_api"
        started = time.time()

        def _record_test_run(outcome: str, *, http_status: int = 200, error: str | None = None, reqs: int = 0):
            ended = time.time()
            err_msg = (str(error)[:500] or None) if error else None
            def _write(c):
                if outcome == "success":
                    c.execute(
                        "UPDATE data_sources SET health='healthy', last_success=?, last_error=NULL, updated=? WHERE id=?",
                        (ended, ended, source_id),
                    )
                else:
                    c.execute(
                        "UPDATE data_sources SET health='error', last_error=?, updated=? WHERE id=?",
                        (err_msg or "Source test failed", ended, source_id),
                    )
                c.execute(
                    "INSERT INTO sync_runs "
                    "(source_id, job_type, started, ended, outcome, http_status, requests_used, records_changed, error) "
                    "VALUES (?, 'test', ?, ?, ?, ?, ?, 0, ?)",
                    (source_id, started, ended, outcome, http_status, int(reqs), err_msg),
                )
            db.tx_retry(con, _write)

        if is_x:
            try:
                res = x_api.test_connection(cfg, bearer_token=str(cfg.get("bearer_token") or ""), con=con)
                _record_test_run(
                    "success" if res.get("ok") else "error",
                    http_status=200 if res.get("ok") else 503,
                    error=None if res.get("ok") else (res.get("detail") or "X API connection test failed"),
                    reqs=int(res.get("requests_used") or 0),
                )
                return res
            except x_api.XApiError as exc:
                _record_test_run("error", http_status=exc.status_code, error=str(exc), reqs=exc.requests_used)
                raise HTTPException(exc.status_code, str(exc))
        if is_yt:
            try:
                res = youtube_api.test_connection(cfg, api_key=(str(cfg.get("api_key") or "").strip() or None))
                _record_test_run(
                    "success" if res.get("ok") else "error",
                    http_status=200 if res.get("ok") else 503,
                    error=None if res.get("ok") else (res.get("detail") or "YouTube connection test failed"),
                    reqs=int(res.get("requests_used") or 0),
                )
                return res
            except youtube_api.YouTubeApiError as exc:
                _record_test_run("error", http_status=exc.status_code, error=str(exc), reqs=exc.requests_used)
                raise HTTPException(exc.status_code, str(exc))
        feed_url = str(cfg.get("feed_url") or "")
        try:
            rss_atom.check_robots_allowed(feed_url)
            _record_test_run("success")
            return {"ok": True, "feed_url": feed_url, "robots_allowed": True}
        except rss_atom.RssAtomError as exc:
            _record_test_run("error", http_status=400, error=str(exc))
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/v2/discovery/sources/{source_id}/ingest")
    def discovery_run_source_ingest(
        source_id: int,
        body: DiscoverySourceIngestBody | None = None,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        row = con.execute(
            "SELECT * FROM data_sources WHERE id=? AND (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%')",
            (source_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Discovery feed source not found")
        if not row["enabled"]:
            raise HTTPException(400, "Discovery feed source is disabled")

        cfg = connectors.decrypt_config(row["config_encrypted"], settings.connector_secret_key)
        feed_url = str(cfg.get("feed_url") or "")
        channel_input = str(cfg.get("channel_input") or cfg.get("resolved_channel_id") or feed_url)
        feed_kind = str(cfg.get("feed_kind") or "news_rss")
        publisher_name = str(cfg.get("publisher_name") or row["name"])
        default_category = str(cfg.get("default_category") or "Economy")
        default_language = str(cfg.get("language") or "en")
        attribution_license = str(cfg.get("attribution_license") or "")
        payload = body or DiscoverySourceIngestBody()

        is_x_live = row["source_key"].startswith("x_api") or feed_kind == "x_api"
        if is_x_live:
            try:
                handle_ref = str(cfg.get("handle") or cfg.get("resolved_username") or feed_url)
                budget = float(getattr(settings, "x_monthly_budget_usd", x_api.get_monthly_budget_usd()))
                result = x_api.ingest_account(
                    con,
                    account_input=handle_ref,
                    data_source_id=source_id,
                    publisher_name=publisher_name,
                    default_category=default_category,
                    default_language=default_language,
                    resolved_user_id=str(cfg.get("resolved_user_id") or ""),
                    resolved_username=str(cfg.get("resolved_username") or ""),
                    resolved_display_name=str(cfg.get("resolved_display_name") or ""),
                    since_id=str(cfg.get("since_id") or ""),
                    max_results=int(cfg.get("max_results") or x_api.DEFAULT_MAX_RESULTS),
                    include_replies=bool(cfg.get("include_replies")),
                    include_retweets=bool(cfg.get("include_retweets")),
                    bearer_token=str(cfg.get("bearer_token") or ""),
                    budget_usd=budget,
                    actor_id=user["id"],
                    is_test_data=bool(payload.is_test_data),
                    record_operator_run=True,
                )
                with db.tx(con):
                    x_api.sync_config_with_resolved_account(
                        con,
                        source_id=source_id,
                        config=cfg,
                        account_info=result["account"],
                        newest_since_id=result.get("newest_since_id"),
                        secret_key=settings.connector_secret_key,
                    )
                    write_audit(
                        con,
                        user["id"],
                        "discovery-source-ingested",
                        "data_source",
                        source_id,
                        {
                            "source_type": "x_api",
                            "username": result["account"]["username"],
                            "items_seen": result["items_seen"],
                            "items_created": result["items_created"],
                            "items_deduped": result["items_deduped"],
                            "billed_unique_posts": result["billed_unique_posts"],
                            "billed_usd": result["billed_usd"],
                            "since_id": result.get("newest_since_id"),
                            "ai_training_allowed": False,
                        },
                        reason="Triggered X API v2 Discovery ingestion run",
                    )
                discovery_search.invalidate_discovery_cache("source_ingested")
                return result
            except x_api.XApiError as exc:
                err_now = time.time()
                health = "paused" if exc.is_quota_exhausted else "error"
                outcome = "budget_exhausted" if exc.is_quota_exhausted else "error"
                def _record_x_err(c):
                    c.execute(
                        "UPDATE data_sources SET health=?, last_error=?, updated=? WHERE id=?",
                        (health, str(exc)[:500], err_now, source_id),
                    )
                    c.execute(
                        "INSERT INTO sync_runs "
                        "(source_id, job_type, started, ended, outcome, http_status, requests_used, error) "
                        "VALUES (?, 'operator-x-ingest', ?, ?, ?, ?, ?, ?)",
                        (source_id, err_now, err_now, outcome, exc.status_code, exc.requests_used, str(exc)[:500]),
                    )
                db.tx_retry(con, _record_x_err)
                raise HTTPException(exc.status_code, str(exc))

        is_yt_live = (
            payload.xml_payload is None
            and (row["source_key"].startswith("youtube_data_api") or feed_kind == "youtube_api")
        )

        if is_yt_live:
            try:
                result = youtube_api.ingest_channel(
                    con,
                    channel_input=channel_input,
                    data_source_id=source_id,
                    publisher_name=publisher_name,
                    default_category=default_category,
                    default_language=default_language,
                    attribution_license=attribution_license,
                    resolved_channel_id=str(cfg.get("resolved_channel_id") or ""),
                    uploads_playlist_id=str(cfg.get("uploads_playlist_id") or ""),
                    resolved_channel_title=str(cfg.get("resolved_channel_title") or ""),
                    max_results=int(cfg.get("max_results") or youtube_api.DEFAULT_MAX_RESULTS),
                    poll_interval_seconds=int(
                        cfg.get("poll_interval_seconds") or youtube_api.DEFAULT_POLL_INTERVAL_SECONDS
                    ),
                    actor_id=user["id"],
                    is_test_data=bool(payload.is_test_data),
                    api_key=(str(cfg.get("api_key") or "").strip() or None),
                    force_refresh=True,
                    record_operator_run=True,
                )
                with db.tx(con):
                    youtube_api.sync_config_with_resolved_channel(
                        con,
                        source_id=source_id,
                        config=cfg,
                        channel_info=result["channel"],
                        secret_key=settings.connector_secret_key,
                    )
                    write_audit(
                        con,
                        user["id"],
                        "discovery-source-ingested",
                        "data_source",
                        source_id,
                        {
                            "source_type": "youtube_data_api",
                            "channel_id": result["channel"]["channel_id"],
                            "items_seen": result["items_seen"],
                            "items_created": result["items_created"],
                            "items_deduped": result["items_deduped"],
                            "requests_used": result["requests_used"],
                        },
                        reason="Triggered YouTube Data API v3 Discovery ingestion run",
                    )
                discovery_search.invalidate_discovery_cache("source_ingested")
                return result
            except youtube_api.YouTubeApiError as exc:
                err_now = time.time()
                health = "paused" if exc.is_quota_exhausted else "error"
                outcome = "budget_exhausted" if exc.is_quota_exhausted else "error"
                def _record_yt_err(c):
                    c.execute(
                        "UPDATE data_sources SET health=?, last_error=?, updated=? WHERE id=?",
                        (health, str(exc)[:500], err_now, source_id),
                    )
                    c.execute(
                        "INSERT INTO sync_runs "
                        "(source_id, job_type, started, ended, outcome, http_status, requests_used, error) "
                        "VALUES (?, 'operator-youtube-ingest', ?, ?, ?, ?, ?, ?)",
                        (source_id, err_now, err_now, outcome, exc.status_code, exc.requests_used, str(exc)[:500]),
                    )
                db.tx_retry(con, _record_yt_err)
                raise HTTPException(exc.status_code, str(exc))

        started_rss = time.time()
        try:
            if payload.xml_payload is not None:
                with db.tx(con):
                    result = rss_atom.ingest_feed_bytes(
                        con,
                        raw_bytes=payload.xml_payload.encode("utf-8"),
                        feed_url=feed_url,
                        data_source_id=source_id,
                        feed_kind=feed_kind,
                        publisher_name=publisher_name,
                        default_category=default_category,
                        default_language=default_language,
                        attribution_license=attribution_license,
                        actor_id=user["id"],
                        is_test_data=bool(payload.is_test_data),
                    )
                    con.execute(
                        "INSERT INTO sync_runs "
                        "(source_id, job_type, started, ended, outcome, http_status, requests_used, records_changed) "
                        "VALUES (?, 'operator-rss-ingest', ?, ?, 'success', 200, 0, ?)",
                        (source_id, started_rss, time.time(), result["items_created"]),
                    )
                    con.execute(
                        "UPDATE data_sources SET health='healthy', last_success=?, last_error=NULL, updated=? WHERE id=?",
                        (time.time(), time.time(), source_id),
                    )
                    write_audit(
                        con,
                        user["id"],
                        "discovery-source-ingested",
                        "data_source",
                        source_id,
                        {"items_seen": result["items_seen"], "items_created": result["items_created"], "items_deduped": result["items_deduped"]},
                        reason="Triggered RSS/Atom Discovery ingestion run",
                    )
            else:
                result = rss_atom.fetch_and_ingest_feed(
                    con,
                    feed_url=feed_url,
                    data_source_id=source_id,
                    feed_kind=feed_kind,
                    publisher_name=publisher_name,
                    default_category=default_category,
                    default_language=default_language,
                    attribution_license=attribution_license,
                    actor_id=user["id"],
                    robots_text=payload.robots_text,
                )
                with db.tx(con):
                    write_audit(
                        con,
                        user["id"],
                        "discovery-source-ingested",
                        "data_source",
                        source_id,
                        {"items_seen": result["items_seen"], "items_created": result["items_created"], "items_deduped": result["items_deduped"]},
                        reason="Triggered RSS/Atom Discovery ingestion run",
                    )
        except rss_atom.RssAtomError as exc:
            err_now = time.time()
            def _record_rss_err(c):
                c.execute(
                    "UPDATE data_sources SET health='error', last_error=?, updated=? WHERE id=?",
                    (str(exc)[:500], err_now, source_id),
                )
                c.execute(
                    "INSERT INTO sync_runs "
                    "(source_id, job_type, started, ended, outcome, http_status, requests_used, error) "
                    "VALUES (?, 'operator-rss-ingest', ?, ?, 'error', 400, 1, ?)",
                    (source_id, started_rss, err_now, str(exc)[:500]),
                )
            db.tx_retry(con, _record_rss_err)
            raise HTTPException(400, str(exc))
        except Exception as exc:
            err_now = time.time()
            err_txt = f"Feed fetch failed: {exc}"[:500]
            def _record_rss_exc(c):
                c.execute(
                    "UPDATE data_sources SET health='error', last_error=?, updated=? WHERE id=?",
                    (err_txt, err_now, source_id),
                )
                c.execute(
                    "INSERT INTO sync_runs "
                    "(source_id, job_type, started, ended, outcome, http_status, requests_used, error) "
                    "VALUES (?, 'operator-rss-ingest', ?, ?, 'error', 502, 1, ?)",
                    (source_id, started_rss, err_now, err_txt),
                )
            db.tx_retry(con, _record_rss_exc)
            raise HTTPException(502, f"Feed fetch failed: {exc}")

        discovery_search.invalidate_discovery_cache("source_ingested")
        return result

    @app.post("/api/admin/v2/discovery/sources/{source_id}/logo")
    def discovery_upload_source_logo(
        source_id: int,
        body: SourceLogoUploadBody,
        user=Depends(admin_roles("cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        row = con.execute(
            "SELECT id, logo_url FROM data_sources WHERE id=? "
            "AND (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%')",
            (source_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Discovery feed source not found")

        encoded = (body.data_base64 or "").strip()
        if encoded.startswith("data:") and "," in encoded:
            encoded = encoded.split(",", 1)[1].strip()
        try:
            raw = base64.b64decode(encoded, validate=True)
        except Exception:
            raise HTTPException(400, "Invalid base64 image payload")

        db_path = getattr(settings, "db_path", None)
        try:
            filename, public_url = discovery_media.save_source_logo(db_path, source_id, raw)
        except discovery_media.MediaValidationError as exc:
            raise HTTPException(400, str(exc))

        old_logo = row["logo_url"] if "logo_url" in row.keys() else None
        now = time.time()
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET logo_url=?, updated=? WHERE id=?",
                (public_url, now, source_id),
            )
            write_audit(
                con,
                user["id"],
                "discovery-source-logo-uploaded",
                "data_source",
                source_id,
                {"filename": filename, "size_bytes": len(raw)},
                reason=body.reason,
            )
        if old_logo and old_logo != public_url:
            discovery_media.delete_local_logo_if_managed(db_path, old_logo)
        discovery_search.invalidate_discovery_cache("source_logo_updated")
        return {
            "ok": True,
            "id": source_id,
            "logo_url": public_url,
            "logo_proxy_url": public_url,
        }

    @app.delete("/api/admin/v2/discovery/sources/{source_id}/logo")
    def discovery_delete_source_logo(
        source_id: int,
        user=Depends(admin_roles("cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        row = con.execute(
            "SELECT id, logo_url FROM data_sources WHERE id=? "
            "AND (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%')",
            (source_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Discovery feed source not found")

        db_path = getattr(settings, "db_path", None)
        old_logo = row["logo_url"] if "logo_url" in row.keys() else None
        now = time.time()
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET logo_url=NULL, updated=? WHERE id=?",
                (now, source_id),
            )
            write_audit(
                con,
                user["id"],
                "discovery-source-logo-deleted",
                "data_source",
                source_id,
                {"previous_logo": str(old_logo or "")[:200]},
                reason="Removed publisher logo",
            )
        discovery_media.delete_local_logo_if_managed(db_path, old_logo)
        discovery_search.invalidate_discovery_cache("source_logo_deleted")
        return {"ok": True, "id": source_id, "logo_url": None, "logo_proxy_url": None}

    @app.post("/api/admin/v2/discovery/media/backfill")
    def discovery_backfill_media(
        body: MediaBackfillBody,
        user=Depends(admin_roles("cap:discovery_review", "cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        result = discovery_media.backfill_missing_media(
            con,
            limit_items=body.limit_items,
            limit_sources=body.limit_sources,
        )
        with db.tx(con):
            write_audit(
                con,
                user["id"],
                "discovery-media-backfill",
                "discovery",
                None,
                {
                    "items_checked": result["items_checked"],
                    "items_updated": result["items_updated"],
                    "sources_updated": result["sources_updated"],
                },
                reason="Backfilled missing article images and publisher logos",
            )
        if result["items_updated"] > 0 or result["sources_updated"] > 0:
            discovery_search.invalidate_discovery_cache("media_backfilled")
        return result

    @app.post("/api/admin/v2/discovery/ingest-preview")
    def discovery_ingest_preview_xml(
        body: DiscoveryFixtureIngestBody,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        """Ingest a verified manual/test XML snapshot cleanly with full provenance (`is_test_data`)."""
        try:
            with db.tx(con):
                result = rss_atom.ingest_feed_bytes(
                    con,
                    raw_bytes=body.xml_payload.encode("utf-8"),
                    feed_url=body.feed_url,
                    data_source_id=None,
                    feed_kind=body.feed_kind,
                    publisher_name=body.publisher_name,
                    default_category=body.default_category,
                    default_language=body.language,
                    attribution_license=body.attribution_license,
                    actor_id=user["id"],
                    is_test_data=bool(body.is_test_data),
                )
                write_audit(
                    con,
                    user["id"],
                    "discovery-snapshot-ingested",
                    "raw_payload",
                    result["raw_payload_id"],
                    {"items_created": result["items_created"], "is_test_data": body.is_test_data},
                    reason="Ingested XML snapshot via Discovery Desk",
                )
        except rss_atom.RssAtomError as exc:
            raise HTTPException(400, str(exc))
        return result

    @app.post("/api/admin/v2/discovery/x/sync-deletes")
    def discovery_x_sync_deletes(
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        """Verify active X posts still exist upstream; mark deleted/suspended posts retracted immediately."""
        budget = float(getattr(settings, "x_monthly_budget_usd", x_api.get_monthly_budget_usd()))
        try:
            res = x_api.sync_deletions(con, budget_usd=budget, actor_id=user["id"])
            with db.tx(con):
                write_audit(
                    con,
                    user["id"],
                    "x-delete-sync-run",
                    "agent_job",
                    res["job_id"],
                    {
                        "checked": res["checked"],
                        "deleted_count": res["deleted_count"],
                        "retracted_cluster_ids": res["retracted_cluster_ids"],
                        "billed_usd": res["billed_usd"],
                    },
                    reason="Ran X upstream deletion and suspension compliance sync",
                )
            if res["deleted_count"] > 0:
                discovery_search.invalidate_discovery_cache("x_deletions_synced")
            return res
        except x_api.XApiError as exc:
            raise HTTPException(exc.status_code, str(exc))

    @app.get("/api/admin/v2/discovery/x/usage")
    def discovery_x_usage(
        limit: int = Query(default=30, ge=1, le=100),
        user=Depends(admin_roles("cap:discovery_read")),
        con=Depends(conn),
    ):
        """Return monthly X API credit usage summary and recent ledger entries (no credentials)."""
        budget = float(getattr(settings, "x_monthly_budget_usd", x_api.get_monthly_budget_usd()))
        summary = x_api.get_monthly_usage_summary(con, budget_usd=budget)
        ledger_rows = con.execute(
            "SELECT id, model_or_endpoint, input_tokens_or_units, estimated_usd, job_id, created_at "
            "FROM ai_usage_ledger WHERE service='x_api' ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
        sync_jobs = con.execute(
            "SELECT id, status, payload_json, error, created_at, updated_at "
            "FROM agent_jobs WHERE job_type='x_sync_deletes' ORDER BY id DESC LIMIT 10"
        ).fetchall()
        return {
            "summary": summary,
            "ai_training_policy": "strictly_excluded",
            "bearer_token_configured": x_api.has_bearer_token(),
            "ledger": [
                {
                    "id": int(r["id"]),
                    "endpoint": r["model_or_endpoint"],
                    "units": int(r["input_tokens_or_units"] or 0),
                    "estimated_usd": float(r["estimated_usd"] or 0.0),
                    "job_id": r["job_id"],
                    "created_at": float(r["created_at"]),
                }
                for r in ledger_rows
            ],
            "recent_delete_syncs": [
                {
                    "id": int(j["id"]),
                    "status": j["status"],
                    "payload_json": j["payload_json"],
                    "error": j["error"],
                    "created_at": float(j["created_at"]),
                    "updated_at": float(j["updated_at"]),
                }
                for j in sync_jobs
            ],
        }

    # --- Stage 5: Story Clustering Refinement, Split & Merge (`cluster_lock=1`) ---

    @app.get("/api/admin/v2/discovery/clusters/{cluster_id}/merge-candidates")
    def discovery_cluster_merge_candidates(
        cluster_id: int,
        limit: int = Query(default=12, ge=1, le=50),
        user=Depends(admin_roles("cap:discovery_read")),
        con=Depends(conn),
    ):
        existing = con.execute("SELECT id FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Story cluster not found")
        candidates = discovery_clustering.get_merge_candidates(con, cluster_id, limit=limit)
        return {"cluster_id": cluster_id, "candidates": candidates}

    @app.post("/api/admin/v2/discovery/clusters/{cluster_id}/split")
    def discovery_cluster_split(
        cluster_id: int,
        body: ClusterSplitBody,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        try:
            with db.tx(con):
                res = discovery_clustering.split_item_to_new_cluster(
                    con,
                    source_cluster_id=cluster_id,
                    content_item_id=body.content_item_id,
                    actor_id=user["id"],
                    title_en=body.title_en,
                    category=body.category,
                    reason=body.reason,
                )
                write_audit(
                    con,
                    user["id"],
                    "discovery-cluster-split",
                    "story_cluster",
                    cluster_id,
                    res,
                    reason=body.reason,
                )
            discovery_search.invalidate_discovery_cache("cluster_split", cluster_id=cluster_id)
            return res
        except ValueError as exc:
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/v2/discovery/clusters/{cluster_id}/merge")
    def discovery_cluster_merge(
        cluster_id: int,
        body: ClusterMergeBody,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        try:
            with db.tx(con):
                res = discovery_clustering.merge_clusters(
                    con,
                    source_cluster_id=cluster_id,
                    target_cluster_id=body.target_cluster_id,
                    actor_id=user["id"],
                    reason=body.reason,
                )
                write_audit(
                    con,
                    user["id"],
                    "discovery-cluster-merged",
                    "story_cluster",
                    cluster_id,
                    res,
                    reason=body.reason,
                )
            discovery_search.invalidate_discovery_cache("cluster_merged", cluster_id=body.target_cluster_id)
            return res
        except ValueError as exc:
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/v2/discovery/items/{item_id}/cluster-lock")
    def discovery_item_cluster_lock(
        item_id: int,
        body: ItemClusterLockBody,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        try:
            with db.tx(con):
                res = discovery_clustering.set_item_cluster_lock(
                    con,
                    content_item_id=item_id,
                    locked=body.locked,
                    actor_id=user["id"],
                    reason=body.reason,
                )
                write_audit(
                    con,
                    user["id"],
                    "discovery-item-cluster-lock",
                    "content_item",
                    item_id,
                    res,
                    reason=body.reason,
                )
            return res
        except ValueError as exc:
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/v2/discovery/clustering/run")
    def discovery_clustering_run(
        body: ClusteringRunBody | None = None,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        reason = body.reason if body else "Manual trigger of deterministic clustering pass"
        with db.tx(con):
            res = discovery_clustering.recluster_unlocked_items(
                con,
                actor_id=user["id"],
                reason=reason,
            )
            write_audit(
                con,
                user["id"],
                "discovery-clustering-run",
                "story_cluster",
                None,
                {"moved_count": res["moved_count"], "locked_skipped": res["locked_skipped"]},
                reason=reason,
            )
        if res["moved_count"] > 0:
            discovery_search.invalidate_discovery_cache("clustering_run")
        return res

    def _sync_clusters_after_item_visibility_change(
        con,
        cluster_ids: set[int],
        *,
        actor_id: int,
        reason: str,
        now: float,
    ) -> tuple[list[int], list[int]]:
        retracted_clusters: list[int] = []
        restored_clusters: list[int] = []
        for cid in sorted(cluster_ids):
            c_row = con.execute("SELECT id, status, published_at FROM story_clusters WHERE id=?", (cid,)).fetchone()
            if not c_row:
                continue
            active_cnt = int(
                con.execute(
                    "SELECT COUNT(*) FROM content_items "
                    "WHERE cluster_id=? AND deleted_upstream=0 AND COALESCE(withdrawn, 0)=0 "
                    "AND status NOT IN ('rejected','retracted')",
                    (cid,),
                ).fetchone()[0]
            )
            if active_cnt == 0:
                if c_row["status"] != "retracted":
                    con.execute(
                        "UPDATE story_clusters SET status='retracted', source_count=0, last_updated_at=? WHERE id=?",
                        (now, cid),
                    )
                    con.execute(
                        "INSERT INTO content_revisions "
                        "(target_type, target_id, action, actor_type, actor_id, before_json, after_json, reason, created_at) "
                        "VALUES ('cluster', ?, 'retract', 'human', ?, ?, ?, ?, ?)",
                        (
                            cid,
                            actor_id,
                            json.dumps({"status": c_row["status"]}),
                            json.dumps({"status": "retracted"}),
                            reason[:400],
                            now,
                        ),
                    )
                    retracted_clusters.append(cid)
            else:
                new_status = c_row["status"]
                if c_row["status"] == "retracted":
                    new_status = "published" if c_row["published_at"] is not None else "in_review"
                    con.execute(
                        "INSERT INTO content_revisions "
                        "(target_type, target_id, action, actor_type, actor_id, before_json, after_json, reason, created_at) "
                        "VALUES ('cluster', ?, ?, 'human', ?, ?, ?, ?, ?)",
                        (
                            cid,
                            "approve" if new_status == "published" else "edit",
                            actor_id,
                            json.dumps({"status": "retracted"}),
                            json.dumps({"status": new_status}),
                            reason[:400],
                            now,
                        ),
                    )
                    restored_clusters.append(cid)
                con.execute(
                    "UPDATE story_clusters SET status=?, source_count=?, last_updated_at=? WHERE id=?",
                    (new_status, active_cnt, now, cid),
                )
        return retracted_clusters, restored_clusters

    @app.post("/api/admin/v2/discovery/items/withdraw")
    def discovery_withdraw_items(
        body: DiscoveryItemsWithdrawBody,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        clean_ids = sorted({int(i) for i in body.item_ids if int(i) > 0})
        if not clean_ids:
            raise HTTPException(400, "At least one valid item_id is required")
        ph = ",".join("?" for _ in clean_ids)
        rows = con.execute(
            f"SELECT id, cluster_id, COALESCE(withdrawn, 0) AS withdrawn FROM content_items WHERE id IN ({ph})",
            tuple(clean_ids),
        ).fetchall()
        if not rows:
            raise HTTPException(404, "No matching content items found")
        now = time.time()
        withdrawn_ids: list[int] = []
        touched_clusters: set[int] = set()
        reason = body.reason.strip()
        with db.tx(con):
            for r in rows:
                iid = int(r["id"])
                if r["cluster_id"] is not None:
                    touched_clusters.add(int(r["cluster_id"]))
                if int(r["withdrawn"] or 0) == 1:
                    continue
                con.execute(
                    "UPDATE content_items SET withdrawn=1, withdrawn_at=? WHERE id=?",
                    (now, iid),
                )
                con.execute(
                    "INSERT INTO content_revisions "
                    "(target_type, target_id, action, actor_type, actor_id, before_json, after_json, reason, created_at) "
                    "VALUES ('content_item', ?, 'retract', 'human', ?, ?, ?, ?, ?)",
                    (
                        iid,
                        user["id"],
                        json.dumps({"withdrawn": 0}),
                        json.dumps({"withdrawn": 1, "withdrawn_at": now}),
                        reason[:400],
                        now,
                    ),
                )
                withdrawn_ids.append(iid)
            retracted_clusters, _ = _sync_clusters_after_item_visibility_change(
                con,
                touched_clusters,
                actor_id=user["id"],
                reason=reason,
                now=now,
            )
            write_audit(
                con,
                user["id"],
                "discovery-items-withdrawn",
                "content_item",
                withdrawn_ids[0] if len(withdrawn_ids) == 1 else None,
                {"item_ids": withdrawn_ids, "retracted_cluster_ids": retracted_clusters},
                reason=reason,
            )
        discovery_search.invalidate_discovery_cache("items_withdrawn")
        return {
            "ok": True,
            "withdrawn_item_ids": withdrawn_ids,
            "retracted_cluster_ids": retracted_clusters,
        }

    @app.post("/api/admin/v2/discovery/items/restore")
    def discovery_restore_items(
        body: DiscoveryItemsWithdrawBody,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        clean_ids = sorted({int(i) for i in body.item_ids if int(i) > 0})
        if not clean_ids:
            raise HTTPException(400, "At least one valid item_id is required")
        ph = ",".join("?" for _ in clean_ids)
        rows = con.execute(
            f"SELECT id, cluster_id, COALESCE(withdrawn, 0) AS withdrawn FROM content_items WHERE id IN ({ph})",
            tuple(clean_ids),
        ).fetchall()
        if not rows:
            raise HTTPException(404, "No matching content items found")
        now = time.time()
        restored_ids: list[int] = []
        touched_clusters: set[int] = set()
        reason = body.reason.strip()
        with db.tx(con):
            for r in rows:
                iid = int(r["id"])
                if r["cluster_id"] is not None:
                    touched_clusters.add(int(r["cluster_id"]))
                if int(r["withdrawn"] or 0) == 0:
                    continue
                con.execute(
                    "UPDATE content_items SET withdrawn=0, withdrawn_at=NULL WHERE id=?",
                    (iid,),
                )
                con.execute(
                    "INSERT INTO content_revisions "
                    "(target_type, target_id, action, actor_type, actor_id, before_json, after_json, reason, created_at) "
                    "VALUES ('content_item', ?, 'edit', 'human', ?, ?, ?, ?, ?)",
                    (
                        iid,
                        user["id"],
                        json.dumps({"withdrawn": 1}),
                        json.dumps({"withdrawn": 0}),
                        reason[:400],
                        now,
                    ),
                )
                restored_ids.append(iid)
            _, restored_clusters = _sync_clusters_after_item_visibility_change(
                con,
                touched_clusters,
                actor_id=user["id"],
                reason=reason,
                now=now,
            )
            write_audit(
                con,
                user["id"],
                "discovery-items-restored",
                "content_item",
                restored_ids[0] if len(restored_ids) == 1 else None,
                {"item_ids": restored_ids, "restored_cluster_ids": restored_clusters},
                reason=reason,
            )
        restored_cluster_details: list[dict[str, Any]] = []
        if restored_clusters:
            cph = ",".join("?" for _ in restored_clusters)
            for crow in con.execute(
                f"SELECT id, status FROM story_clusters WHERE id IN ({cph}) ORDER BY id ASC",
                tuple(restored_clusters),
            ).fetchall():
                st = str(crow["status"] or "")
                bucket = (
                    "Approved"
                    if st == "published"
                    else ("Needs Review" if st == "in_review" else st.replace("_", " ").title())
                )
                restored_cluster_details.append({"id": int(crow["id"]), "status": st, "bucket": bucket})
        discovery_search.invalidate_discovery_cache("items_restored")
        return {
            "ok": True,
            "restored_item_ids": restored_ids,
            "restored_cluster_ids": restored_clusters,
            "restored_clusters": restored_cluster_details,
        }

    # --- Stage 7: Easy Pluggable AI / LLM Configuration & Editorial Assistance ---

    @app.get("/api/admin/v2/discovery/ai/config")
    def discovery_ai_config_get(
        user=Depends(admin_roles("cap:discovery_read")),
        con=Depends(conn),
    ):
        posture = ai_pipeline.get_public_ai_posture(con, settings.connector_secret_key)
        usage_rows = con.execute(
            "SELECT id, service, model_or_endpoint, input_tokens_or_units, output_tokens, "
            "estimated_usd, job_id, created_at FROM ai_usage_ledger WHERE service != 'x_api' "
            "ORDER BY id DESC LIMIT 20"
        ).fetchall()
        job_rows = con.execute(
            "SELECT id, job_type, payload_json, status, attempts, error, provider, model_version, "
            "created_at, updated_at FROM agent_jobs WHERE job_type IN ('process','link_suggest','conflict_check','cluster') "
            "ORDER BY id DESC LIMIT 15"
        ).fetchall()
        return {
            "config": posture,
            "providers": ai_pipeline.PROVIDER_CATALOG,
            "recent_usage": [dict(r) for r in usage_rows],
            "recent_jobs": [dict(j) for j in job_rows],
            "latest_benchmark": ai_pipeline.load_latest_benchmark(con),
        }

    @app.put("/api/admin/v2/discovery/ai/config")
    def discovery_ai_config_save(
        body: AiProviderConfigBody,
        user=Depends(admin_roles("cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        try:
            with db.tx(con):
                ai_pipeline.save_stored_config(
                    con,
                    secret_key=settings.connector_secret_key,
                    provider=body.provider,
                    model=body.model,
                    base_url=body.base_url,
                    api_key=body.api_key,
                    clear_api_key=body.clear_api_key,
                    enabled=body.enabled,
                    monthly_cap_usd=body.monthly_cap_usd,
                    actor_id=user["id"],
                )
                posture = ai_pipeline.get_public_ai_posture(con, settings.connector_secret_key)
                write_audit(
                    con,
                    user["id"],
                    "discovery-ai-config-updated",
                    "ai_config",
                    None,
                    {
                        "provider": posture["provider"],
                        "model": posture["model"],
                        "enabled": posture["configured_enabled"],
                        "monthly_cap_usd": posture["monthly_cap_usd"],
                        "has_api_key": posture["has_api_key"],
                    },
                    reason="Updated Discovery AI provider and model settings",
                )
        except ai_pipeline.AiPipelineError as exc:
            raise HTTPException(exc.status_code, str(exc))
        discovery_search.invalidate_discovery_cache("ai_config_updated")
        return {"ok": True, "config": posture}

    @app.post("/api/admin/v2/discovery/ai/test")
    def discovery_ai_config_test(
        body: AiProviderTestBody | None = None,
        user=Depends(admin_roles("cap:discovery_allowlist_write")),
        con=Depends(conn),
    ):
        runtime = ai_pipeline.get_effective_runtime_config(con, settings.connector_secret_key)
        prov = (body.provider if body and body.provider else runtime.get("provider")) or "nvidia"
        spec = ai_pipeline.PROVIDERS_BY_ID.get(prov)
        model = (
            (body.model or "").strip() if body and body.model else ""
        ) or str(runtime.get("model") or (spec["default_models"][0]["id"] if spec else ""))
        base_url = (
            (body.base_url or "").strip() if body and body.base_url else ""
        ) or str(runtime.get("base_url") or (spec["default_base_url"] if spec else ""))
        api_key = (
            (body.api_key or "").strip() if body and body.api_key else ""
        )
        if not api_key:
            # Fall back cleanly to saved/env key only when testing matching provider or unspecified override
            if runtime.get("api_key") and (not body or not body.provider or body.provider == runtime.get("provider")):
                api_key = str(runtime["api_key"])
            else:
                api_key = ai_pipeline.resolve_env_api_key(prov)
        if not api_key:
            raise HTTPException(400, "Paste an API key first (or configure one in server environment) to test")

        try:
            return ai_pipeline.test_provider_connection(
                provider=prov,
                model=model,
                base_url=base_url,
                api_key=api_key,
                con=con,
            )
        except ai_pipeline.AiPipelineError as exc:
            raise HTTPException(exc.status_code, str(exc))
        except Exception as exc:
            raise HTTPException(
                502,
                ai_pipeline.redact_secret_text(f"Connection test failed: {exc}", api_key),
            )

    def _enqueue_cluster_ai_task(con, user, cluster_id: int, job_type: str, audit_action: str):
        try:
            cfg = ai_pipeline._require_active_config(con, settings.connector_secret_key)
        except ai_pipeline.AiPipelineError as exc:
            raise HTTPException(exc.status_code, str(exc))
        cluster = con.execute("SELECT id FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
        if not cluster:
            raise HTTPException(404, "Story cluster not found")
        eligible, _excluded_x = ai_pipeline._eligible_cluster_items(con, cluster_id)
        if not eligible:
            raise HTTPException(
                400,
                "No AI-eligible source items in cluster (X posts are strictly excluded from AI processing)",
            )
        with db.tx(con):
            job_res = ai_pipeline.enqueue_cluster_ai_job(
                con,
                job_type=job_type,
                cluster_id=cluster_id,
                actor_id=user["id"],
                provider=cfg["provider"],
                model_version=cfg["model"],
            )
            if not job_res["deduplicated"]:
                write_audit(
                    con,
                    user["id"],
                    audit_action,
                    "story_cluster",
                    cluster_id,
                    {
                        "job_id": job_res["job_id"],
                        "job_type": job_type,
                        "provider": cfg["provider"],
                        "model": cfg["model"],
                    },
                    reason=f"Queued background {job_type} job #{job_res['job_id']} via {cfg['provider']}/{cfg['model']}",
                )
        return JSONResponse(status_code=202, content=job_res)

    @app.post("/api/admin/v2/discovery/clusters/{cluster_id}/ai-draft", status_code=202)
    def discovery_ai_draft_cluster(
        cluster_id: int,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        return _enqueue_cluster_ai_task(con, user, cluster_id, "process", "discovery-ai-draft-queued")

    @app.post("/api/admin/v2/discovery/clusters/{cluster_id}/ai-conflict-check", status_code=202)
    def discovery_ai_conflict_check(
        cluster_id: int,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        return _enqueue_cluster_ai_task(con, user, cluster_id, "conflict_check", "discovery-ai-conflict-queued")

    @app.get("/api/admin/v2/discovery/clusters/{cluster_id}/ai-jobs")
    def discovery_cluster_ai_jobs(
        cluster_id: int,
        limit: int = Query(default=10, ge=1, le=50),
        user=Depends(admin_roles("cap:discovery_read")),
        con=Depends(conn),
    ):
        cluster = con.execute("SELECT id FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
        if not cluster:
            raise HTTPException(404, "Story cluster not found")
        return {
            "cluster_id": cluster_id,
            "jobs": ai_pipeline.get_cluster_ai_jobs(con, cluster_id, limit=limit),
        }

    @app.post("/api/admin/v2/discovery/ai/benchmark-rw")
    def discovery_ai_benchmark_rw(
        body: AiBenchmarkBody | None = None,
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        limit = body.limit if body else 50
        try:
            report = ai_pipeline.run_kinyarwanda_benchmark(
                con,
                secret_key=settings.connector_secret_key,
                limit=limit,
                actor_id=user["id"],
            )
            with db.tx(con):
                write_audit(
                    con,
                    user["id"],
                    "discovery-ai-rw-benchmark",
                    "ai_config",
                    None,
                    {
                        "provider": report["provider"],
                        "model": report["model"],
                        "items_evaluated": report["items_evaluated"],
                        "pass_rate_pct": report["pass_rate_pct"],
                        "estimated_usd": report["estimated_usd"],
                    },
                    reason=f"Evaluated Kinyarwanda output quality on {report['items_evaluated']} ingested items",
                )
        except ai_pipeline.AiPipelineError as exc:
            raise HTTPException(exc.status_code, str(exc))
        return report

    @app.post("/api/admin/v2/discovery/ai/worker-run")
    def discovery_ai_worker_run(
        user=Depends(admin_roles("cap:discovery_review")),
        con=Depends(conn),
    ):
        res = ai_pipeline.process_pending_agent_jobs(
            con,
            secret_key=settings.connector_secret_key,
            max_jobs=10,
        )
        if res.get("processed", 0) > 0:
            discovery_search.invalidate_discovery_cache("ai_worker_run")
        return res


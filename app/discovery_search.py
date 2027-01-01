"""Stage 6: Unified Full-Text Search (SQLite FTS5 / PostgreSQL tsvector + pg_trgm),
Neutral Ranking, Greedy Diversity Pass, Feed Caching & Live Stream Invalidation.

Strict invariants:
- Ranking (`For You`) uses ONLY: Freshness + Followed Topics/Entities + Source Variety.
  ZERO betting volume, trade counts, open interest, odds moves, or conversion signals.
- Greedy Diversity Pass enforces at most `MAX_CONSECUTIVE = 2` consecutive cards from the
  same category, lead publisher, or cluster ID.
- User search queries are strictly tokenized and quoted before hitting FTS5 `MATCH`, so
  arbitrary punctuation or FTS operators (`OR`, `NOT`, `NEAR`, `*`, `:`, quotes) can
  never raise syntax errors or inject operators.
- Only `status='published'`, non-merged clusters, and non-deleted items (`deleted_upstream=0`)
  are returned to readers.
"""
from __future__ import annotations

import base64
import hashlib
import json
import math
import re
import time
from typing import Any

from . import cache as cache_mod

RANKING_POLICY = "neutral_freshness_follows_variety"
DIVERSITY_MAX_CONSECUTIVE = 2
FEED_CACHE_TTL_SECONDS = 90
CACHE_VERSION_KEY = "discovery:feed:version"
CACHE_CHANNEL = "discovery:updates"

_FTS_OPERATORS = frozenset({"and", "or", "not", "near"})
_TOKEN_RE = re.compile(r"[^\W_]+", re.UNICODE)


def is_postgres(con: Any) -> bool:
    cls = con.__class__
    return cls.__name__ == "PostgresConnectionAdapter" or "pg" in cls.__module__


def search_engine_name(con: Any) -> str:
    return "tsvector" if is_postgres(con) else "fts5"


def encode_cursor(offset: int) -> str:
    safe_offset = max(0, int(offset))
    raw = json.dumps({"o": safe_offset}, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_cursor(cursor: str | None) -> int:
    if not cursor:
        return 0
    cleaned = cursor.strip()
    if not cleaned or len(cleaned) > 128:
        return 0
    pad = "=" * (-len(cleaned) % 4)
    try:
        data = json.loads(base64.urlsafe_b64decode((cleaned + pad).encode("ascii")).decode("utf-8"))
        val = int(data.get("o", 0))
        return val if val >= 0 else 0
    except Exception:
        return 0


def tokenize_query(raw_q: str, *, max_tokens: int = 8) -> list[str]:
    """Extract safe alphanumeric Unicode search tokens without FTS operators."""
    tokens: list[str] = []
    seen: set[str] = set()
    for tok in _TOKEN_RE.findall((raw_q or "").lower()):
        if not tok or tok in _FTS_OPERATORS:
            continue
        if tok not in seen:
            seen.add(tok)
            tokens.append(tok[:48])
        if len(tokens) >= max_tokens:
            break
    return tokens


def build_fts5_query(raw_q: str, *, mode: str = "and") -> str:
    """Build a strictly sanitized FTS5 prefix MATCH expression from raw user text."""
    tokens = tokenize_query(raw_q)
    if not tokens:
        return ""
    parts = [f'"{tok}"*' for tok in tokens]
    joiner = " OR " if mode == "or" else " "
    return joiner.join(parts)


def _trigrams(text: str) -> set[str]:
    norm = re.sub(r"\s+", " ", (text or "").lower()).strip()
    if not norm:
        return set()
    padded = f"  {norm} "
    return {padded[i : i + 3] for i in range(max(1, len(padded) - 2))}


def trigram_similarity(a: str, b: str) -> float:
    ta = _trigrams(a)
    tb = _trigrams(b)
    if not ta or not tb:
        return 0.0
    union = len(ta | tb)
    return (len(ta & tb) / union) if union > 0 else 0.0


def best_word_similarity(query_tokens: list[str], text: str) -> float:
    """Typo-tolerance score comparing query tokens against target text trigrams."""
    if not query_tokens or not text:
        return 0.0
    words = tokenize_query(text, max_tokens=40)
    if not words:
        return 0.0
    scores: list[float] = []
    for qt in query_tokens:
        if len(qt) < 3:
            scores.append(1.0 if any(w.startswith(qt) for w in words) else 0.0)
            continue
        best = max((trigram_similarity(qt, w) for w in words), default=0.0)
        if any(qt in w or w in qt for w in words):
            best = max(best, 0.72)
        scores.append(best)
    return sum(scores) / len(scores)


def _safe_fts_available(con: Any, table: str) -> bool:
    try:
        row = con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name=? LIMIT 1",
            (table,),
        ).fetchone()
        return row is not None
    except Exception:
        return False


def search_cluster_ids(
    con: Any,
    raw_q: str,
    *,
    category: str = "",
    limit: int = 80,
) -> list[int]:
    """Return relevance-ordered published, non-merged `story_clusters.id` values."""
    clean_q = (raw_q or "").strip()
    if not clean_q:
        return []
    clean_cat = (category or "").strip()
    has_cat = bool(clean_cat and clean_cat.lower() != "all")
    tokens = tokenize_query(clean_q)
    if not tokens:
        return []

    if is_postgres(con):
        return _search_cluster_ids_postgres(con, clean_q, tokens, clean_cat if has_cat else None, limit)
    return _search_cluster_ids_sqlite(con, clean_q, tokens, clean_cat if has_cat else None, limit)


def _search_cluster_ids_sqlite(
    con: Any,
    clean_q: str,
    tokens: list[str],
    category: str | None,
    limit: int,
) -> list[int]:
    scored: dict[int, float] = {}
    has_sc_fts = _safe_fts_available(con, "story_clusters_fts")
    has_ci_fts = _safe_fts_available(con, "content_items_fts")

    def _run_fts(match_expr: str, weight: float) -> None:
        if not match_expr:
            return
        if has_sc_fts:
            cat_sql = " AND LOWER(sc.category)=LOWER(?)" if category else ""
            params: list[Any] = [match_expr]
            if category:
                params.append(category)
            params.append(limit)
            try:
                rows = con.execute(
                    "SELECT sc.id, bm25(story_clusters_fts, 4.0, 3.0, 3.0, 1.5, 1.0, 1.0, 2.0) AS rank "
                    "FROM story_clusters_fts "
                    "JOIN story_clusters sc ON sc.id = story_clusters_fts.rowid "
                    f"WHERE story_clusters_fts MATCH ? AND sc.status='published' AND sc.merged_into_cluster_id IS NULL{cat_sql} "
                    "ORDER BY rank ASC LIMIT ?",
                    tuple(params),
                ).fetchall()
                for r in rows:
                    cid = int(r["id"])
                    # bm25 returns more negative values for stronger matches
                    boost = weight * (1.0 + max(0.0, -float(r["rank"] or 0.0)))
                    scored[cid] = max(scored.get(cid, 0.0), boost)
            except Exception:
                pass

        if has_ci_fts:
            cat_sql = " AND LOWER(sc.category)=LOWER(?)" if category else ""
            params = [match_expr]
            if category:
                params.append(category)
            params.append(limit)
            try:
                rows = con.execute(
                    "SELECT sc.id, bm25(content_items_fts, 3.0, 1.5, 2.5, 1.0) AS rank "
                    "FROM content_items_fts "
                    "JOIN content_items ci ON ci.id = content_items_fts.rowid "
                    "JOIN story_clusters sc ON sc.id = ci.cluster_id "
                    f"WHERE content_items_fts MATCH ? AND ci.deleted_upstream=0 AND COALESCE(ci.withdrawn, 0)=0 AND sc.status='published' AND sc.merged_into_cluster_id IS NULL{cat_sql} "
                    "ORDER BY rank ASC LIMIT ?",
                    tuple(params),
                ).fetchall()
                for r in rows:
                    cid = int(r["id"])
                    boost = weight * 0.85 * (1.0 + max(0.0, -float(r["rank"] or 0.0)))
                    scored[cid] = max(scored.get(cid, 0.0), boost)
            except Exception:
                pass

    # Pass 1: Strict AND prefix match via FTS5
    _run_fts(build_fts5_query(clean_q, mode="and"), weight=10.0)

    # Pass 2: Entity alias exact/substring match (e.g. "BOK" -> "BK Group", "CBR" -> BNR)
    like_pat = f"%{clean_q.lower()}%"
    try:
        cat_sql = " AND LOWER(sc.category)=LOWER(?)" if category else ""
        alias_params: list[Any] = [like_pat]
        if category:
            alias_params.append(category)
        alias_params.append(limit)
        ent_rows = con.execute(
            "SELECT DISTINCT sc.id "
            "FROM content_links cl "
            "JOIN entity_aliases ea ON ea.entity_id = cl.target_id "
            "JOIN story_clusters sc ON sc.id = cl.source_id "
            "WHERE cl.source_type='cluster' AND cl.target_type='entity' "
            "AND LOWER(ea.alias) LIKE ? AND sc.status='published' "
            f"AND sc.merged_into_cluster_id IS NULL{cat_sql} LIMIT ?",
            tuple(alias_params),
        ).fetchall()
        for r in ent_rows:
            cid = int(r["id"])
            scored[cid] = max(scored.get(cid, 0.0), 8.0)
    except Exception:
        pass

    # Pass 3: Broad OR prefix match when AND yields fewer than 3 hits
    if len(scored) < 3 and len(tokens) > 1:
        _run_fts(build_fts5_query(clean_q, mode="or"), weight=4.0)

    # Pass 4: Trigram typo-tolerance fallback when FTS returns no hits
    if not scored:
        cat_sql = " AND LOWER(category)=LOWER(?)" if category else ""
        fb_params: list[Any] = [category] if category else []
        fb_rows = con.execute(
            "SELECT id, title_en, title_fr, title_rw, summary_en, category "
            f"FROM story_clusters WHERE status='published' AND merged_into_cluster_id IS NULL{cat_sql} "
            "ORDER BY published_at DESC, id DESC LIMIT 120",
            tuple(fb_params),
        ).fetchall()
        for r in fb_rows:
            hay = " ".join([
                r["title_en"] or "",
                r["title_fr"] or "",
                r["title_rw"] or "",
                r["summary_en"] or "",
                r["category"] or "",
            ])
            sim = best_word_similarity(tokens, hay)
            if sim >= 0.34 or clean_q.lower() in hay.lower():
                cid = int(r["id"])
                scored[cid] = max(scored.get(cid, 0.0), 2.0 + sim)

    ordered = sorted(scored.items(), key=lambda kv: (kv[1], kv[0]), reverse=True)
    return [cid for cid, _ in ordered[:limit]]


def _search_cluster_ids_postgres(
    con: Any,
    clean_q: str,
    tokens: list[str],
    category: str | None,
    limit: int,
) -> list[int]:
    scored: dict[int, float] = {}
    cat_sql = " AND LOWER(sc.category)=LOWER(?)" if category else ""
    base_params: list[Any] = [clean_q, clean_q]
    if category:
        base_params.append(category)
    base_params.append(limit)
    rows = con.execute(
        "SELECT sc.id, ts_rank_cd("
        "  to_tsvector('simple', coalesce(sc.title_en,'') || ' ' || coalesce(sc.title_fr,'') || ' ' || "
        "    coalesce(sc.title_rw,'') || ' ' || coalesce(sc.summary_en,'') || ' ' || "
        "    coalesce(sc.summary_fr,'') || ' ' || coalesce(sc.summary_rw,'') || ' ' || coalesce(sc.category,'')), "
        "  plainto_tsquery('simple', ?)"
        ") AS rank "
        "FROM story_clusters sc "
        "WHERE sc.status='published' AND sc.merged_into_cluster_id IS NULL "
        "AND to_tsvector('simple', coalesce(sc.title_en,'') || ' ' || coalesce(sc.title_fr,'') || ' ' || "
        "  coalesce(sc.title_rw,'') || ' ' || coalesce(sc.summary_en,'') || ' ' || "
        "  coalesce(sc.summary_fr,'') || ' ' || coalesce(sc.summary_rw,'') || ' ' || coalesce(sc.category,'')) "
        f"@@ plainto_tsquery('simple', ?){cat_sql} "
        "ORDER BY rank DESC LIMIT ?",
        tuple(base_params),
    ).fetchall()
    for r in rows:
        scored[int(r["id"])] = 10.0 + float(r["rank"] or 0.0)

    # Also match content_items (publisher names, excerpts, X posts, YouTube)
    ci_params: list[Any] = [clean_q, clean_q]
    if category:
        ci_params.append(category)
    ci_params.append(limit)
    ci_rows = con.execute(
        "SELECT DISTINCT sc.id, ts_rank_cd("
        "  to_tsvector('simple', coalesce(ci.title,'') || ' ' || coalesce(ci.excerpt,'') || ' ' || "
        "    coalesce(ci.publisher_name,'') || ' ' || coalesce(ci.attribution_text,'')), "
        "  plainto_tsquery('simple', ?)"
        ") AS rank "
        "FROM content_items ci JOIN story_clusters sc ON sc.id = ci.cluster_id "
        "WHERE ci.deleted_upstream=0 AND COALESCE(ci.withdrawn, 0)=0 AND sc.status='published' AND sc.merged_into_cluster_id IS NULL "
        "AND to_tsvector('simple', coalesce(ci.title,'') || ' ' || coalesce(ci.excerpt,'') || ' ' || "
        "  coalesce(ci.publisher_name,'') || ' ' || coalesce(ci.attribution_text,'')) "
        f"@@ plainto_tsquery('simple', ?){cat_sql} "
        "ORDER BY rank DESC LIMIT ?",
        tuple(ci_params),
    ).fetchall()
    for r in ci_rows:
        cid = int(r["id"])
        scored[cid] = max(scored.get(cid, 0.0), 8.5 + float(r["rank"] or 0.0))

    # Typo tolerance via pg_trgm when full-text finds nothing
    if not scored:
        trgm_params: list[Any] = [clean_q.lower(), clean_q.lower()]
        if category:
            trgm_params.append(category)
        trgm_params.append(limit)
        trgm_rows = con.execute(
            "SELECT sc.id, similarity(lower(coalesce(sc.title_en,'')), ?) AS sim "
            "FROM story_clusters sc "
            "WHERE sc.status='published' AND sc.merged_into_cluster_id IS NULL "
            f"AND similarity(lower(coalesce(sc.title_en,'')), ?) >= 0.25{cat_sql} "
            "ORDER BY sim DESC LIMIT ?",
            tuple(trgm_params),
        ).fetchall()
        for r in trgm_rows:
            scored[int(r["id"])] = 2.0 + float(r["sim"] or 0.0)

    ordered = sorted(scored.items(), key=lambda kv: (kv[1], kv[0]), reverse=True)
    return [cid for cid, _ in ordered[:limit]]


def search_entity_ids(con: Any, raw_q: str, *, limit: int = 10) -> list[int]:
    """Return relevance-ordered active `entities.id` values with FTS5/tsvector + alias + typo tolerance."""
    clean_q = (raw_q or "").strip()
    if not clean_q:
        return []
    tokens = tokenize_query(clean_q)
    if not tokens:
        return []

    scored: dict[int, float] = {}
    if is_postgres(con):
        rows = con.execute(
            "SELECT id, ts_rank_cd("
            "  to_tsvector('simple', coalesce(name_en,'') || ' ' || coalesce(name_fr,'') || ' ' || "
            "    coalesce(name_rw,'') || ' ' || coalesce(slug,'') || ' ' || coalesce(category,'')), "
            "  plainto_tsquery('simple', ?)"
            ") AS rank "
            "FROM entities WHERE status='active' AND "
            "to_tsvector('simple', coalesce(name_en,'') || ' ' || coalesce(name_fr,'') || ' ' || "
            "  coalesce(name_rw,'') || ' ' || coalesce(slug,'') || ' ' || coalesce(category,'')) "
            "@@ plainto_tsquery('simple', ?) "
            "ORDER BY rank DESC LIMIT ?",
            (clean_q, clean_q, limit),
        ).fetchall()
        for r in rows:
            scored[int(r["id"])] = 10.0 + float(r["rank"] or 0.0)
        if not scored:
            trows = con.execute(
                "SELECT id, similarity(lower(coalesce(name_en,'')), ?) AS sim "
                "FROM entities WHERE status='active' AND similarity(lower(coalesce(name_en,'')), ?) >= 0.25 "
                "ORDER BY sim DESC LIMIT ?",
                (clean_q.lower(), clean_q.lower(), limit),
            ).fetchall()
            for r in trows:
                scored[int(r["id"])] = 2.0 + float(r["sim"] or 0.0)
    else:
        if _safe_fts_available(con, "entities_fts"):
            match_expr = build_fts5_query(clean_q, mode="and")
            if match_expr:
                try:
                    rows = con.execute(
                        "SELECT e.id, bm25(entities_fts, 4.0, 3.0, 3.0, 2.0, 1.0) AS rank "
                        "FROM entities_fts JOIN entities e ON e.id = entities_fts.rowid "
                        "WHERE entities_fts MATCH ? AND e.status='active' "
                        "ORDER BY rank ASC LIMIT ?",
                        (match_expr, limit),
                    ).fetchall()
                    for r in rows:
                        eid = int(r["id"])
                        scored[eid] = 10.0 + max(0.0, -float(r["rank"] or 0.0))
                except Exception:
                    pass
        # Always check entity aliases (e.g. BOK, BLR, CBR, RPL)
        like_pat = f"%{clean_q.lower()}%"
        arows = con.execute(
            "SELECT DISTINCT e.id FROM entity_aliases ea JOIN entities e ON e.id = ea.entity_id "
            "WHERE e.status='active' AND LOWER(ea.alias) LIKE ? LIMIT ?",
            (like_pat, limit),
        ).fetchall()
        for r in arows:
            eid = int(r["id"])
            scored[eid] = max(scored.get(eid, 0.0), 8.0)

        if not scored:
            erows = con.execute(
                "SELECT id, name_en, name_fr, name_rw, slug, category FROM entities WHERE status='active' LIMIT 150"
            ).fetchall()
            for r in erows:
                hay = f"{r['name_en']} {r['name_fr']} {r['name_rw']} {r['slug']} {r['category']}"
                sim = best_word_similarity(tokens, hay)
                if sim >= 0.34 or clean_q.lower() in hay.lower():
                    scored[int(r["id"])] = 2.0 + sim

    ordered = sorted(scored.items(), key=lambda kv: (kv[1], kv[0]), reverse=True)
    return [eid for eid, _ in ordered[:limit]]


def compute_neutral_rank_score(cluster: dict[str, Any], *, now: float) -> float:
    """Strictly neutral `For You` score: Freshness + Followed Match + Source Variety.

    NEVER inspects trading volume, bet count, open interest, or price volatility.
    """
    pub_ts = float(cluster.get("published_at") or now)
    age_hours = max(0.0, (float(now) - pub_ts) / 3600.0)
    freshness = math.exp(-age_hours / 36.0)
    follow_bonus = 0.65 if cluster.get("followed_match") else 0.0
    publishers = cluster.get("publishers") or []
    distinct_pubs = len({str(p).strip().lower() for p in publishers if str(p).strip()})
    variety_bonus = min(0.35, max(0, distinct_pubs - 1) * 0.15)
    return freshness + follow_bonus + variety_bonus


def _lead_publisher_key(cluster: dict[str, Any]) -> str:
    pubs = cluster.get("publishers") or []
    if pubs:
        return str(pubs[0]).strip().lower()
    items = cluster.get("items") or []
    if items:
        return str(items[0].get("publisher_name") or "").strip().lower()
    return ""


def apply_diversity_cap(
    items: list[dict[str, Any]],
    *,
    max_consecutive: int = DIVERSITY_MAX_CONSECUTIVE,
) -> list[dict[str, Any]]:
    """Greedy diversity pass ensuring never >`max_consecutive` consecutive cards
    share the same category, lead publisher, or cluster ID.

    Preserves all items: if no candidate satisfies the cap (e.g., all remaining
    stories belong to a single category), the highest-ranked remaining item is placed.
    """
    if len(items) <= max_consecutive or max_consecutive < 1:
        return list(items)

    remaining = list(items)
    result: list[dict[str, Any]] = []
    seen_ids: set[Any] = set()

    while remaining:
        picked_idx: int | None = None
        for idx, cand in enumerate(remaining):
            cid = cand.get("id")
            prev_cid = result[-1].get("id") if result else None
            if cid is not None and prev_cid is not None and cid == prev_cid:
                continue
            cat = str(cand.get("category") or "").strip().lower()
            pub = _lead_publisher_key(cand)

            cat_streak = 0
            if cat:
                for prev in reversed(result[-max_consecutive:]):
                    if str(prev.get("category") or "").strip().lower() == cat:
                        cat_streak += 1
                    else:
                        break

            pub_streak = 0
            if pub:
                for prev in reversed(result[-max_consecutive:]):
                    if _lead_publisher_key(prev) == pub:
                        pub_streak += 1
                    else:
                        break

            if cat_streak < max_consecutive and pub_streak < max_consecutive:
                picked_idx = idx
                break

        if picked_idx is None:
            # Relax publisher cap first, then category cap, so feed stays balanced
            for idx, cand in enumerate(remaining):
                cat = str(cand.get("category") or "").strip().lower()
                cat_streak = 0
                if cat:
                    for prev in reversed(result[-max_consecutive:]):
                        if str(prev.get("category") or "").strip().lower() == cat:
                            cat_streak += 1
                        else:
                            break
                if cat_streak < max_consecutive:
                    picked_idx = idx
                    break

        if picked_idx is None:
            picked_idx = 0

        chosen = remaining.pop(picked_idx)
        cid = chosen.get("id")
        if cid is not None:
            seen_ids.add(cid)
        result.append(chosen)

    return result


def get_feed_cache_version() -> str:
    c = cache_mod.get_cache()
    val = c.get(CACHE_VERSION_KEY)
    if val:
        return val
    initial = str(int(time.time() * 1000))
    c.set(CACHE_VERSION_KEY, initial)
    return initial


def invalidate_discovery_cache(event_type: str = "story_updated", cluster_id: int | None = None) -> str:
    """Bump feed cache version and broadcast update to `/api/discovery/stream` subscribers."""
    c = cache_mod.get_cache()
    version = str(int(time.time() * 1000))
    prev = c.get(CACHE_VERSION_KEY)
    if prev == version:
        version = f"{version}-1"
    c.set(CACHE_VERSION_KEY, version)
    try:
        c.publish(
            CACHE_CHANNEL,
            {
                "event": event_type,
                "version": version,
                "cluster_id": cluster_id,
                "ts": time.time(),
            },
        )
    except Exception:
        pass
    return version


def build_feed_cache_key(
    *,
    version: str,
    tab: str,
    category: str,
    q: str,
    f_ent: set[str],
    f_cat: set[str],
    f_we: set[str],
    limit: int,
    offset: int,
) -> str:
    follow_raw = json.dumps(
        {
            "e": sorted(f_ent),
            "c": sorted(f_cat),
            "w": sorted(f_we),
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    digest = hashlib.sha256(
        f"{version}|{tab}|{category.lower()}|{q.lower()}|{follow_raw}|{limit}|{offset}".encode("utf-8")
    ).hexdigest()[:24]
    return f"discovery:feed:{digest}"


def get_cached_feed(key: str) -> dict[str, Any] | None:
    raw = cache_mod.get_cache().get(key)
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return None


def set_cached_feed(key: str, payload: dict[str, Any], ttl_seconds: int = FEED_CACHE_TTL_SECONDS) -> None:
    try:
        cache_mod.get_cache().set(
            key,
            json.dumps(payload, separators=(",", ":")),
            ttl_seconds=ttl_seconds,
        )
    except Exception:
        pass

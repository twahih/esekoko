"""Stage 5: Deterministic Story Clustering + Manual Split & Merge (`cluster_lock=1`).

Design invariants:
- Zero AI dependency: combines canonical URL/content_hash dedup, stop-word-filtered
  headline Jaccard similarity (EN/FR/RW), overlapping entity IDs, and conflicting
  edition/period guards (`matchweek 16` vs `matchweek 17`, `Q1` vs `Q2`, etc.)
  strictly within a `+/-48h` publication window.
- Human overrides always win: manual Split & Merge set `cluster_lock = 1` on moved
  items so automated re-clustering runs never undo editorial decisions.
- Permalinks stay intact: merging cluster A into cluster B sets
  `story_clusters.merged_into_cluster_id = B` so `/api/discovery/stories/A` redirects.
- Dual SQLite & PostgreSQL compatible (parameterized SQL, standard aggregates).
"""
from __future__ import annotations

import json
import re
import time
from typing import Any

WINDOW_SECONDS = 48 * 3600.0
JACCARD_MATCH_THRESHOLD = 0.45
COMBINED_ENTITY_THRESHOLD = 0.30
STRONG_ENTITY_BONUS = 0.14

_TOKEN_RE = re.compile(r"[a-z0-9]{2,}")
_STOP_WORDS = frozenset({
    # English
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
    "has", "have", "had", "into", "over", "after", "before", "about", "will",
    "would", "could", "should", "new", "says", "said", "set", "more", "than",
    "also", "its", "their", "our", "your", "amid", "out", "off", "all", "can",
    "not", "but", "who", "what", "when", "where", "how", "why", "per", "via",
    # French
    "les", "des", "une", "dans", "pour", "par", "sur", "avec", "est", "sont",
    "plus", "pas", "aux", "qui", "que", "cette", "cet", "ces", "son", "ses",
    # Kinyarwanda common function words
    "mu", "ku", "na", "ya", "wa", "ba", "rya", "bya", "cya", "za", "yo", "no",
    "ari", "kuri", "ngo", "uko", "ibi", "iyo", "abo", "kandi", "cyangwa",
})

# Period / fixture disambiguators that must NOT merge when values conflict
_PERIOD_PATTERNS = (
    re.compile(r"\b(?:matchweek|matchday|week|round|day|stage|leg|game|mw)\s*(\d+)\b", re.I),
    re.compile(r"\bq([1-4])\b", re.I),
    re.compile(r"\b(20\d{2})\b"),
    re.compile(r"\b(january|february|march|april|may|june|july|august|september|october|november|december)\b", re.I),
    re.compile(r"\b(jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b", re.I),
)

_MONTH_NORM = {
    "jan": "january", "feb": "february", "mar": "march", "apr": "april",
    "jun": "june", "jul": "july", "aug": "august", "sep": "september",
    "sept": "september", "oct": "october", "nov": "november", "dec": "december",
}


def headline_tokens(text: str) -> set[str]:
    """Extract normalized non-stopword alphanumeric tokens from EN/FR/RW headlines."""
    return {
        tok
        for tok in _TOKEN_RE.findall((text or "").lower())
        if tok not in _STOP_WORDS and len(tok) >= 2
    }


def extract_period_markers(text: str) -> list[set[str]]:
    """Extract matchweek/quarter/year/month markers to prevent cross-edition false merges."""
    raw = text or ""
    groups: list[set[str]] = []
    for idx, pat in enumerate(_PERIOD_PATTERNS):
        found: set[str] = set()
        for m in pat.finditer(raw):
            val = m.group(1).lower()
            if idx in (3, 4):
                val = _MONTH_NORM.get(val, val)
            found.add(val)
        groups.append(found)
    # Collapse full/abbrev month slots into a single normalized slot
    months = groups[3] | groups[4]
    return [groups[0], groups[1], groups[2], months]


def has_conflicting_period(title_a: str, title_b: str) -> bool:
    """Return True when two headlines explicitly reference different matchweeks/quarters/years/months."""
    ma = extract_period_markers(title_a)
    mb = extract_period_markers(title_b)
    for ga, gb in zip(ma, mb):
        if ga and gb and ga.isdisjoint(gb):
            return True
    return False


def jaccard_similarity(tokens_a: set[str], tokens_b: set[str]) -> float:
    if not tokens_a or not tokens_b:
        return 0.0
    union = len(tokens_a | tokens_b)
    return (len(tokens_a & tokens_b) / union) if union > 0 else 0.0


def _load_alias_patterns(con) -> list[tuple[int, re.Pattern[str]]]:
    rows = con.execute(
        "SELECT DISTINCT entity_id, LOWER(alias) AS alias FROM entity_aliases"
    ).fetchall()
    patterns: list[tuple[int, re.Pattern[str]]] = []
    for row in rows:
        alias = (row["alias"] or "").strip()
        if len(alias) < 3:
            continue
        compiled = re.compile(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])")
        patterns.append((int(row["entity_id"]), compiled))
    return patterns


def _match_entity_ids_with_patterns(
    patterns: list[tuple[int, re.Pattern[str]]],
    text: str,
) -> list[int]:
    lowered = f" {(text or '').lower()} "
    if not lowered.strip() or not patterns:
        return []
    matched: list[int] = []
    seen: set[int] = set()
    for eid, pattern in patterns:
        if eid in seen:
            continue
        if pattern.search(lowered):
            seen.add(eid)
            matched.append(eid)
            if len(matched) >= 6:
                break
    return matched


def match_entity_ids_for_text(con, text: str) -> list[int]:
    """Deterministic word-boundary match against `entity_aliases` (zero AI)."""
    if not (text or "").strip():
        return []
    return _match_entity_ids_with_patterns(_load_alias_patterns(con), text)


def _batch_cluster_entity_ids(con, cluster_ids: list[int]) -> dict[int, set[int]]:
    ids = sorted({int(cid) for cid in cluster_ids})
    if not ids:
        return {}
    result: dict[int, set[int]] = {cid: set() for cid in ids}
    placeholders = ",".join("?" for _ in ids)
    rows = con.execute(
        f"SELECT source_id, target_id FROM content_links "
        f"WHERE source_type='cluster' AND target_type='entity' AND source_id IN ({placeholders})",
        tuple(ids),
    ).fetchall()
    for r in rows:
        result.setdefault(int(r["source_id"]), set()).add(int(r["target_id"]))
    return result


def _cluster_entity_ids(con, cluster_id: int) -> set[int]:
    return _batch_cluster_entity_ids(con, [int(cluster_id)]).get(int(cluster_id), set())


def score_cluster_pair(
    *,
    title_a: str,
    title_b: str,
    category_a: str,
    category_b: str,
    published_a: float,
    published_b: float,
    entities_a: set[int] | None = None,
    entities_b: set[int] | None = None,
    window_seconds: float = WINDOW_SECONDS,
) -> dict[str, Any]:
    """Compute transparent deterministic similarity between two stories."""
    time_diff = abs(float(published_a) - float(published_b))
    tok_a = headline_tokens(title_a)
    tok_b = headline_tokens(title_b)
    jacc = jaccard_similarity(tok_a, tok_b)
    ent_a = set(entities_a or ())
    ent_b = set(entities_b or ())
    shared_ents = sorted(ent_a & ent_b)
    conflict = has_conflicting_period(title_a, title_b)

    same_cat = (category_a or "").strip().lower() == (category_b or "").strip().lower()
    in_window = time_diff <= window_seconds

    bonus = min(0.28, len(shared_ents) * STRONG_ENTITY_BONUS)
    score = round(jacc + bonus, 4)

    reasons: list[str] = []
    if jacc > 0:
        reasons.append(f"jaccard:{jacc:.2f}")
    if shared_ents:
        reasons.append(f"shared_entities:{len(shared_ents)}")
    if conflict:
        reasons.append("period_conflict")
    if not in_window:
        reasons.append("outside_48h")

    matched = False
    if in_window and not conflict and len(tok_a) >= 2 and len(tok_b) >= 2:
        if jacc >= JACCARD_MATCH_THRESHOLD and same_cat:
            matched = True
        elif shared_ents and jacc >= 0.25 and score >= 0.38 and same_cat:
            matched = True
        elif len(shared_ents) >= 2 and jacc >= 0.32 and same_cat:
            matched = True

    return {
        "matched": matched,
        "score": score,
        "jaccard": round(jacc, 4),
        "shared_entity_ids": shared_ents,
        "period_conflict": conflict,
        "in_window": in_window,
        "same_category": same_cat,
        "hours_apart": round(time_diff / 3600.0, 2),
        "reasons": reasons,
    }


def find_best_cluster_match(
    con,
    *,
    title: str,
    category: str,
    published_at: float,
    excerpt: str = "",
    entity_ids: list[int] | set[int] | None = None,
    exclude_cluster_id: int | None = None,
    window_seconds: float = WINDOW_SECONDS,
) -> dict[str, Any] | None:
    """Return best matching active cluster dict `{cluster_id, score, ...}` or None."""
    tokens = headline_tokens(title)
    if len(tokens) < 2:
        return None
    item_ents = set(entity_ids) if entity_ids is not None else set(match_entity_ids_for_text(con, f"{title} {excerpt}"))

    clauses = [
        "merged_into_cluster_id IS NULL",
        "status IN ('draft','in_review','conflict','published')",
        "ABS(first_seen_at - ?) <= ?",
    ]
    args: list[Any] = [float(published_at), float(window_seconds)]
    if exclude_cluster_id is not None:
        clauses.append("id != ?")
        args.append(int(exclude_cluster_id))

    candidates = con.execute(
        f"SELECT id, title_en, category, first_seen_at, status FROM story_clusters "
        f"WHERE {' AND '.join(clauses)} "
        "ORDER BY last_updated_at DESC, id DESC LIMIT 40",
        tuple(args),
    ).fetchall()
    if not candidates:
        return None

    candidate_ids = [int(row["id"]) for row in candidates]
    linked_entities = _batch_cluster_entity_ids(con, candidate_ids)
    alias_patterns: list[tuple[int, re.Pattern[str]]] | None = None
    if any(not linked_entities.get(cid) for cid in candidate_ids):
        alias_patterns = _load_alias_patterns(con)

    best: dict[str, Any] | None = None
    for row in candidates:
        cid = int(row["id"])
        # Skip clusters containing exclusively manually-locked items if they came from a manual split
        c_ents = linked_entities.get(cid) or set()
        if not c_ents and alias_patterns:
            c_ents = set(_match_entity_ids_with_patterns(alias_patterns, row["title_en"] or ""))
        scored = score_cluster_pair(
            title_a=title,
            title_b=row["title_en"] or "",
            category_a=category,
            category_b=row["category"] or "",
            published_a=published_at,
            published_b=float(row["first_seen_at"] or published_at),
            entities_a=item_ents,
            entities_b=c_ents,
            window_seconds=window_seconds,
        )
        if scored["matched"]:
            if best is None or scored["score"] > best["score"]:
                best = {"cluster_id": cid, **scored}
    return best


def _refresh_cluster_stats(con, cluster_id: int, *, now: float) -> None:
    agg = con.execute(
        "SELECT COUNT(*) AS cnt, MIN(published_at) AS min_pub, MAX(published_at) AS max_pub "
        "FROM content_items WHERE cluster_id=? AND deleted_upstream=0",
        (cluster_id,),
    ).fetchone()
    cnt = int(agg["cnt"] or 0) if agg else 0
    if cnt > 0:
        con.execute(
            "UPDATE story_clusters SET source_count=?, first_seen_at=COALESCE(?, first_seen_at), last_updated_at=? WHERE id=?",
            (cnt, agg["min_pub"], now, cluster_id),
        )
    else:
        con.execute(
            "UPDATE story_clusters SET source_count=0, last_updated_at=? WHERE id=?",
            (now, cluster_id),
        )


def _record_rev(
    con,
    *,
    target_type: str,
    target_id: int,
    action: str,
    actor_type: str,
    actor_id: int | None,
    before: Any,
    after: Any,
    reason: str,
    now: float,
) -> None:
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
            now,
        ),
    )


def get_merge_candidates(con, cluster_id: int, *, limit: int = 12) -> list[dict[str, Any]]:
    """Return ranked candidate clusters within +/-7 days for manual Merge dropdown."""
    src = con.execute("SELECT * FROM story_clusters WHERE id=?", (cluster_id,)).fetchone()
    if not src:
        return []
    window = 7 * 24 * 3600.0

    rows = con.execute(
        "SELECT id, category, title_en, status, source_count, first_seen_at, last_updated_at "
        "FROM story_clusters "
        "WHERE id != ? AND merged_into_cluster_id IS NULL "
        "AND status IN ('draft','in_review','conflict','published') "
        "AND ABS(first_seen_at - ?) <= ? "
        "ORDER BY last_updated_at DESC LIMIT 60",
        (cluster_id, float(src["first_seen_at"] or 0.0), window),
    ).fetchall()

    all_ids = [int(cluster_id)] + [int(row["id"]) for row in rows]
    linked_entities = _batch_cluster_entity_ids(con, all_ids)
    need_aliases = any(not linked_entities.get(cid) for cid in all_ids)
    alias_patterns = _load_alias_patterns(con) if need_aliases else []

    src_ents = linked_entities.get(int(cluster_id)) or set()
    if not src_ents and alias_patterns:
        src_ents = set(
            _match_entity_ids_with_patterns(
                alias_patterns,
                f"{src['title_en'] or ''} {src['summary_en'] or ''}",
            )
        )

    ranked: list[dict[str, Any]] = []
    for row in rows:
        cid = int(row["id"])
        c_ents = linked_entities.get(cid) or set()
        if not c_ents and alias_patterns:
            c_ents = set(_match_entity_ids_with_patterns(alias_patterns, row["title_en"] or ""))
        scored = score_cluster_pair(
            title_a=src["title_en"] or "",
            title_b=row["title_en"] or "",
            category_a=src["category"] or "",
            category_b=row["category"] or "",
            published_a=float(src["first_seen_at"] or 0.0),
            published_b=float(row["first_seen_at"] or 0.0),
            entities_a=src_ents,
            entities_b=c_ents,
            window_seconds=window,
        )
        ranked.append({
            "id": cid,
            "category": row["category"],
            "title_en": row["title_en"],
            "status": row["status"],
            "source_count": int(row["source_count"] or 0),
            "score": scored["score"],
            "jaccard": scored["jaccard"],
            "shared_entity_ids": scored["shared_entity_ids"],
            "period_conflict": scored["period_conflict"],
            "hours_apart": scored["hours_apart"],
        })
    ranked.sort(key=lambda r: (r["score"], -r["hours_apart"]), reverse=True)
    return ranked[:limit]


def split_item_to_new_cluster(
    con,
    *,
    source_cluster_id: int,
    content_item_id: int,
    actor_id: int | None,
    title_en: str | None = None,
    category: str | None = None,
    reason: str = "Manual editorial split",
    now: float | None = None,
) -> dict[str, Any]:
    """Split a single content item into a new independent story cluster with `cluster_lock=1`."""
    ts = time.time() if now is None else float(now)
    src = con.execute("SELECT * FROM story_clusters WHERE id=?", (source_cluster_id,)).fetchone()
    if not src:
        raise ValueError("Source story cluster not found")
    if src["merged_into_cluster_id"] is not None:
        raise ValueError("Cannot split a cluster that has already been merged")

    item = con.execute(
        "SELECT * FROM content_items WHERE id=? AND cluster_id=?",
        (content_item_id, source_cluster_id),
    ).fetchone()
    if not item:
        raise ValueError("Content item does not belong to this story cluster")

    total_items = int(
        con.execute("SELECT COUNT(*) FROM content_items WHERE cluster_id=?", (source_cluster_id,)).fetchone()[0]
    )
    if total_items < 2:
        raise ValueError("Cannot split the only item in a cluster; cluster needs at least 2 items")

    new_title = (title_en or item["title"] or src["title_en"] or "Split Story").strip()[:240]
    new_cat = (category or src["category"] or "Economy").strip()[:60]
    excerpt = (item["excerpt"] or "")[:300]
    lang = item["language"] or "en"
    new_status = "in_review"

    new_cluster_id = int(
        con.execute(
            "INSERT INTO story_clusters "
            "(world_event_id, category, title_en, title_fr, title_rw, "
            "summary_en, summary_fr, summary_rw, summary_origin, status, "
            "lead_source_id, source_count, merged_into_cluster_id, "
            "first_seen_at, last_updated_at, published_at, reviewed_by, reviewed_at) "
            "VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, 'editorial', ?, ?, 1, NULL, ?, ?, NULL, ?, ?)",
            (
                new_cat,
                new_title,
                new_title if lang == "fr" else "",
                new_title if lang == "rw" else "",
                excerpt if lang == "en" else "",
                excerpt if lang == "fr" else "",
                excerpt if lang == "rw" else "",
                new_status,
                item["data_source_id"],
                float(item["published_at"] or ts),
                ts,
                actor_id,
                ts,
            ),
        ).lastrowid
    )

    con.execute(
        "UPDATE content_items SET cluster_id=?, cluster_lock=1 WHERE id=?",
        (new_cluster_id, content_item_id),
    )

    # Refresh source cluster title/stats
    _refresh_cluster_stats(con, source_cluster_id, now=ts)

    # Suggest deterministic entity links on the new cluster
    for eid in match_entity_ids_for_text(con, f"{new_title} {excerpt}"):
        con.execute(
            "INSERT INTO content_links "
            "(source_type, source_id, target_type, target_id, link_kind, confidence, origin, "
            "approved_by, approved_at, status, created_at) "
            "VALUES ('cluster', ?, 'entity', ?, 'about', 0.85, 'rule', NULL, NULL, 'suggested', ?)",
            (new_cluster_id, eid, ts),
        )

    _record_rev(
        con,
        target_type="cluster",
        target_id=source_cluster_id,
        action="split",
        actor_type="human" if actor_id else "system",
        actor_id=actor_id,
        before={"item_id": content_item_id, "cluster_id": source_cluster_id},
        after={"item_id": content_item_id, "new_cluster_id": new_cluster_id, "cluster_lock": 1},
        reason=reason,
        now=ts,
    )
    _record_rev(
        con,
        target_type="cluster",
        target_id=new_cluster_id,
        action="split",
        actor_type="human" if actor_id else "system",
        actor_id=actor_id,
        before={"split_from_cluster_id": source_cluster_id},
        after={"item_id": content_item_id, "cluster_lock": 1, "status": new_status},
        reason=reason,
        now=ts,
    )

    return {
        "source_cluster_id": source_cluster_id,
        "new_cluster_id": new_cluster_id,
        "moved_item_id": content_item_id,
        "cluster_lock": 1,
    }


def merge_clusters(
    con,
    *,
    source_cluster_id: int,
    target_cluster_id: int,
    actor_id: int | None,
    reason: str = "Manual editorial merge",
    now: float | None = None,
) -> dict[str, Any]:
    """Merge `source_cluster_id` into `target_cluster_id`, preserving redirects & locking items."""
    ts = time.time() if now is None else float(now)
    if int(source_cluster_id) == int(target_cluster_id):
        raise ValueError("Cannot merge a story cluster into itself")

    src = con.execute("SELECT * FROM story_clusters WHERE id=?", (source_cluster_id,)).fetchone()
    if not src:
        raise ValueError("Source story cluster not found")
    tgt = con.execute("SELECT * FROM story_clusters WHERE id=?", (target_cluster_id,)).fetchone()
    if not tgt:
        raise ValueError("Target story cluster not found")
    if src["merged_into_cluster_id"] is not None:
        raise ValueError(f"Source cluster is already merged into cluster #{src['merged_into_cluster_id']}")
    if tgt["merged_into_cluster_id"] is not None:
        raise ValueError(f"Target cluster is already merged into cluster #{tgt['merged_into_cluster_id']}")

    item_rows = con.execute(
        "SELECT id FROM content_items WHERE cluster_id=?",
        (source_cluster_id,),
    ).fetchall()
    moved_item_ids = [int(r["id"]) for r in item_rows]

    con.execute(
        "UPDATE content_items SET cluster_id=?, cluster_lock=1 WHERE cluster_id=?",
        (target_cluster_id, source_cluster_id),
    )

    # Preserve non-duplicate soft links on the target cluster.
    # CRITICAL: Never carry over approved market/event prediction_card links automatically
    # during cluster merge — a merge between related stories must not silently attach
    # another story's match/market question without fresh human editorial approval.
    src_links = con.execute(
        "SELECT * FROM content_links WHERE source_type='cluster' AND source_id=?",
        (source_cluster_id,),
    ).fetchall()
    links_moved = 0
    for ln in src_links:
        if ln["target_type"] in ("market", "event"):
            continue
        dup = con.execute(
            "SELECT id FROM content_links "
            "WHERE source_type='cluster' AND source_id=? AND target_type=? AND target_id=? LIMIT 1",
            (target_cluster_id, ln["target_type"], ln["target_id"]),
        ).fetchone()
        if not dup:
            con.execute(
                "INSERT INTO content_links "
                "(source_type, source_id, target_type, target_id, link_kind, confidence, origin, "
                "approved_by, approved_at, status, created_at) "
                "VALUES ('cluster', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    target_cluster_id,
                    ln["target_type"],
                    ln["target_id"],
                    ln["link_kind"],
                    ln["confidence"],
                    ln["origin"],
                    ln["approved_by"],
                    ln["approved_at"],
                    ln["status"],
                    ts,
                ),
            )
            links_moved += 1

    # Redirect source cluster cleanly for permalinks & public reader API
    con.execute(
        "UPDATE story_clusters SET merged_into_cluster_id=?, status='retracted', source_count=0, last_updated_at=? WHERE id=?",
        (target_cluster_id, ts, source_cluster_id),
    )
    _refresh_cluster_stats(con, target_cluster_id, now=ts)

    _record_rev(
        con,
        target_type="cluster",
        target_id=source_cluster_id,
        action="merge",
        actor_type="human" if actor_id else "system",
        actor_id=actor_id,
        before={"status": src["status"], "item_ids": moved_item_ids},
        after={"merged_into_cluster_id": target_cluster_id, "cluster_lock": 1},
        reason=reason,
        now=ts,
    )
    _record_rev(
        con,
        target_type="cluster",
        target_id=target_cluster_id,
        action="merge",
        actor_type="human" if actor_id else "system",
        actor_id=actor_id,
        before={"source_count": int(tgt["source_count"] or 0)},
        after={"merged_from_cluster_id": source_cluster_id, "moved_item_ids": moved_item_ids, "links_moved": links_moved},
        reason=reason,
        now=ts,
    )

    return {
        "source_cluster_id": source_cluster_id,
        "target_cluster_id": target_cluster_id,
        "moved_item_ids": moved_item_ids,
        "links_moved": links_moved,
        "cluster_lock": 1,
    }


def set_item_cluster_lock(
    con,
    *,
    content_item_id: int,
    locked: bool,
    actor_id: int | None,
    reason: str = "Toggle editorial cluster lock",
    now: float | None = None,
) -> dict[str, Any]:
    ts = time.time() if now is None else float(now)
    item = con.execute("SELECT id, cluster_id, cluster_lock FROM content_items WHERE id=?", (content_item_id,)).fetchone()
    if not item:
        raise ValueError("Content item not found")
    new_val = 1 if locked else 0
    con.execute("UPDATE content_items SET cluster_lock=? WHERE id=?", (new_val, content_item_id))
    if item["cluster_id"] is not None:
        _record_rev(
            con,
            target_type="cluster",
            target_id=int(item["cluster_id"]),
            action="edit",
            actor_type="human" if actor_id else "system",
            actor_id=actor_id,
            before={"item_id": content_item_id, "cluster_lock": int(item["cluster_lock"] or 0)},
            after={"item_id": content_item_id, "cluster_lock": new_val},
            reason=reason,
            now=ts,
        )
    return {"content_item_id": content_item_id, "cluster_id": item["cluster_id"], "cluster_lock": new_val}


def recluster_unlocked_items(
    con,
    *,
    actor_id: int | None = None,
    reason: str = "Automated deterministic clustering pass",
    now: float | None = None,
) -> dict[str, Any]:
    """Re-evaluate ONLY unlocked items (`cluster_lock=0`), never undoing manual splits/merges."""
    ts = time.time() if now is None else float(now)
    rows = con.execute(
        "SELECT ci.id, ci.title, ci.excerpt, ci.published_at, ci.cluster_id, ci.cluster_lock, sc.category, sc.status "
        "FROM content_items ci JOIN story_clusters sc ON sc.id = ci.cluster_id "
        "WHERE ci.deleted_upstream=0 AND sc.merged_into_cluster_id IS NULL "
        "AND sc.status IN ('draft','in_review','conflict','published') "
        "ORDER BY ci.published_at ASC, ci.id ASC"
    ).fetchall()

    locked_skipped = 0
    moved_count = 0
    touched_clusters: set[int] = set()
    moved_pairs: list[dict[str, Any]] = []

    for row in rows:
        if int(row["cluster_lock"] or 0) == 1:
            locked_skipped += 1
            continue
        item_id = int(row["id"])
        curr_cid = int(row["cluster_id"])
        match = find_best_cluster_match(
            con,
            title=row["title"] or "",
            excerpt=row["excerpt"] or "",
            category=row["category"] or "",
            published_at=float(row["published_at"] or ts),
            exclude_cluster_id=curr_cid,
        )
        if not match:
            continue
        target_cid = int(match["cluster_id"])
        # Only move into an older or larger cluster to keep clustering stable & deterministic
        if target_cid > curr_cid:
            continue

        # Never leave a locked-only item orphaned wrongly; only move into valid active cluster
        con.execute("UPDATE content_items SET cluster_id=? WHERE id=? AND cluster_lock=0", (target_cid, item_id))
        touched_clusters.add(curr_cid)
        touched_clusters.add(target_cid)
        moved_count += 1
        moved_pairs.append({"item_id": item_id, "from_cluster_id": curr_cid, "to_cluster_id": target_cid, "score": match["score"]})

        # If source cluster is now empty, mark it merged into target for clean redirect
        rem = int(con.execute("SELECT COUNT(*) FROM content_items WHERE cluster_id=?", (curr_cid,)).fetchone()[0])
        if rem == 0:
            con.execute(
                "UPDATE story_clusters SET merged_into_cluster_id=?, status='retracted', source_count=0, last_updated_at=? WHERE id=?",
                (target_cid, ts, curr_cid),
            )
        _record_rev(
            con,
            target_type="cluster",
            target_id=target_cid,
            action="merge",
            actor_type="human" if actor_id else "system",
            actor_id=actor_id,
            before={"item_id": item_id, "from_cluster_id": curr_cid},
            after={"item_id": item_id, "to_cluster_id": target_cid, "score": match["score"]},
            reason=reason,
            now=ts,
        )

    for cid in touched_clusters:
        _refresh_cluster_stats(con, cid, now=ts)

    return {
        "moved_count": moved_count,
        "locked_skipped": locked_skipped,
        "moved": moved_pairs,
    }

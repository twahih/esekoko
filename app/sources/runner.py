"""Centralized SSRF-safe source execution, vintage observations, and lease helpers."""

import datetime as dt
import json
import logging
import os
import time
from typing import Any, Protocol, runtime_checkable

from .. import connectors, db_core as db

log = logging.getLogger("esekoko.sources")


@runtime_checkable
class SourceConnectorPort(Protocol):
    """Port contract separating network fetch (no DB tx) from persistence (short DB tx)."""

    source_name: str

    def fetch(self, config: dict[str, Any]) -> dict[str, Any]:
        ...

    def persist(self, con: Any, payload: dict[str, Any], *, now: float | None = None) -> dict[str, Any]:
        ...


def acquire_job_lease(
    con,
    job_name: str,
    owner: str,
    *,
    ttl_seconds: float = 120.0,
    now: float | None = None,
) -> bool:
    """Acquire or renew an exclusive DB lease for a named background job."""
    ts = time.time() if now is None else float(now)
    expiry = ts + float(ttl_seconds)
    existing = con.execute(
        "SELECT lease_owner, lease_expiry FROM worker_leases WHERE job_name=?",
        (job_name,),
    ).fetchone()
    if existing and existing["lease_expiry"] > ts and existing["lease_owner"] != owner:
        return False
    cur = con.execute(
        "INSERT INTO worker_leases (job_name, lease_owner, lease_expiry, updated) "
        "VALUES (?, ?, ?, ?) "
        "ON CONFLICT(job_name) DO UPDATE SET "
        "lease_owner=excluded.lease_owner, "
        "lease_expiry=excluded.lease_expiry, "
        "updated=excluded.updated "
        "WHERE worker_leases.lease_expiry<=? OR worker_leases.lease_owner=?",
        (job_name, owner, expiry, ts, ts, owner),
    )
    return cur.rowcount > 0


def release_job_lease(con, job_name: str, owner: str, *, now: float | None = None) -> None:
    ts = time.time() if now is None else float(now)
    con.execute(
        "UPDATE worker_leases SET lease_expiry=0, updated=? "
        "WHERE job_name=? AND lease_owner=?",
        (ts, job_name, owner),
    )


def fetch_url_ssrf_safe(url: str, *, headers: dict[str, str] | None = None, timeout: float = 15.0):
    return connectors.fetch_safe(url, headers=headers, timeout=timeout)


def record_observation(
    con,
    *,
    source: str,
    series_code: str,
    period: str,
    value: Any,
    unit: str | None = None,
    published: float | None = None,
    raw_payload_id: int | None = None,
    source_url: str | None = None,
    retrieved_at: float | None = None,
    actor_id: int | None = None,
) -> dict[str, Any]:
    """Store an official observation while keeping `first_published` immutable.

    If a `first_published` vintage already exists for `(source, series_code, period)`:
      - When `value` is unchanged, returns the existing `first_published` row without modification.
      - When `value` differs, preserves `first_published` untouched, records/updates a
        separate `'revised'` vintage row, and appends an `admin_audit` warning entry.
    """
    now = time.time() if retrieved_at is None else float(retrieved_at)
    text_val = str(value).strip()
    existing = con.execute(
        "SELECT * FROM observations "
        "WHERE source=? AND series_code=? AND period=? AND release_type='first_published' LIMIT 1",
        (source, series_code, period),
    ).fetchone()
    if existing is None:
        obs_id = con.execute(
            "INSERT INTO observations "
            "(series_code, period, value, unit, published, source, updated, "
            "release_type, raw_payload_id, source_url, retrieved_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 'first_published', ?, ?, ?)",
            (series_code, period, text_val, unit, published, source, now,
             raw_payload_id, source_url, now),
        ).lastrowid
        return {
            "id": obs_id,
            "release_type": "first_published",
            "value": text_val,
            "changed": True,
            "revision_detected": False,
        }

    if str(existing["value"]) == text_val:
        return {
            "id": existing["id"],
            "release_type": "first_published",
            "value": existing["value"],
            "changed": False,
            "revision_detected": False,
        }

    revised = con.execute(
        "SELECT * FROM observations "
        "WHERE source=? AND series_code=? AND period=? AND release_type='revised' LIMIT 1",
        (source, series_code, period),
    ).fetchone()
    if revised is None:
        rev_id = con.execute(
            "INSERT INTO observations "
            "(series_code, period, value, unit, published, source, updated, "
            "release_type, raw_payload_id, source_url, retrieved_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 'revised', ?, ?, ?)",
            (series_code, period, text_val, unit, published, source, now,
             raw_payload_id, source_url, now),
        ).lastrowid
    else:
        rev_id = revised["id"]
        con.execute(
            "UPDATE observations SET value=?, unit=?, published=?, updated=?, "
            "raw_payload_id=?, source_url=?, retrieved_at=? WHERE id=?",
            (text_val, unit, published, now, raw_payload_id, source_url, now, rev_id),
        )

    details = {
        "source": source,
        "series_code": series_code,
        "period": period,
        "first_published_id": existing["id"],
        "first_published_value": existing["value"],
        "revised_id": rev_id,
        "revised_value": text_val,
        "source_url": source_url,
    }
    con.execute(
        "INSERT INTO admin_audit (actor_id, action, target_type, target_id, details, created) "
        "VALUES (?, 'observation-revision-detected', 'observation', ?, ?, ?)",
        (actor_id, existing["id"], json.dumps(details, sort_keys=True, separators=(",", ":")), now),
    )
    log.warning("Observation revision detected for %s/%s (%s): %s -> %s",
                source, series_code, period, existing["value"], text_val)
    return {
        "id": rev_id,
        "release_type": "revised",
        "value": text_val,
        "first_published_id": existing["id"],
        "first_published_value": existing["value"],
        "changed": True,
        "revision_detected": True,
    }


def compute_backoff_seconds(base_schedule: int, error_count: int = 1, cap: int = 3600) -> int:
    step = max(60, min(cap, 60 * (2 ** max(0, error_count - 1))))
    return max(int(base_schedule or 60), step) if base_schedule < 60 else min(cap, step)


def run_source_job(
    con,
    source_row,
    job_row,
    *,
    handler,
    secret_key: str,
    owner: str | None = None,
    now: float | None = None,
) -> dict[str, Any]:
    """Execute one scheduled source job with lease locking, daily budget cap, and error backoff."""
    ts = time.time() if now is None else float(now)
    if job_row["backoff_until"] is not None and job_row["backoff_until"] > ts:
        return {"status": "backed_off", "next_run": job_row["backoff_until"]}
    if job_row["next_run"] > ts:
        return {"status": "not_due", "next_run": job_row["next_run"]}
    if job_row["lease_owner"] and (job_row["lease_expiry"] or 0) > ts:
        return {"status": "locked"}

    lease_owner = owner or f"worker-{os.getpid()}"
    today = dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc).strftime("%Y-%m-%d")
    used = source_row["requests_used_today"] if source_row["request_day"] == today else 0
    if used >= source_row["request_limit"]:
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET health='paused', last_error=?, updated=? WHERE id=?",
                ("Request budget exhausted", ts, source_row["id"]),
            )
            con.execute(
                "UPDATE sync_jobs SET next_run=?, lease_owner=NULL, lease_expiry=NULL WHERE id=?",
                (ts + 900, job_row["id"]),
            )
            con.execute(
                "INSERT INTO sync_runs "
                "(source_id, job_type, started, ended, outcome, http_status, requests_used, error) "
                "VALUES (?, ?, ?, ?, 'budget_exhausted', 429, 0, ?)",
                (source_row["id"], f"scheduled-{job_row['job_type']}", ts, ts, "Request budget exhausted"),
            )
        return {"status": "budget_exhausted"}

    with db.tx(con):
        cur = con.execute(
            "UPDATE sync_jobs SET lease_owner=?, lease_expiry=? "
            "WHERE id=? AND (lease_owner IS NULL OR lease_expiry IS NULL OR lease_expiry <= ? OR lease_owner = ?)",
            (lease_owner, ts + 120, job_row["id"], ts, lease_owner),
        )
        if cur.rowcount != 1:
            return {"status": "leased"}

    started = time.time()
    try:
        config = connectors.decrypt_config(source_row["config_encrypted"], secret_key)
        outcome = handler(con, source_row, job_row, config)
        requests_used = int(outcome.get("requests_used", 0))
        records_changed = int(outcome.get("records_changed", 0))
        next_interval = int(outcome.get("next_interval", job_row["schedule_seconds"] or 900))
        finished = time.time()
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET health='healthy', last_success=?, last_error=NULL, "
                "requests_used_today=?, request_day=?, updated=? WHERE id=?",
                (finished, used + requests_used, today, finished, source_row["id"]),
            )
            con.execute(
                "UPDATE sync_jobs SET next_run=?, schedule_seconds=?, backoff_until=NULL, "
                "lease_owner=NULL, lease_expiry=NULL WHERE id=?",
                (finished + next_interval, next_interval, job_row["id"]),
            )
            con.execute(
                "INSERT INTO sync_runs "
                "(source_id, job_type, started, ended, outcome, http_status, requests_used, records_changed) "
                "VALUES (?, ?, ?, ?, 'success', ?, ?, ?)",
                (source_row["id"], f"scheduled-{job_row['job_type']}", started, finished,
                 outcome.get("http_status", 200), requests_used, records_changed),
            )
        return {"status": "success", "requests_used": requests_used, "records_changed": records_changed}
    except Exception as exc:
        finished = time.time()
        is_quota = bool(getattr(exc, "is_quota_exhausted", False))
        err_msg = str(exc)[:500]
        if is_quota:
            cooldown = max(3600, int(job_row["schedule_seconds"] or 1800))
            next_at = finished + cooldown
            reqs = int(getattr(exc, "requests_used", 0) or 0)
            def _record_quota(c):
                c.execute(
                    "UPDATE data_sources SET health='paused', last_error=?, updated=? WHERE id=?",
                    (err_msg, finished, source_row["id"]),
                )
                c.execute(
                    "UPDATE sync_jobs SET next_run=?, backoff_until=?, lease_owner=NULL, lease_expiry=NULL WHERE id=?",
                    (next_at, next_at, job_row["id"]),
                )
                c.execute(
                    "INSERT INTO sync_runs "
                    "(source_id, job_type, started, ended, outcome, http_status, requests_used, error) "
                    "VALUES (?, ?, ?, ?, 'budget_exhausted', 429, ?, ?)",
                    (source_row["id"], f"scheduled-{job_row['job_type']}", started, finished, reqs, err_msg),
                )
            db.tx_retry(con, _record_quota)
            return {"status": "budget_exhausted", "error": str(exc), "backoff_until": next_at}

        try:
            prior_errors = con.execute(
                "SELECT COUNT(*) FROM sync_runs WHERE source_id=? AND job_type=? "
                "AND outcome='error' AND ended>=?",
                (source_row["id"], f"scheduled-{job_row['job_type']}", finished - 3600),
            ).fetchone()[0]
        except Exception:
            prior_errors = 0
        backoff = compute_backoff_seconds(job_row["schedule_seconds"] or 60, prior_errors + 1)
        backoff_until = finished + backoff
        def _record_err(c):
            c.execute(
                "UPDATE data_sources SET health='error', last_error=?, updated=? WHERE id=?",
                (err_msg, finished, source_row["id"]),
            )
            c.execute(
                "UPDATE sync_jobs SET next_run=?, backoff_until=?, lease_owner=NULL, lease_expiry=NULL WHERE id=?",
                (backoff_until, backoff_until, job_row["id"]),
            )
            c.execute(
                "INSERT INTO sync_runs "
                "(source_id, job_type, started, ended, outcome, http_status, requests_used, error) "
                "VALUES (?, ?, ?, ?, 'error', NULL, 0, ?)",
                (source_row["id"], f"scheduled-{job_row['job_type']}", started, finished, err_msg),
            )
        db.tx_retry(con, _record_err)
        return {"status": "error", "error": str(exc), "backoff_until": backoff_until}


def ensure_data_source_row(con, source_key: str, *, default_name: str | None = None, enabled: bool = False) -> int:
    """Return existing `data_sources.id` for `source_key`, creating a disabled record if missing."""
    existing = con.execute(
        "SELECT id FROM data_sources WHERE source_key=? ORDER BY id ASC LIMIT 1",
        (source_key,),
    ).fetchone()
    if existing:
        return int(existing["id"])
    from .registry import REGISTRY
    defn = REGISTRY.get(source_key, {})
    name = default_name or defn.get("name") or source_key
    limit = int((defn.get("request_limits") or {}).get("requests_per_day") or 100)
    now = time.time()
    return int(
        con.execute(
            "INSERT INTO data_sources "
            "(source_key,name,enabled,config_encrypted,health,requests_used_today,request_limit,created,updated) "
            "VALUES (?,?,?,'{}','unknown',0,?,?,?)",
            (source_key, name, int(enabled), limit, now, now),
        ).lastrowid
    )


def record_operator_sync_run(
    con,
    *,
    source_key: str,
    job_type: str = "operator-run",
    started: float | None = None,
    outcome: str = "success",
    records_changed: int = 0,
    http_status: int | None = None,
    error: str | None = None,
    requests_used: int = 0,
) -> dict[str, Any]:
    """Record an operator-triggered source run in `sync_runs` and refresh source health."""
    now = time.time()
    ts_start = float(started if started is not None else now)
    source_id = ensure_data_source_row(con, source_key)
    err_text = (error or "")[:500] or None
    run_id = int(
        con.execute(
            "INSERT INTO sync_runs "
            "(source_id, job_type, started, ended, outcome, http_status, requests_used, records_changed, error) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                source_id,
                job_type,
                ts_start,
                now,
                outcome,
                http_status,
                int(requests_used),
                int(records_changed),
                err_text,
            ),
        ).lastrowid
    )
    if outcome == "success":
        con.execute(
            "UPDATE data_sources SET health='healthy', last_success=?, last_error=NULL, updated=? WHERE id=?",
            (now, now, source_id),
        )
    else:
        con.execute(
            "UPDATE data_sources SET health='error', last_error=?, updated=? WHERE id=?",
            (err_text or "Operator run failed", now, source_id),
        )
    return {
        "id": run_id,
        "source_id": source_id,
        "source_key": source_key,
        "job_type": job_type,
        "outcome": outcome,
        "records_changed": int(records_changed),
        "error": err_text,
    }


def prune_sync_runs(
    con,
    *,
    retain_days: int = 14,
    min_keep_per_source: int = 20,
    now: float | None = None,
) -> int:
    """Safely prune old `sync_runs` rows while keeping minimum recent history per source and `raw_payloads` links."""
    ts = time.time() if now is None else float(now)
    cutoff = ts - max(1, int(retain_days)) * 86400.0
    keep_n = max(1, int(min_keep_per_source))
    source_rows = con.execute("SELECT DISTINCT source_id FROM sync_runs").fetchall()
    if not source_rows:
        return 0
    referenced_rows = con.execute(
        "SELECT DISTINCT run_id FROM raw_payloads WHERE run_id IS NOT NULL"
    ).fetchall()
    protected_ids = {int(r[0]) for r in referenced_rows if r[0] is not None}
    deleted = 0
    for srow in source_rows:
        sid = int(srow[0])
        newest_rows = con.execute(
            "SELECT id FROM sync_runs WHERE source_id=? ORDER BY COALESCE(ended, started, id) DESC, id DESC LIMIT ?",
            (sid, keep_n),
        ).fetchall()
        keep_ids = set(protected_ids)
        keep_ids.update(int(r[0]) for r in newest_rows)
        stale_rows = con.execute(
            "SELECT id FROM sync_runs WHERE source_id=? AND COALESCE(ended, started, 0) < ?",
            (sid, cutoff),
        ).fetchall()
        to_delete = [int(r[0]) for r in stale_rows if int(r[0]) not in keep_ids]
        for idx in range(0, len(to_delete), 200):
            chunk = to_delete[idx : idx + 200]
            placeholders = ",".join("?" for _ in chunk)
            cur = con.execute(f"DELETE FROM sync_runs WHERE id IN ({placeholders})", tuple(chunk))
            deleted += int(cur.rowcount or 0)
    return deleted


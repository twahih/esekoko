"""Decoupled background worker for market lifecycle, source polling, connectors, push, and backups.

Can run either:
  1. Standalone: `python -m app.worker` (with `WORKER_EMBEDDED=0` on the API server).
  2. Embedded inside the API lifespan task when `WORKER_EMBEDDED=1` (the default).
"""

import argparse
import asyncio
import json
import logging
import os
import sys
import time
from typing import Callable

from . import ai_pipeline, backups, connectors, db, db_core, lifecycle, push
from .config import Settings
from .platform.outbox import OutboxRelay
from .platform.service_boundaries import steps_for_profile, validate_service_profile
from .sources import runner as source_runner

log = logging.getLogger("esekoko.worker")

WORKER_HEARTBEAT_JOB = "worker_heartbeat"
WORKER_STEP_HEALTH_META_KEY = "worker_step_health"
WORKER_STALE_SECONDS = 15.0


def embedded_enabled(env=None) -> bool:
    src = env if env is not None else os.environ
    raw = str(src.get("WORKER_EMBEDDED", "1")).strip().lower()
    return raw not in ("0", "false", "no", "off")


def acquire_lease(con, job_name: str, owner: str, ttl_seconds: float = 120.0, now: float | None = None) -> bool:
    return source_runner.acquire_job_lease(con, job_name, owner, ttl_seconds=ttl_seconds, now=now)


def release_lease(con, job_name: str, owner: str, now: float | None = None) -> None:
    source_runner.release_job_lease(con, job_name, owner, now=now)


def _load_step_health(con) -> dict[str, dict]:
    row = con.execute("SELECT value FROM meta WHERE key=?", (WORKER_STEP_HEALTH_META_KEY,)).fetchone()
    if not row or not row["value"]:
        return {}
    try:
        parsed = json.loads(str(row["value"]))
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def _save_step_health(con, data: dict[str, dict]) -> None:
    payload = json.dumps(data, sort_keys=True)
    con.execute(
        "INSERT INTO meta (key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (WORKER_STEP_HEALTH_META_KEY, payload),
    )


def record_step_error(con, step_name: str, exc: BaseException | str, *, now: float | None = None) -> None:
    ts = time.time() if now is None else float(now)
    msg = f"{type(exc).__name__}: {exc}" if isinstance(exc, BaseException) else str(exc)
    msg = msg[:500]

    def _update(c):
        state = _load_step_health(c)
        prev = state.get(step_name) if isinstance(state.get(step_name), dict) else {}
        failures = int(prev.get("consecutive_failures") or 0) + 1
        state[step_name] = {
            "last_ok_at": prev.get("last_ok_at"),
            "last_error": msg,
            "last_error_at": ts,
            "consecutive_failures": failures,
        }
        _save_step_health(c, state)

    db.tx_retry(con, _update)


def record_step_success(con, step_name: str, *, now: float | None = None) -> None:
    ts = time.time() if now is None else float(now)
    state = _load_step_health(con)
    prev = state.get(step_name) if isinstance(state.get(step_name), dict) else None
    if prev is not None and int(prev.get("consecutive_failures") or 0) == 0 and not prev.get("last_error"):
        return

    def _update(c):
        cur = _load_step_health(c)
        prev_cur = cur.get(step_name) if isinstance(cur.get(step_name), dict) else {}
        if int(prev_cur.get("consecutive_failures") or 0) == 0 and not prev_cur.get("last_error") and prev_cur.get("last_ok_at") is not None:
            return
        cur[step_name] = {
            "last_ok_at": ts,
            "last_error": None,
            "last_error_at": None,
            "consecutive_failures": 0,
        }
        _save_step_health(c, cur)

    db.tx_retry(con, _update)


def get_worker_health(
    con,
    now: float | None = None,
    *,
    stale_after_seconds: float = WORKER_STALE_SECONDS,
) -> dict:
    """Return live worker heartbeat status and per-step error health for both embedded and standalone modes."""
    ts = time.time() if now is None else float(now)
    emb = embedded_enabled()
    step_health = _load_step_health(con)
    degraded_steps = sorted(
        name
        for name, info in step_health.items()
        if isinstance(info, dict) and int(info.get("consecutive_failures") or 0) > 0
    )
    worker_errors = {
        name: {
            "last_error": step_health[name].get("last_error"),
            "last_error_at": step_health[name].get("last_error_at"),
            "consecutive_failures": int(step_health[name].get("consecutive_failures") or 0),
        }
        for name in degraded_steps
    }
    row = con.execute(
        "SELECT lease_owner, lease_expiry, updated FROM worker_leases WHERE job_name=?",
        (WORKER_HEARTBEAT_JOB,),
    ).fetchone()
    if not row or row["updated"] is None:
        return {
            "worker_status": "stopped",
            "worker_mode": "unknown",
            "heartbeat_owner": None,
            "last_heartbeat_at": None,
            "heartbeat_age_seconds": None,
            "stale_after_seconds": float(stale_after_seconds),
            "embedded_worker_enabled": emb,
            "step_health": step_health,
            "degraded_steps": degraded_steps,
            "worker_errors": worker_errors,
        }
    owner = str(row["lease_owner"] or "")
    if owner.startswith("standalone:"):
        mode = "standalone"
    elif owner.startswith("embedded:"):
        mode = "embedded"
    else:
        mode = "unknown"
    last_ts = float(row["updated"] or 0.0)
    age = max(0.0, ts - last_ts)
    if age <= stale_after_seconds:
        status = "degraded" if degraded_steps else "healthy"
    elif age <= stale_after_seconds * 4.0:
        status = "stale"
    else:
        status = "stopped"
    return {
        "worker_status": status,
        "worker_mode": mode,
        "heartbeat_owner": owner or None,
        "last_heartbeat_at": last_ts,
        "heartbeat_age_seconds": round(age, 1),
        "stale_after_seconds": float(stale_after_seconds),
        "embedded_worker_enabled": emb,
        "step_health": step_health,
        "degraded_steps": degraded_steps,
        "worker_errors": worker_errors,
    }


class WorkerRuntime:
    def __init__(
        self,
        settings: Settings,
        *,
        owner: str | None = None,
        mode: str = "standalone",
        sync_nba_games_fn: Callable | None = None,
        process_data_sources_fn: Callable | None = None,
        outbox_relay: OutboxRelay | None = None,
        profile: str = "all",
    ):
        self.settings = settings
        self.mode = mode if mode in ("embedded", "standalone") else "standalone"
        self.profile = validate_service_profile(profile)
        self.enabled_steps: frozenset[str] = frozenset(steps_for_profile(self.profile))
        self.owner = owner or f"worker-{self.profile}-{os.getpid()}"
        self.heartbeat_owner = f"{self.mode}:{self.owner}"
        self.sync_nba_games_fn = sync_nba_games_fn
        self.process_data_sources_fn = process_data_sources_fn
        self.outbox_relay = outbox_relay or OutboxRelay(settings, owner=self.owner)
        self.next_backup = time.time() + settings.backup_interval_seconds

    def _safe_record_step_error(self, step_name: str, exc: BaseException, con=None) -> None:
        own_con = con is None
        conn = None
        try:
            conn = db_core.open_connection(self.settings) if own_con else con
            record_step_error(conn, step_name, exc)
        except Exception:
            log.exception("failed to persist worker step error for %s", step_name)
        finally:
            if own_con and conn is not None:
                conn.close()

    def _safe_record_step_success(self, step_name: str, con=None) -> None:
        own_con = con is None
        conn = None
        try:
            conn = db_core.open_connection(self.settings) if own_con else con
            record_step_success(conn, step_name)
        except Exception:
            log.exception("failed to persist worker step success for %s", step_name)
        finally:
            if own_con and conn is not None:
                conn.close()

    def record_heartbeat(self, con=None, *, now: float | None = None) -> None:
        ts = time.time() if now is None else float(now)
        expiry = ts + WORKER_STALE_SECONDS
        own_con = con is None
        conn = db_core.open_connection(self.settings) if own_con else con
        try:
            def _upsert(c):
                c.execute(
                    "INSERT INTO worker_leases (job_name, lease_owner, lease_expiry, updated) "
                    "VALUES (?, ?, ?, ?) "
                    "ON CONFLICT(job_name) DO UPDATE SET "
                    "lease_owner=excluded.lease_owner, lease_expiry=excluded.lease_expiry, updated=excluded.updated",
                    (WORKER_HEARTBEAT_JOB, self.heartbeat_owner, expiry, ts),
                )
            db.tx_retry(conn, _upsert)
        finally:
            if own_con:
                conn.close()

    def run_lifecycle_step(self) -> None:
        con = db_core.open_connection(self.settings)
        try:
            def _claim(c):
                return acquire_lease(c, "lifecycle", self.owner, ttl_seconds=30.0)
            got_lease = db.tx_retry(con, _claim)
            if got_lease:
                try:
                    def _tick(c):
                        lifecycle.process_due(c, self.settings.dispute_window_seconds)
                        if self.sync_nba_games_fn is not None:
                            self.sync_nba_games_fn(c)
                    db.tx_retry(con, _tick)
                    self._safe_record_step_success("lifecycle", con=con)
                except Exception as exc:
                    self._safe_record_step_error("lifecycle", exc, con=con)
                    raise
                finally:
                    db.tx_retry(con, lambda c: release_lease(c, "lifecycle", self.owner))
            self.record_heartbeat(con)
        finally:
            con.close()

    def run_connectors_step(self) -> None:
        con = db_core.open_connection(self.settings)
        try:
            got_lease = db.tx_retry(con, lambda c: acquire_lease(c, "connectors", self.owner, ttl_seconds=120.0))
            if not got_lease:
                return
            try:
                connectors.process_due(con, self.settings.connector_secret_key)
                connectors.process_webhook_deliveries(con, self.settings.connector_secret_key)
                self._safe_record_step_success("connectors", con=con)
            except Exception as exc:
                self._safe_record_step_error("connectors", exc, con=con)
                raise
            finally:
                db.tx_retry(con, lambda c: release_lease(c, "connectors", self.owner))
        finally:
            con.close()

    def run_sources_step(self) -> None:
        if self.process_data_sources_fn is None:
            return
        try:
            self.process_data_sources_fn(self.settings.db_path)
            self._safe_record_step_success("sources")
        except Exception as exc:
            self._safe_record_step_error("sources", exc)
            raise

    def run_ai_jobs_step(self) -> dict:
        con = db_core.open_connection(self.settings)
        try:
            got_lease = db.tx_retry(con, lambda c: acquire_lease(c, "ai_pipeline", self.owner, ttl_seconds=120.0))
            if not got_lease:
                return {"processed": 0, "skipped_reason": "lease_busy"}
            try:
                # Run strictly outside any DB write transaction; ai_pipeline uses short tx phases
                res = ai_pipeline.process_pending_agent_jobs(
                    con,
                    secret_key=self.settings.connector_secret_key,
                    max_jobs=5,
                )
                self._safe_record_step_success("ai_pipeline", con=con)
                return res
            except Exception as exc:
                self._safe_record_step_error("ai_pipeline", exc, con=con)
                raise
            finally:
                db.tx_retry(con, lambda c: release_lease(c, "ai_pipeline", self.owner))
        finally:
            con.close()

    def run_push_step(self) -> None:
        try:
            push.dispatch_outbox(self.settings.db_path, settings=self.settings)
            self._safe_record_step_success("push")
        except Exception as exc:
            self._safe_record_step_error("push", exc)
            raise

    def run_outbox_step(self) -> dict:
        con = db_core.open_connection(self.settings)
        try:
            got_lease = db.tx_retry(
                con, lambda c: acquire_lease(c, "outbox_relay", self.owner, ttl_seconds=60.0)
            )
            if not got_lease:
                return {"claimed": 0, "dispatched": 0, "retried": 0, "failed": 0}
            try:
                res = self.outbox_relay.relay_once()
                self._safe_record_step_success("outbox", con=con)
                return res
            except Exception as exc:
                self._safe_record_step_error("outbox", exc, con=con)
                raise
            finally:
                db.tx_retry(con, lambda c: release_lease(c, "outbox_relay", self.owner))
        finally:
            con.close()

    def run_backup_step(self) -> None:
        if getattr(self.settings, "db_backend", "sqlite") == "postgres":
            return
        if time.time() < self.next_backup:
            return
        con = db_core.open_connection(self.settings)
        try:
            got_lease = db.tx_retry(con, lambda c: acquire_lease(c, "backup", self.owner, ttl_seconds=300.0))
            if not got_lease:
                return
            try:
                backups.backup(self.settings.db_path, self.settings.backup_directory)
                self.next_backup = time.time() + self.settings.backup_interval_seconds
                self._safe_record_step_success("backup", con=con)
            except Exception as exc:
                self._safe_record_step_error("backup", exc, con=con)
                raise
            finally:
                db.tx_retry(con, lambda c: release_lease(c, "backup", self.owner))
        finally:
            con.close()

    def run_once_sync(self) -> dict:
        executed: list[str] = []
        outbox_res: dict | None = None
        if "lifecycle" in self.enabled_steps:
            self.run_lifecycle_step()
            executed.append("lifecycle")
        if "connectors" in self.enabled_steps:
            self.run_connectors_step()
            executed.append("connectors")
        if "sources" in self.enabled_steps:
            self.run_sources_step()
            executed.append("sources")
        if "ai_pipeline" in self.enabled_steps:
            self.run_ai_jobs_step()
            executed.append("ai_pipeline")
        if "outbox" in self.enabled_steps:
            outbox_res = self.run_outbox_step()
            executed.append("outbox")
        if "push" in self.enabled_steps:
            self.run_push_step()
            executed.append("push")
        if "backup" in self.enabled_steps:
            self.run_backup_step()
            executed.append("backup")
        self.record_heartbeat()
        return {
            "profile": self.profile,
            "executed_steps": executed,
            "connectors_executed": "connectors" in executed,
            "outbox": outbox_res,
        }

    async def _lifecycle_loop(self, poll_seconds: float) -> None:
        while True:
            try:
                await asyncio.to_thread(self.run_lifecycle_step)
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("worker lifecycle loop tick failed")
            await asyncio.sleep(poll_seconds)

    async def _ai_loop(self, poll_seconds: float) -> None:
        while True:
            try:
                await asyncio.to_thread(self.run_ai_jobs_step)
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("worker AI jobs loop tick failed")
            await asyncio.sleep(poll_seconds)

    async def _jobs_loop(self, poll_seconds: float) -> None:
        step_map = (
            ("connectors", self.run_connectors_step),
            ("sources", self.run_sources_step),
            ("outbox", self.run_outbox_step),
            ("push", self.run_push_step),
            ("backup", self.run_backup_step),
        )
        active = [(name, fn) for name, fn in step_map if name in self.enabled_steps]
        while True:
            for name, fn in active:
                try:
                    await asyncio.to_thread(fn)
                except asyncio.CancelledError:
                    raise
                except Exception:
                    log.exception("worker %s step failed", name)
            await asyncio.sleep(poll_seconds)

    async def run_forever(self, poll_seconds: float = 1.0) -> None:
        # Run market lifecycle, AI drafting, and external polling in independent concurrent loops
        # so slow AI calls or network fetches can NEVER delay market closing or settlement.
        tasks = []
        if "lifecycle" in self.enabled_steps:
            tasks.append(self._lifecycle_loop(poll_seconds))
        if "ai_pipeline" in self.enabled_steps:
            tasks.append(self._ai_loop(poll_seconds))
        if any(s in self.enabled_steps for s in ("connectors", "sources", "outbox", "push", "backup")):
            tasks.append(self._jobs_loop(poll_seconds))
        await asyncio.gather(*tasks)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Run Esekoko background worker")
    parser.add_argument("--once", action="store_true", help="Run a single worker cycle and exit")
    parser.add_argument("--interval", type=float, default=1.0, help="Loop interval in seconds")
    args = parser.parse_args(argv)

    settings = Settings()
    settings.validate()
    db.init_for_settings(settings)
    from .worker_callbacks import build_worker_callbacks

    sync_nba_games_fn, process_data_sources_fn = build_worker_callbacks(settings)
    runtime = WorkerRuntime(
        settings,
        mode="standalone",
        sync_nba_games_fn=sync_nba_games_fn,
        process_data_sources_fn=process_data_sources_fn,
    )
    if args.once:
        runtime.run_once_sync()
        return 0
    try:
        asyncio.run(runtime.run_forever(poll_seconds=args.interval))
    except KeyboardInterrupt:
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())

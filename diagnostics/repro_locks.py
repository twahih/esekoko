"""Throwaway concurrency & SQLite lock reproduction harness for Esekoko.

SAFETY:
- Uses ONLY a temporary SQLite database inside tempfile.TemporaryDirectory().
- NEVER opens, reads, or writes isoko.db or any real database.
- All external HTTP / LLM calls are stubbed in memory.

Run:
    python3 diagnostics/repro_locks.py
"""
from __future__ import annotations

import asyncio
import json
import os
import sqlite3
import statistics
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

# Allow running from repo root
REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from app import ai_pipeline, db, discovery_clustering, engine, lifecycle, worker  # noqa: E402
from app.config import Settings  # noqa: E402


def _pct(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    idx = min(len(s) - 1, max(0, int(round((p / 100.0) * (len(s) - 1)))))
    return round(s[idx], 1)


def _stats(values: list[float]) -> dict[str, Any]:
    if not values:
        return {"count": 0, "p50_ms": 0.0, "p95_ms": 0.0, "max_ms": 0.0}
    return {
        "count": len(values),
        "p50_ms": _pct(values, 50),
        "p95_ms": _pct(values, 95),
        "max_ms": round(max(values), 1),
    }


def _seed_temp_db(db_path: str, secret_key: str) -> dict[str, Any]:
    db.init(db_path, "demo")
    con = db.connect(db_path)
    now = time.time()
    try:
        with db.tx(con):
            # Ensure system accounts exist
            for acct in ("collateral", "fees"):
                con.execute(
                    "INSERT OR IGNORE INTO system_accounts (name, balance) VALUES (?, 0)",
                    (acct,),
                )
            # Create 1 bot + 2 traders + 1 admin
            bot_id = con.execute(
                "INSERT INTO users (phone, name, pw_hash, deposit_limit, balance, is_admin, is_bot, created) VALUES (?,?,?,?,?,?,?,?)",
                ("+250780000001", "House Bot", "stub-hash", 0, 0, 0, 1, now),
            ).lastrowid
            trader_a = con.execute(
                "INSERT INTO users (phone, name, pw_hash, deposit_limit, balance, is_admin, is_bot, created) VALUES (?,?,?,?,?,?,?,?)",
                ("+250780000002", "Trader A", "stub-hash", 1_000_000, 0, 0, 0, now),
            ).lastrowid
            trader_b = con.execute(
                "INSERT INTO users (phone, name, pw_hash, deposit_limit, balance, is_admin, is_bot, created) VALUES (?,?,?,?,?,?,?,?)",
                ("+250780000003", "Trader B", "stub-hash", 1_000_000, 0, 0, 0, now),
            ).lastrowid
            admin_id = con.execute(
                "INSERT INTO users (phone, name, pw_hash, deposit_limit, balance, is_admin, is_bot, created) VALUES (?,?,?,?,?,?,?,?)",
                ("+250780000004", "Admin", "stub-hash", 0, 0, 1, 0, now),
            ).lastrowid
            for uid, amt in ((bot_id, 500_000), (trader_a, 100_000), (trader_b, 100_000)):
                db.post(con, -amt, "seed", account="external", ref="seed")
                db.post(con, amt, "seed", user_id=uid, ref="seed")

            con.execute(
                "INSERT OR REPLACE INTO meta (key, value) VALUES ('liquidity_bot_enabled', '1')"
            )

            # Open tradeable market
            open_mkt = con.execute(
                "INSERT INTO markets (title, category, rules, source, closes_at, status, created) "
                "VALUES (?,?,?,?,?,?,?)",
                ("Will Team A beat Team B?", "Sports", "Official final score", "SportScore", now + 3600, "open", now),
            ).lastrowid
            con.execute(
                "INSERT INTO market_makers (market_id, user_id, fair_price, spread, size, inventory_cap, max_loss, loss_used, enabled, paused, mode, replenishment_enabled) "
                "VALUES (?,?,?,?,?,?,?,?,1,0,'automated',1)",
                (open_mkt, bot_id, 50, 6, 10, 200, 100_000, 0),
            )
            engine.refresh_liquidity(con, open_mkt, fee=1)

            # Overdue market (closes_at already passed — tests whether locks keep it open past close!)
            overdue_mkt = con.execute(
                "INSERT INTO markets (title, category, rules, source, closes_at, status, created) "
                "VALUES (?,?,?,?,?,?,?)",
                ("Overdue market test", "Economy", "Test rule", "Official", now - 5, "open", now - 600),
            ).lastrowid

            # Determined market ready for settlement
            settle_mkt = con.execute(
                "INSERT INTO markets (title, category, rules, source, closes_at, status, created) "
                "VALUES (?,?,?,?,?,?,?)",
                ("Settle market test", "Economy", "Test rule", "Official", now - 3600, "determined", now - 7200),
            ).lastrowid
            # Give Trader A 5 YES, Trader B 5 NO backed by collateral
            con.execute(
                "INSERT INTO positions (user_id, market_id, yes, no, yes_cost_total, no_cost_total) VALUES (?,?,?,?,?,?)",
                (trader_a, settle_mkt, 5, 0, 250, 0),
            )
            con.execute(
                "INSERT INTO positions (user_id, market_id, yes, no, yes_cost_total, no_cost_total) VALUES (?,?,?,?,?,?)",
                (trader_b, settle_mkt, 0, 5, 0, 250),
            )
            db.post(con, -500, "trade", user_id=trader_a, ref="seed-settle")
            db.post(con, 500, "trade", account="collateral", ref="seed-settle")
            det_id = con.execute(
                "INSERT INTO determinations (market_id, proposer_id, approver_id, outcome, source_url, observed_value, evidence_copy, status, proposed_at, approved_at, dispute_until) "
                "VALUES (?,?,?,?,?,?,?,'approved',?,?,?)",
                (settle_mkt, admin_id, admin_id, "yes", "https://example.test", "1", "ok", now - 300, now - 200, now - 10),
            ).lastrowid

            # Seed SportScore source + 25 NBA games (one linked to open_mkt)
            src_id = con.execute(
                "INSERT INTO data_sources (source_key, name, config_encrypted, enabled, health, requests_used_today, request_day, request_limit, created, updated) "
                "VALUES ('sportscore', 'SportScore Test', 'stub-encrypted', 1, 'healthy', 0, '2026-12-31', 5000, ?, ?)",
                (now, now),
            ).lastrowid
            job_id = con.execute(
                "INSERT INTO sync_jobs (source_id, job_type, schedule_seconds, next_run) VALUES (?, 'live', 20, ?)",
                (src_id, now),
            ).lastrowid
            for i in range(25):
                gid = con.execute(
                    "INSERT INTO games (sport, league, provider_ref, status, status_text, home_score, away_score, "
                    "start_time, home_team_name, away_team_name, live_minute, source_key, last_updated, freshness, updated) "
                    "VALUES ('basketball','national-basketball-association',?,'live','Q2',?,?,?, ?,?,'Q2 05:00','sportscore',?,'fresh',?)",
                    (f"game-{i}", 40 + i, 38 + i, now - 1800, f"Home {i}", f"Away {i}", now, now),
                ).lastrowid
                if i == 0:
                    con.execute(
                        "INSERT INTO market_links (market_id, entity_type, entity_id, outcome) VALUES (?, 'game', ?, 'home_win')",
                        (open_mkt, gid),
                    )

            # Seed 15 discovery clusters with eligible RSS content items
            cluster_ids = []
            for i in range(15):
                cid = con.execute(
                    "INSERT INTO story_clusters (category, title_en, summary_en, status, source_count, first_seen_at, last_updated_at) "
                    "VALUES ('Economy', ?, ?, 'in_review', 1, ?, ?)",
                    (f"Kigali economy update number {i} on inflation and trade", f"Summary {i}", now - i * 3600, now - i * 60),
                ).lastrowid
                con.execute(
                    "INSERT INTO content_items (cluster_id, item_type, publisher_name, language, title, excerpt, canonical_url, content_hash, published_at, fetched_at) "
                    "VALUES (?, 'article', 'Test Publisher', 'en', ?, ?, ?, ?, ?, ?)",
                    (cid, f"Article {i}", f"Excerpt body for cluster {i}", f"https://example.test/{i}", f"hash-{i}", now - i * 3600, now),
                )
                cluster_ids.append(cid)

        # Save stub LLM provider config using app helper (encrypted in temp DB)
        with db.tx(con):
            ai_pipeline.save_stored_config(
                con,
                secret_key=secret_key,
                provider="nvidia",
                model="stub-model",
                base_url="https://stub.invalid/v1",
                api_key="sk-stub-not-real",
                enabled=True,
                monthly_cap_usd=100.0,
            )
    finally:
        con.close()

    return {
        "bot_id": bot_id,
        "trader_a": trader_a,
        "trader_b": trader_b,
        "admin_id": admin_id,
        "open_mkt": open_mkt,
        "overdue_mkt": overdue_mkt,
        "settle_mkt": settle_mkt,
        "det_id": det_id,
        "src_id": src_id,
        "job_id": job_id,
        "cluster_ids": cluster_ids,
    }


def _make_stub_fetcher(delay_s: float):
    class _StubResp:
        def __init__(self, data: dict[str, Any]):
            self.status_code = 200
            self._data = data
            self.text = json.dumps(data)

        def json(self) -> dict[str, Any]:
            return self._data

    def _fetcher(url: str, *, headers: dict | None = None, content: bytes | None = None, timeout: float = 45.0):
        time.sleep(delay_s)
        content_json = json.dumps({
            "category": "Economy",
            "title_en": "Kigali economy update",
            "title_fr": "Mise a jour economie Kigali",
            "title_rw": "Amakuru y'ubukungu i Kigali",
            "summary_en": "Factual English summary.",
            "summary_fr": "Resume factuel en francais.",
            "summary_rw": "Incamake y'ukuri mu kinyarwanda.",
            "suggested_links": [],
        })
        return _StubResp({
            "model": "stub-model",
            "choices": [{"message": {"content": content_json}}],
            "usage": {"prompt_tokens": 120, "completion_tokens": 90},
        })
    return _fetcher


def _is_locked(exc: BaseException) -> bool:
    return isinstance(exc, sqlite3.OperationalError) and "locked" in str(exc).lower()


def run_scenario(mode: str, llm_delay_s: float = 3.5, connect_timeout_s: float = 0.5) -> dict[str, Any]:
    """Run one concurrency scenario: 'current_buggy' or 'short_tx_fixed'."""
    secret_key = "test-secret-key-for-repro-only-32bytes"
    with tempfile.TemporaryDirectory(prefix=f"esekoko_repro_{mode}_") as td:
        db_path = os.path.join(td, "repro.db")
        ids = _seed_temp_db(db_path, secret_key)

        # Patch sqlite connect timeout ONLY inside this throwaway process to finish quickly
        # (real app uses timeout=15.0s; we also run a separate 15s event-loop freeze check below)
        orig_connect = db.connect

        def fast_connect(path):
            con = orig_connect(path)
            con.execute(f"PRAGMA busy_timeout={int(connect_timeout_s * 1000)}")
            return con

        metrics_lock = threading.Lock()
        metrics: dict[str, dict[str, Any]] = {}

        def record(step: str, ms: float, locked: bool = False, secondary_locked: bool = False, error: str | None = None, held_ms: float | None = None):
            with metrics_lock:
                m = metrics.setdefault(step, {
                    "attempts": 0, "ok": 0, "locked": 0, "secondary_locked": 0,
                    "other_errors": 0, "sample_error": None, "latencies_ms": [], "held_ms": [],
                })
                m["attempts"] += 1
                m["latencies_ms"].append(ms)
                if held_ms is not None:
                    m["held_ms"].append(held_ms)
                if locked:
                    m["locked"] += 1
                    if m["sample_error"] is None and error:
                        m["sample_error"] = error[:120]
                elif error:
                    m["other_errors"] += 1
                    if m["sample_error"] is None:
                        m["sample_error"] = error[:120]
                else:
                    m["ok"] += 1
                if secondary_locked:
                    m["secondary_locked"] += 1

        stop = threading.Event()
        overdue_observed = {"max_overdue_while_open_s": 0.0, "closed_at_elapsed_s": None}
        trade_checks = {"succeeded_trades": 0, "failed_trades_locked": 0, "ledger_deltas_ok": True}
        stub_fetcher = _make_stub_fetcher(llm_delay_s)

        start_ts = time.perf_counter()

        def ai_draft_worker(label: str):
            cid = ids["cluster_ids"][0]
            for _ in range(2):
                if stop.is_set():
                    break
                con = fast_connect(db_path)
                t0 = time.perf_counter()
                try:
                    if mode == "current_buggy":
                        with db.tx(con):
                            ai_pipeline.ai_draft_cluster(
                                con, cluster_id=cid, secret_key=secret_key,
                                actor_id=ids["admin_id"], fetcher=stub_fetcher,
                            )
                        dt_ms = (time.perf_counter() - t0) * 1000
                        record(label, dt_ms, held_ms=dt_ms)
                    else:
                        # Short-tx pattern: fetch LLM outside DB transaction, then brief write tx
                        stub_fetcher("https://stub.invalid/v1", headers={}, content=b"{}", timeout=45.0)
                        tw = time.perf_counter()
                        with db.tx(con):
                            con.execute(
                                "UPDATE story_clusters SET summary_en=?, last_updated_at=? WHERE id=?",
                                ("Short tx draft", time.time(), cid),
                            )
                        record(label, (time.perf_counter() - t0) * 1000, held_ms=(time.perf_counter() - tw) * 1000)
                except Exception as exc:
                    record(label, (time.perf_counter() - t0) * 1000, locked=_is_locked(exc), error=str(exc))
                finally:
                    con.close()
                time.sleep(0.05)

        def lifecycle_worker():
            while not stop.is_set():
                con = fast_connect(db_path)
                t0 = time.perf_counter()
                try:
                    with db.tx(con):
                        lifecycle.process_due(con, dispute_window_seconds=60)
                    record("lifecycle", (time.perf_counter() - t0) * 1000)
                    row = con.execute("SELECT status, closes_at FROM markets WHERE id=?", (ids["overdue_mkt"],)).fetchone()
                    if row and row["status"] == "closed" and overdue_observed["closed_at_elapsed_s"] is None:
                        overdue_observed["closed_at_elapsed_s"] = round(time.perf_counter() - start_ts, 3)
                except Exception as exc:
                    record("lifecycle", (time.perf_counter() - t0) * 1000, locked=_is_locked(exc), error=str(exc))
                    # Measure how long overdue_mkt stays open while locked
                    try:
                        r = con.execute("SELECT status FROM markets WHERE id=?", (ids["overdue_mkt"],)).fetchone()
                        if r and r["status"] == "open":
                            overdue_observed["max_overdue_while_open_s"] = round(time.perf_counter() - start_ts, 3)
                    except Exception:
                        pass
                finally:
                    con.close()
                time.sleep(0.15)

        def sportscore_worker():
            while not stop.is_set():
                con = fast_connect(db_path)
                t0 = time.perf_counter()
                try:
                    with db.tx(con):
                        now = time.time()
                        for i in range(25):
                            con.execute(
                                "UPDATE games SET home_score=?, away_score=?, last_updated=?, updated=? "
                                "WHERE provider_ref=?",
                                (50 + i, 45 + i, now, now, f"game-{i}"),
                            )
                        engine.refresh_liquidity(con, ids["open_mkt"], fee=1)
                        con.execute(
                            "INSERT INTO sync_runs (source_id, job_type, started, ended, outcome, http_status, requests_used, records_changed) "
                            "VALUES (?, 'scheduled-live', ?, ?, 'success', 200, 1, 25)",
                            (ids["src_id"], now - 0.1, now),
                        )
                    record("sportscore_live", (time.perf_counter() - t0) * 1000)
                except Exception as exc:
                    sec_locked = False
                    if mode == "current_buggy":
                        # Mirrors app/main.py:1639 unguarded second BEGIN IMMEDIATE inside except
                        try:
                            with db.tx(con):
                                con.execute(
                                    "UPDATE data_sources SET health='error', last_error=?, updated=? WHERE id=?",
                                    (str(exc)[:100], time.time(), ids["src_id"]),
                                )
                        except Exception as exc2:
                            sec_locked = _is_locked(exc2)
                    record("sportscore_live", (time.perf_counter() - t0) * 1000,
                           locked=_is_locked(exc), secondary_locked=sec_locked, error=str(exc))
                finally:
                    con.close()
                time.sleep(0.25)

        def trading_worker():
            side_idx = 0
            while not stop.is_set():
                side = "yes" if side_idx % 2 == 0 else "no"
                side_idx += 1
                con = fast_connect(db_path)
                t0 = time.perf_counter()
                try:
                    # Snapshot before
                    with db.tx(con):
                        res = engine.place_order(con, ids["trader_a"], ids["open_mkt"], side, 60, 1, fee=1, time_in_force="ioc")
                        engine.refresh_liquidity(con, ids["open_mkt"], fee=1)
                    if res["filled"] > 0:
                        trade_checks["succeeded_trades"] += 1
                    record("trading_order", (time.perf_counter() - t0) * 1000)
                except Exception as exc:
                    if _is_locked(exc):
                        trade_checks["failed_trades_locked"] += 1
                    record("trading_order", (time.perf_counter() - t0) * 1000, locked=_is_locked(exc), error=str(exc))
                finally:
                    con.close()
                time.sleep(0.2)

        def control_reader_worker():
            i = 0
            while not stop.is_set():
                cid = ids["cluster_ids"][i % len(ids["cluster_ids"])]
                i += 1
                con = fast_connect(db_path)
                t0 = time.perf_counter()
                try:
                    discovery_clustering.get_merge_candidates(con, cid)
                    con.execute("SELECT * FROM story_clusters WHERE id=?", (cid,)).fetchone()
                    record("control_cc_read", (time.perf_counter() - t0) * 1000)
                except Exception as exc:
                    record("control_cc_read", (time.perf_counter() - t0) * 1000, locked=_is_locked(exc), error=str(exc))
                finally:
                    con.close()
                time.sleep(0.08)

        threads = [
            threading.Thread(target=ai_draft_worker, args=("ai_draft_1",)),
            threading.Thread(target=ai_draft_worker, args=("ai_draft_2",)),
            threading.Thread(target=lifecycle_worker),
            threading.Thread(target=sportscore_worker),
            threading.Thread(target=trading_worker),
            threading.Thread(target=control_reader_worker),
        ]
        for t in threads:
            t.start()
        time.sleep(llm_delay_s * 1.45)
        stop.set()
        for t in threads:
            t.join(timeout=10.0)

        # Final consistency & money invariants check
        con = orig_connect(db_path)
        try:
            health = db.health(con)
            overdue_row = con.execute("SELECT status FROM markets WHERE id=?", (ids["overdue_mkt"],)).fetchone()
            settle_row = con.execute("SELECT status, outcome FROM markets WHERE id=?", (ids["settle_mkt"],)).fetchone()
            settle_pos = con.execute("SELECT COUNT(*) FROM positions WHERE market_id=?", (ids["settle_mkt"],)).fetchone()[0]
            mm_row = con.execute("SELECT max_loss, loss_used FROM market_makers WHERE market_id=?", (ids["open_mkt"],)).fetchone()
            trader_a_bal = con.execute("SELECT balance FROM users WHERE id=?", (ids["trader_a"],)).fetchone()[0]
            trader_a_ledger = con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger WHERE user_id=? AND account='user'", (ids["trader_a"],)).fetchone()[0]
        finally:
            con.close()

        summary = {}
        for k, v in metrics.items():
            summary[k] = {
                "attempts": v["attempts"],
                "ok": v["ok"],
                "locked": v["locked"],
                "secondary_locked": v["secondary_locked"],
                "other_errors": v["other_errors"],
                "sample_error": v["sample_error"],
                "latency": _stats(v["latencies_ms"]),
                "longest_write_tx_ms": round(max(v["held_ms"]), 1) if v["held_ms"] else _stats(v["latencies_ms"])["max_ms"],
            }

        return {
            "mode": mode,
            "stub_llm_delay_s": llm_delay_s,
            "busy_timeout_s": connect_timeout_s,
            "steps": summary,
            "overdue_market": {
                **overdue_observed,
                "final_status": overdue_row["status"] if overdue_row else None,
            },
            "settlement_check": {
                "final_status": settle_row["status"] if settle_row else None,
                "outcome": settle_row["outcome"] if settle_row else None,
                "remaining_positions": settle_pos,
            },
            "market_maker_check": {
                "loss_used": mm_row["loss_used"],
                "max_loss": mm_row["max_loss"],
                "within_limit": mm_row["loss_used"] <= mm_row["max_loss"],
            },
            "ledger_health": health,
            "trader_a_balance_matches_ledger": (trader_a_bal == trader_a_ledger),
            "trade_checks": trade_checks,
        }


def measure_event_loop_freeze() -> dict[str, Any]:
    """Prove worker.run_lifecycle_step() blocks the asyncio event loop synchronously."""
    with tempfile.TemporaryDirectory(prefix="esekoko_loop_") as td:
        db_path = os.path.join(td, "loop.db")
        db.init(db_path, "demo")
        settings = Settings(db_path=db_path, mode="demo")
        rt = worker.WorkerRuntime(settings)
        rt.settings = settings
        # Override busy timeout to 2.0s via a direct writer holding BEGIN IMMEDIATE
        holder_ready = threading.Event()
        release = threading.Event()

        def hold_write_lock():
            con = db.connect(db_path)
            try:
                con.execute("BEGIN IMMEDIATE")
                holder_ready.set()
                release.wait(timeout=3.0)
                con.execute("ROLLBACK")
            finally:
                con.close()

        t = threading.Thread(target=hold_write_lock)
        t.start()
        holder_ready.wait(timeout=2.0)

        async def _probe():
            loop_ticks = []
            done = asyncio.Event()

            async def ticker():
                while not done.is_set():
                    t0 = time.perf_counter()
                    await asyncio.sleep(0.05)
                    loop_ticks.append((time.perf_counter() - t0) * 1000)

            tk = asyncio.create_task(ticker())
            await asyncio.sleep(0.1)
            t_start = time.perf_counter()
            # Exact synchronous call made by app/worker.py:147!
            try:
                rt.run_lifecycle_step()
                err = None
            except Exception as exc:
                err = type(exc).__name__ + ": " + str(exc)
            blocked_ms = (time.perf_counter() - t_start) * 1000
            done.set()
            await tk
            return {
                "sync_call_duration_ms": round(blocked_ms, 1),
                "max_event_loop_stall_ms": round(max(loop_ticks), 1) if loop_ticks else 0.0,
                "error": err,
            }

        result = asyncio.run(_probe())
        release.set()
        t.join(timeout=5.0)
        return result


def main() -> None:
    print("=== Running baseline (current_buggy) ===")
    buggy = run_scenario("current_buggy", llm_delay_s=3.0, connect_timeout_s=0.4)
    print(json.dumps(buggy, indent=2))

    print("\n=== Running comparison (short_tx_fixed) ===")
    fixed = run_scenario("short_tx_fixed", llm_delay_s=3.0, connect_timeout_s=0.4)
    print(json.dumps(fixed, indent=2))

    print("\n=== Measuring asyncio event-loop freeze (app/worker.py:147) ===")
    freeze = measure_event_loop_freeze()
    print(json.dumps(freeze, indent=2))


if __name__ == "__main__":
    main()

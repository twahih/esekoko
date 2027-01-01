# Esekoko Architecture Evaluation (Investigate Only)

**Date:** 2026-12-31  
**Scope:** Read-only architecture audit, concurrency lock reproduction on a temporary database, and Windows diagnostic collector.  
**Application code / schema / config / `isoko.db` changed:** **None.** Only files added are under `/reports/` and `/diagnostics/`.

> **Two-environment caveat:** This audit and reproduction ran on Linux against a tiny cloud copy of `isoko.db` (1 user, 37 markets, 0 orders/trades, 0 stories/items, 0 data sources, 0 connectors, 0 `agent_jobs`, 2 ledger rows). Your local Windows machine (`C:\dev\esekoko-markets`, Python + SQLite, no Git) has a larger database, NTFS locking/fsync behavior, live external providers, and possibly antivirus/indexer activity. Nothing in this report claims your Windows machine is fixed or healthy. Every finding below is tagged:
> - **`confirmed in this environment`** — verified directly in code and/or reproduced on the temp DB here.
> - **`seen in your logs`** — reported in your attached symptoms/logs.
> - **`suspected`** — plausible contributor that cannot be proved without your Windows diagnostic output.

---

## Executive Summary & Severity-Ranked Findings

Your `sqlite3.OperationalError: database is locked` storms, 40–50s stalls, and secondary error-handler failures are **caused by holding SQLite `BEGIN IMMEDIATE` write locks across external HTTP/LLM calls and blocking the FastAPI event loop synchronously**—not just by OneDrive. Moving to `C:\dev` removed cloud file-sync interference, leaving the underlying transaction bugs exposed.

| Severity | Finding | Evidence Tag | Where |
|---|---|---|---|
| **Critical** | External LLM HTTP calls (45s timeout) run **inside `BEGIN IMMEDIATE` write transactions** across `ai-draft`, `ai-conflict-check`, `benchmark-rw` (up to 50 sequential calls!), and worker `run_ai_jobs_step` (up to 5 jobs). | `confirmed in this environment` + `seen in your logs` | `app/discovery_ops.py:2229,2263,2296`, `app/ai_pipeline.py:1031,1219`, `app/worker.py:90–95` |
| **Critical** | Scheduled **X API v2** and **YouTube Data API v3** polls run external HTTP calls **inside `BEGIN IMMEDIATE`**. | `confirmed in this environment` | `app/sources/x_api.py:710,756,1170`, `app/sources/youtube_api.py:866,875,893,1071` |
| **Critical** | `run_lifecycle_step()` runs **synchronously on the asyncio event-loop thread** every 1s (not in `asyncio.to_thread`). Any writer holding the lock freezes the entire FastAPI server for up to 15s (reproduced: **3.0s stall** on a 3.0s lock). | `confirmed in this environment` | `app/worker.py:147` |
| **Critical** | **PostgreSQL adapter uses one global advisory lock** (`pg_advisory_xact_lock(7_290_041_101)`) for every `BEGIN IMMEDIATE`. Moving to PostgreSQL *without* fixing long transactions would reproduce the exact same stall. | `confirmed in this environment` | `app/db_adapter.py:32,268–272` |
| **High** | **No in-flight dedupe** on `ai-draft` / `ai-conflict-check` — overlapping clicks or duplicate calls double-spend tokens and stack write locks. | `confirmed in this environment` + `seen in your logs` | `app/discovery_ops.py:2222–2286`, `app/ai_pipeline.py:1018–1039` |
| **High** | **Error handlers open a second `BEGIN IMMEDIATE`** with no lock check/retry when the first write fails, causing secondary lock errors and doubling wait time (reproduced: **5/5 `secondary_locked`**, latency 407ms → 815ms). | `confirmed in this environment` + `seen in your logs` | `app/main.py:1639,1804`, `app/sources/runner.py:272`, `app/connectors.py:340` |
| **High** | **11 `GET` endpoints** call `lifecycle_tick(con)` (unconditional `BEGIN IMMEDIATE`), and `GET /api/alerts` calls `evaluate_price_alerts` inside `BEGIN IMMEDIATE`. Read traffic contends with writers. | `confirmed in this environment` | `app/main.py:1304,2378,2460,2641,2649,2695,2701,2748,3456,3833,3963,6937,8404–8407` |
| **High** | **Standalone worker mode silently omits SportScore & NBA sync**: `python -m app.worker` calls `WorkerRuntime(settings)` without `sync_nba_games_fn` or `process_data_sources_fn`. | `confirmed in this environment` | `app/worker.py:169` |
| **High** | **Missing worker lease on `run_lifecycle_step()`** and **unconditional `sync_jobs` lease claim** (no `WHERE lease_expiry <= ? OR lease_owner = ?` check) allow concurrent workers to collide. | `confirmed in this environment` | `app/worker.py:52–60`, `app/main.py:1515–1518` |
| **Medium** | **SportScore `live` / `full` sync rewrites unchanged rows every 20s** (with no error backoff if any cached game is `live`), runs redundant `UPDATE` on finished games, and calls `refresh_liquidity` inside the same giant transaction. | `confirmed in this environment` + `seen in your logs` | `app/main.py:1549–1654,1715–1799`, `app/sources/sportscore.py:45–78` |
| **Medium** | **SQLite PRAGMA & raw connect gaps**: `PRAGMA journal_mode=WAL` runs on every connect; `synchronous` stays `2` (FULL — slower NTFS fsyncs), `foreign_keys` stays `0`; raw `sqlite3.connect` calls in `backups.py` / `migrate_to_pg.py` have no timeout; `evidence.store_raw_payload` writes bytes to disk inside `with db.tx`. | `confirmed in this environment` (`synchronous=FULL` NTFS impact `suspected`) | `app/db.py:285–289`, `app/backups.py:31,189,190,213,214`, `app/migrate_to_pg.py:102`, `app/connectors.py:315` |
| **Medium** | **Missing secondary indexes** on hot tables: `sync_jobs` (0 indexes), `sessions` (0 secondary), `positions` (0 secondary — settlement scans full table for `market_id`). | `confirmed in this environment` | SQLite `PRAGMA index_list(...)` on `isoko.db` |
| **Medium** | **Hot-loop query overhead**: `engine._take` & `place_order` run `PRAGMA table_info(...)` on every order/fill; `market_view()` runs ~10 queries per market and `/api/markets/stream` runs it for ALL non-draft markets every 5s per tab synchronously inside `async def`. | `confirmed in this environment` | `app/engine.py:185,280`, `app/main.py:2189–2233,2724–2744` |
| **Medium** | **Control Centre duplicate/uncancelled requests**: `<StrictMode>` double-fires `useEffect` in dev; `DiscoveryWorkspace.tsx` fires `detail` + `merge-candidates` with no `AbortController` or stale-response guard; `get_merge_candidates` runs N+1 queries over up to 60 clusters. | `confirmed in this environment` + `seen in your logs` | `frontend/src/control/main.tsx:18`, `frontend/src/control/components/DiscoveryWorkspace.tsx:261–295`, `app/discovery_clustering.py:301–351` |
| **Medium** | **SSE endpoints poll DB synchronously inside `async def`** and return `401` if auth cookie is missing/expired (`/api/markets/stream` every 5s, `/api/admin/v2/stream` every 3s, `/api/social/stream` every 4s). | `confirmed in this environment` + `seen in your logs` | `app/main.py:2724–2744`, `app/control_centre.py:3034`, `app/social.py:809–829` |
| **Low** | **Codebase concentration**: 44,103 LOC across `app/*.py` + `app/sources/*.py`; `app/main.py` = 8,680 lines, `app/control_centre.py` = 4,962 lines, `DiscoveryWorkspace.tsx` = 2,683 lines. | `confirmed in this environment` | `wc -l` |
| **Low** | **Windows Defender / NTFS indexing** scanning `isoko.db` / `-wal` / `-shm` continuously. | `suspected` | Checked by `diagnostics/esekoko_diag.ps1` |

**Good news on money safety (Section 5):** SQLite's `BEGIN IMMEDIATE` + atomic rollback **protected your ledger**. In the reproduction test under heavy lock storms, `ledger_sum == 0`, `user_mismatches == 0`, `system_mismatches == 0`, all failed orders rolled back cleanly with zero half-writes or double charges, settlement paid out once with 0 remaining positions, and market maker stayed within `max_loss`. The harm is **availability, failed user trades, stalled market closes/settlements, and frozen UI**, not corrupted balances.

---

## 1. System Map

| Component | Type / Thread | Cadence | Reads / Writes | Network | Overlap Risk | File:Line |
|---|---|---|---|---|---|---|
| FastAPI API server | `uvicorn` asyncio event loop + AnyIO threadpool for sync routes | On request | SQLite read/write across 94 tables (79 non-FTS + 15 FTS5 shadow) | Proxies LLM, X, YouTube, SportScore, RSS | Sync routes compete on single SQLite write lock | `app/main.py` |
| Embedded background worker (`WORKER_EMBEDDED=1`, default) | `asyncio` task inside FastAPI lifespan | 1.0s loop | Same SQLite file (`isoko.db`) | Connectors, sources, AI, push | Shares process & event loop with API | `app/worker.py:144–158`, `app/main.py:638` |
| `run_lifecycle_step` | **Sync on asyncio event loop thread** (BUG) | Every 1s | `markets`, `orders`, `positions`, `ledger`, `users`, `market_audit`, `determinations`, `games` | Calls `sync_nba_games_fn` if provided | **No `worker_leases`!** Collides with API `lifecycle_tick` & any 2nd worker | `app/worker.py:52–60,147` |
| `run_connectors_step` | `asyncio.to_thread` | Every 1s (lease TTL 120s) | `connectors`, `raw_payloads`, `connector_runs`, webhook deliveries | HTTP fetches + disk write (`evidence.store_raw_payload`) | Lease protected (`connectors`) | `app/worker.py:62–76`, `app/connectors.py:315–345` |
| `run_sources_step` | `asyncio.to_thread` | Every 1s check; SportScore `live` = 20s when live else 900s, `full` = 21600s | `data_sources`, `sync_jobs`, `sync_runs`, `games`, `market_makers`, `orders`, `content_items`, `story_clusters` | SportScore, X, YouTube, RSS, RPL, NISR, Open-Meteo, BNR | Unconditional `sync_jobs` lease UPDATE (`app/main.py:1515–1518`); **omitted in standalone worker** | `app/worker.py:78–80,169`, `app/main.py:1495–1820` |
| `run_ai_jobs_step` | `asyncio.to_thread` | Every 1s (lease TTL 120s) | `agent_jobs`, `story_clusters`, `content_links`, `content_revisions`, `ai_usage_ledger` | Up to 5 sequential LLM calls **inside `tx`** | Lease protected (`ai_pipeline`), collides with HTTP `ai-draft` | `app/worker.py:82–100` |
| `run_push_step` | `asyncio.to_thread` | Every 1s | `push_outbox`, `push_deliveries`, `push_subscriptions` | Web Push **outside `tx`** (good reference pattern!) | Lease TTL 60s via row status | `app/push.py:98–217` |
| `run_backup_step` | `asyncio.to_thread` | `backup_interval_seconds` | Copies SQLite DB using raw `sqlite3.connect` (no timeout) | None | Lease protected (`backup`, TTL 300s) | `app/worker.py:105–121`, `app/backups.py:31` |
| Standalone worker (`python -m app.worker`) | Separate Python process | 1.0s loop | Same SQLite file | Connectors, AI, push (NO SportScore/sources!) | **Missing callbacks** at `worker.py:169` | `app/worker.py:160–181` |
| Startup hook `reset_data_source_jobs_for_startup` | API lifespan startup | On every boot | `UPDATE sync_jobs SET next_run=?, lease_owner=NULL, lease_expiry=NULL WHERE job_type='live'` (raw commit, no `tx`) | None | Clears active worker lease if API restarts while worker runs | `app/main.py:623–633` |
| SSE streams (`/api/markets/stream`, `/api/admin/v2/stream`, `/api/social/stream`) | `async def` StreamingResponse | Every 5s / 3s / 4s per client | Sync DB connect + full market/posture/social queries inside `async def` | None | Event loop pressure under many open tabs | `app/main.py:2724`, `app/control_centre.py:3034`, `app/social.py:809` |

**SQLite configuration (measured on `isoko.db`, `confirmed in this environment`):**
- `journal_mode=wal` (re-applied on **every** `db.connect` at `app/db.py:288` — unnecessary and can contend during WAL init on Windows)
- `synchronous=2` (`FULL` — every commit fsyncs; significantly slower on Windows NTFS than `NORMAL` in WAL mode)
- `foreign_keys=0` (FK constraints not enforced)
- `wal_autocheckpoint=1000`
- `busy_timeout=5000` on raw connects; Python `sqlite3.connect(..., timeout=15)` in `db.connect`
- `cache_size=-2000` (~2 MB per connection)

---

## 2. Write-Path & Lock Table

Checklist checked for each hot write path: (1) trigger, (2) frequency, (3) tables, (4) tx boundary, (5) external/disk I/O inside tx?, (6) retry/error-handler safety, (7) measured/reproduced lock time.

| Write Path | Trigger & Frequency | Tables Written | Network / Disk I/O Inside `tx`? | Error Handler Opens 2nd `tx`? | Measured Lock Hold (Temp DB) |
|---|---|---|---|---|---|
| `ai-draft` (`app/discovery_ops.py:2229`) | Admin button click (no dedupe) | `agent_jobs`, `story_clusters`, `content_links`, `content_revisions`, `ai_usage_ledger`, `audit_log` | **YES — LLM HTTP (45s timeout)** at `ai_pipeline.py:1031` | No | **3,004 ms** (stubbed 3s; up to **45,000 ms** live!) |
| `ai-conflict-check` (`app/discovery_ops.py:2263`) | Admin button click (no dedupe) | `agent_jobs`, `story_clusters`, `content_revisions`, `ai_usage_ledger`, `audit_log` | **YES — LLM HTTP (45s timeout)** at `ai_pipeline.py:1219` | No | Up to **45,000 ms** live |
| `ai/benchmark-rw` (`app/discovery_ops.py:2296`) | Admin button click | `agent_jobs`, `ai_usage_ledger`, `audit_log` | **YES — up to 50 sequential LLM HTTP calls** | No | Minutes possible live |
| `worker.run_ai_jobs_step` (`app/worker.py:90–95`) | Every 1s when pending jobs exist | `agent_jobs`, `story_clusters`, `content_links`, `ai_usage_ledger` | **YES — up to 5 LLM HTTP calls** | No | Multi-minute worst case |
| `x_api.run_scheduled_poll` (`app/sources/x_api.py:1170`) | Scheduled X source poll | `content_items`, `story_clusters`, `raw_payloads`, `data_sources`, `ai_usage_ledger` | **YES — `_x_get` HTTP** at lines `710, 756` | Runner opens 2nd `tx` (`runner.py:272`) | Upstream HTTP latency |
| `youtube_api.run_scheduled_poll` (`app/sources/youtube_api.py:1071`) | Scheduled YouTube poll | `content_items`, `story_clusters`, `raw_payloads`, `data_sources` | **YES — 3 HTTP calls** at lines `866, 875, 893` | Runner opens 2nd `tx` (`runner.py:272`) | Upstream HTTP latency |
| `worker.run_lifecycle_step` (`app/worker.py:52–60`) | Every 1s (sync on event loop!) | `markets`, `orders`, `positions`, `ledger`, `users`, `market_audit`, `determinations` | No (but blocks event loop if waiting on lock!) | No | p50 **0.3 ms** uncontended; **409.5 ms** blocked (repro), **2,955 ms** event-loop stall |
| `lifecycle_tick` on 11 `GET` endpoints (`app/main.py:1304`) | Every page load / poll | Same as `run_lifecycle_step` | No | No | Same contention as above |
| `GET /api/alerts` (`app/main.py:8404–8407`) | Alerts polling | `price_alerts`, `notifications` | No | No | Brief, unnecessary write on `GET` |
| SportScore `live` sync (`app/main.py:1550–1653`) | Every 20s if any live game else 900s | `data_sources`, `games` (all rows unconditionally + double-update finished), `orders`/`market_makers` via `refresh_liquidity`, `sync_jobs`, `sync_runs` | HTTP outside `tx`, **but error handler opens unguarded 2nd `tx`** at line `1639` | **YES** (`1639`) | 2.4–40.9 ms uncontended; **814.8 ms** double-lock when contended (repro) |
| SportScore `full` sync (`app/main.py:1715–1804`) | Every 6h (9 days + standings) | Same as `live`, larger batch | HTTP outside `tx`, unguarded 2nd `tx` at `1804` | **YES** (`1804`) | Scales with fixtures count |
| `connectors.run_connector` (`app/connectors.py:315–345`) | Scheduled / manual | `raw_payloads`, `connector_runs`, `connectors` | **YES — disk write `evidence.store_raw_payload`** (`app/evidence.py:88`) | **YES** (`340`) | Disk fsync + HTTP wait on lock |
| Trading `place_order` / `quick_bet` (`app/main.py:4330–4412`) | User trade / cash-out | `orders`, `trades`, `positions`, `users`, `ledger`, `system_accounts`, `market_makers`, `push_outbox` | No (runs `PRAGMA table_info` per call!) | No | p50 **3.2 ms** uncontended; **100% locked (8/8)** during 3s AI lock |
| `push.dispatch_outbox` (`app/push.py:98–217`) | Every 1s | `push_outbox`, `push_deliveries`, `push_subscriptions` | **NO — reference good pattern!** Lease → release → HTTP → brief write | No | Short (<5 ms) |

---

## 3. External Calls & Fetching

| Source / Service | Schedule | Timeout | Retry / Backoff | Rate / Cost Limit | Delta-Only / Dedupe | Overlap Prevention | Failure Mode |
|---|---|---|---|---|---|---|---|
| LLM (`ai_pipeline.py`) | Manual button + worker queue (max 5) | `45.0s` (`line 43`) | Job queue retries up to 3 | Monthly USD cap (`monthly_cap_usd`) | **NO in-flight dedupe** on `ai-draft` / `ai-conflict-check` | Worker has `ai_pipeline` lease; HTTP routes have **none** | Holds write lock for 45s; double-clicks burn tokens & stack locks |
| SportScore (`sportscore.py`) | `live`: 20s if live else 900s; `full`: 21600s | `12.0s` (`line 47`) | `live`: 1 try; `fixtures`/`standings`: 3 tries, `time.sleep` up to **60s** on 429 | Daily `request_limit` | **No** — rewrites unchanged `games` rows unconditionally; redundant finished UPDATE | Unconditional lease UPDATE (race condition!) | On error with cached live game, retries every **20s** (no backoff!); new TCP/TLS per call (`httpx.get`) |
| X API v2 (`x_api.py`) | Scheduled poll | Via fetcher | Runner backoff on error | Monthly USD cap + 24h ID dedup | Yes (`since_id`) | Runner lease | **HTTP runs inside `BEGIN IMMEDIATE`** (`line 1170`) |
| YouTube Data API (`youtube_api.py`) | Scheduled poll | Via fetcher | Runner backoff on error | Playlist cache TTL | Yes (unseen video IDs) | Runner lease | **HTTP runs inside `BEGIN IMMEDIATE`** (`line 1071`) |
| RSS/Atom (`rss_atom.py`) | Operator / runner | `15.0s` (`lines 95, 669`) | Runner backoff | Robots check | Content hash dedup | Runner lease | Cleanly separated from `tx` in `fetch_and_ingest_feed` (verify any caller wrapping in `tx`) |
| Web Push (`push.py`) | Every 1s outbox | `10.0s` (`line 79`) | Exponential up to 3600s, max 8 attempts | N/A | `event_id` UNIQUE | Lease column (`lease_until`) | **Best pattern in repo — reuse this lease→fetch→commit design.** |

**Recommendation on async job queue:** **Do NOT add Redis/Celery/RQ.** You already have `agent_jobs`, `sync_jobs`, `worker_leases`, and `push_outbox` in SQLite. Fixing those existing tables to use the `push.py` pattern (**claim job in short tx → release DB lock → call external HTTP → write result in short tx**) gives you a rock-solid single-server async job queue with zero new infrastructure.

---

## 4. API, Sign-In & Frontend

1. **Slow/blocking endpoints (`confirmed in this environment`):**
   - `POST /api/admin/v2/discovery/clusters/{id}/ai-draft` — blocks HTTP + holds DB write lock up to 45s.
   - `POST /api/admin/v2/discovery/clusters/{id}/ai-conflict-check` — same.
   - `POST /api/admin/v2/discovery/ai/benchmark-rw` — sequential loop of up to 50 LLM calls inside one `tx`.
   - `GET /api/admin/v2/discovery/clusters/{id}/merge-candidates` — runs N+1 entity-lookup queries across up to 60 clusters (`app/discovery_clustering.py:301–351`); measured **p50 6.3 ms** with only 15 clusters, will grow nonlinearly with real data.
   - `GET /api/markets/stream` — calls `market_view()` (~10 SQL queries/market) for ALL non-draft markets every 5s synchronously inside `async def` (`app/main.py:2189–2233, 2724–2744`).
2. **Repeated / overlapping Control Centre requests (`confirmed in this environment` + `seen in your logs`):**
   - `frontend/src/control/main.tsx:18` wraps the app in `<StrictMode>`, which **intentionally double-fires `useEffect` in dev mode** (does not happen in production builds).
   - `DiscoveryWorkspace.tsx:261–295` fires `getDiscoveryClusterDetail` + `getDiscoveryMergeCandidates` with **no `AbortController`** and **no stale-response guard** — fast clicks or reloads stack requests and older responses can overwrite newer selections.
   - `loadWorkspace` (`line 255`) resets `selectedClusterId` when `q.items` changes.
3. **Unnecessary write locks on `GET` (`confirmed in this environment`):** 11 `GET` endpoints call `lifecycle_tick(con)` and `GET /api/alerts` runs `evaluate_price_alerts` inside `BEGIN IMMEDIATE`.
4. **Auth gate & `/api/markets/stream` 401 (`confirmed in this environment` + `seen in your logs`):**
   - `_require_stream_user(request)` (`app/main.py:2715–2722`) returns `401 Please sign in` if the session cookie is missing or expired.
   - `realtimeClient.ts:239` opens `new EventSource(sseUrl, { withCredentials: true })` and falls back to polling after errors.
   - All Discovery routes (`/api/discovery/*`), `/api/social/stream`, and `/story/:id` follow the required sign-in gate. Note: `/api/markets/stream` should only be opened when `user` is authenticated (avoiding noisy 401 loops on the sign-in screen).
5. **Dev vs prod:** `<StrictMode>` only double-fires in dev; `uvicorn --reload` or multiple dev workers can leave overlapping processes holding leases (`esekoko_diag.ps1` checks this).

---

## 5. Impact on Money & Markets (Proven by Test)

Tested directly in `diagnostics/repro_locks.py` on a temporary SQLite DB with real `app.db`, `app.engine`, `app.lifecycle`, `app.ai_pipeline`, and `app.worker` code:

| Question | Answer | Evidence / Proof |
|---|---|---|
| **Can a market stay open past `closes_at` during locks?** | **YES in stored status & feeds**, though trading is still blocked once a trade acquires the lock. | In baseline repro, overdue market stayed `status='open'` for **2.66s past start** (closed at **3.047s** once the 3s LLM tx released). With a 45s LLM call, status stays stale `open` up to **45s**. However, `engine.place_order` (`app/engine.py:249`) re-checks `market["closes_at"] <= time.time()` inside `tx`, rejecting late trades once the lock clears. |
| **Can locks cause half-written trades or corrupted ledger?** | **NO** (protected by SQLite atomic rollback). | Baseline repro ran under lock storm: `ledger_health.ok=true`, `ledger_sum=0`, `user_mismatches=0`, `system_mismatches=0`, `trader_a_balance_matches_ledger=true`. |
| **Can locks cause double-charges or double-settlement?** | **NO** — transactions roll back completely on lock failure. | `settlement_check`: `status='settled'`, `outcome='yes'`, `remaining_positions=0`. All 8 failed trades rolled back cleanly with zero partial fills. |
| **Do locks block user trades & cash-out?** | **YES — completely blocked** during long write locks. | In baseline repro, **8/8 (100%)** of `trading_order` attempts failed with `database is locked` while the 3s AI draft held the lock. (With real 15s timeout, trades spin 15s then 500.) |
| **Does market closing / settlement stall?** | **YES.** | In baseline repro, **8/9** `lifecycle` ticks failed with `database is locked`. |
| **Does the market maker break its loss limit?** | **NO.** | `market_maker_check`: `loss_used=0 <= max_loss=100000` (`within_limit=true`) in baseline; `8 <= 100000` in short-tx run. |
| **Does `run_lifecycle_step` freeze HTTP & SSE?** | **YES.** | Separate probe proved `app/worker.py:147` stalled the asyncio event loop for **3,005.5 ms** on a 3s lock (up to **15,000 ms** live). |

---

## 6. Other Architecture Flaws

1. **Module size & coupling:** `app/main.py` (8,680 lines), `app/control_centre.py` (4,962 lines), `DiscoveryWorkspace.tsx` (2,683 lines), `app/discovery_ops.py` (2,336 lines). Changes are harder to test in isolation.
2. **SQLite / PostgreSQL parity:** Good news — all **79 non-FTS tables** exist in `app/pg.py` (matching SQLite's 94 total minus 15 FTS5 shadow tables). Bad news — `app/db_adapter.py:32` uses a **single global advisory lock** for every `BEGIN IMMEDIATE`, eliminating PostgreSQL's main concurrency advantage!
3. **Standalone worker bug:** `python -m app.worker` (`app/worker.py:169`) instantiates `WorkerRuntime(settings)` without `sync_nba_games_fn` or `process_data_sources_fn`, silently disabling sports & source polling if someone sets `WORKER_EMBEDDED=0`.
4. **AI failure/cost controls:** No in-flight dedupe lock on `ai-draft` / `ai-conflict-check` (duplicate requests bill twice); `benchmark-rw` runs up to 50 sequential LLM calls in one request with no background job handoff.
5. **Backups & recovery:** `app/backups.py:31,189,190,213,214` opens raw `sqlite3.connect` without `timeout` (can fail immediately during writes). Backups run in the worker loop with a 300s lease — good, though timeout should be set and restore tested on Windows.
6. **Health checks:** `/api/health` (`app/main.py:2165`) runs full `ledger` balance reconciliation queries (`db.health(con)`) on every call; fine at small scale, will become slow once `ledger` hits hundreds of thousands of rows.
7. **Secrets & logging:** LLM provider config is Fernet-encrypted in `meta`, `redact_secret_text` strips API keys from `agent_jobs.error` (`ai_pipeline.py:1037`). Note `data_sources.last_error` and `sync_runs.error` store raw `str(exc)[:500]` (could contain request URLs with query params if an upstream error includes them).

---

## 7. Repeatable Concurrency Load Reproduction Test

- **Script:** `diagnostics/repro_locks.py` (throwaway, uses `tempfile.TemporaryDirectory()`, stubbed HTTP/LLM, NEVER touches `isoko.db`).
- **Command:** `.venv/bin/python diagnostics/repro_locks.py`
- **Parameters:** `stub_llm_delay_s=3.0` (scaled down from real `45.0s` timeout), `busy_timeout_s=0.4` (scaled down from real `15.0s` timeout), 6 concurrent threads (`ai_draft_1`, `ai_draft_2`, `lifecycle`, `sportscore_live`, `trading_order`, `control_cc_read`).

### Measured Results

| Step | Baseline (`current_buggy`) | Short-TX Comparison (`short_tx_fixed`) |
|---|---|---|
| `ai_draft_1` | 2/2 ok, longest write tx **3,004.0 ms** | 2/2 ok, longest write tx **0.7 ms** (**4,291× shorter**) |
| `ai_draft_2` (overlapping) | **2/2 locked** (`database is locked`) | **2/2 ok, 0 locked**, longest write tx **0.6 ms** |
| `lifecycle` | **8/9 locked**, p50 **406.3 ms** | **29/29 ok, 0 locked**, p50 **0.3 ms** |
| `trading_order` | **0/8 ok, 8/8 locked** | **21/21 ok, 0 locked**, p50 **3.2 ms** |
| `sportscore_live` | **0/5 ok, 5/5 locked, 5/5 secondary_locked**, max **814.8 ms** | **17/17 ok, 0 locked, 0 secondary_locked**, p50 **2.4 ms** |
| `control_cc_read` | 49/49 ok, p50 **6.3 ms** (WAL allows readers) | 48/48 ok, p50 **6.6 ms** |
| Overdue market closed at | **3.047s** (stayed `open` past close while locked) | **0.034s** |
| Ledger integrity (`db.health`) | `ok=true`, sum=0, mismatches=0 | `ok=true`, sum=0, mismatches=0 |
| Event-loop freeze (`worker.py:147`) | **3,005.5 ms stall** (sync call = 2,955.1 ms) | (wrap in `asyncio.to_thread` eliminates stall) |

**What could NOT be reproduced here:**
1. Windows NTFS file-locking / antivirus / `synchronous=FULL` fsync latency.
2. Your actual database size (row counts, WAL size, fragmentation, query plan shifts).
3. Live external provider latency, 429 rate limits, TLS timeouts, or real LLM 40–50s stalls.
4. `uvicorn` / multi-tab real browser SSE + dev `<StrictMode>` traffic patterns.

---

## 8. Read-Only Windows Diagnostic Script

- **Script:** `diagnostics/esekoko_diag.ps1`
- **Privacy guarantees:** Strictly **read-only** (`sqlite3` URI `?mode=ro`). Excludes **all** names, phone numbers, emails, passwords, tokens, API keys, `config_encrypted`, LLM config, webhook secrets, messages, article text, and raw error strings (maps errors to safe class names like `database_is_locked`, `timeout`, `rate_limit_or_quota`, `other`).
- **How long it takes:** **~10–25 seconds**.
- **Exact commands to run on Windows:**
  ```powershell
  cd C:\dev\esekoko-markets
  powershell -ExecutionPolicy Bypass -File .\diagnostics\esekoko_diag.ps1
  ```
  *(If you copy the script to the project root, run `.\esekoko_diag.ps1`. Optionally pass `-DbPath "C:\path\to\isoko.db"`.)*
- **What to do while running:** Run it once during **normal active use** (while the app is running and at least one source/AI action is active, or right after seeing a lock error). Share back the generated `esekoko_diag_YYYYMMDD_HHMMSS.json` file.

### Optional Opt-In Instrumentation (NOT added — awaiting your approval)
If you want exact per-transaction lock-wait timings on your Windows machine during real usage, we can later add an opt-in `DEBUG_DB_LOCKS=1` wrapper in `app/db.py` that logs *only* caller function name, wait ms, held ms, and `locked` boolean (zero SQL params, zero PII/text). Wait until we review your `esekoko_diag_*.json` before deciding.

---

## 9. Three Proposals & Recommendation

### Option 1 — Smallest Safe Lock Fixes (Recommended First Step)
- **Changes:**
  1. Move LLM HTTP calls **outside** `with db.tx(con):` in `ai_draft_cluster`, `ai_conflict_check_cluster`, `run_kinyarwanda_benchmark`, and `worker.run_ai_jobs_step` (follow `app/push.py`: claim job → close tx → call LLM → write result in brief tx).
  2. Add in-flight dedupe lock per `(cluster_id, job_type)` so duplicate `ai-draft` clicks return existing job instead of stacking calls & double-billing.
  3. Move HTTP calls **outside** `with db.tx(con):` in `x_api.run_scheduled_poll` and `youtube_api.run_scheduled_poll`.
  4. Wrap `self.run_lifecycle_step()` in `await asyncio.to_thread(...)` (`app/worker.py:147`) and add a `worker_leases` check.
  5. Remove `lifecycle_tick(con)` from the 11 `GET` endpoints (worker already runs it every 1s) and stop opening unguarded 2nd `tx` in `except` blocks (`app/main.py:1639,1804`, `runner.py:272`, `connectors.py:340`).
  6. Add `WHERE lease_expiry <= ? OR lease_owner = ?` to `sync_jobs` claim (`app/main.py:1515`).
- **Effort:** Small (1–2 focused days). **Risk:** Low.
- **Fixes:** Eliminates long write locks, event-loop freezes, secondary lock errors, and double AI billing.
- **Leaves:** Unindexed hot tables, SportScore unchanged-row rewrites, `synchronous=FULL` NTFS fsyncs, Control Centre `AbortController`/N+1 `get_merge_candidates`, standalone worker missing callbacks.
- **How to prove on Windows:** Run `diagnostics/esekoko_diag.ps1` before/after + trigger `ai-draft` while placing a trade and checking SportScore live sync — verify zero `database is locked` in logs and fast API responses.

### Option 2 — Sound Single-Server SQLite Design (Stage 2, after Option 1)
- **Adds on top of Option 1:**
  1. SQLite tuning: run `PRAGMA journal_mode=WAL` once at `db.init` (not every connect), set `PRAGMA synchronous=NORMAL`, explicit `busy_timeout=15000`, add `timeout=15` to `backups.py` raw connects, move `evidence.store_raw_payload` disk write outside `tx`.
  2. Add missing secondary indexes via migration (`sync_jobs(source_id, job_type, next_run)`, `sessions(user_id, expires)`, `positions(market_id)`).
  3. Cache `PRAGMA table_info` column checks in `engine.py` instead of querying per order/fill.
  4. SportScore diff-only updates + exponential backoff on error + shared `httpx.Client` connection pool.
  5. Pass `sync_nba_games_fn` / `process_data_sources_fn` in standalone `worker.py:169` (or document embedded-only clearly).
  6. Frontend: add `AbortController` + stale request guard in `DiscoveryWorkspace.tsx`; batch-query `get_merge_candidates`; only open `/api/markets/stream` when signed in; turn `ai-draft` into async `202 Accepted` job polling (optional).
  7. Fix `db_adapter.py` global advisory lock before any future PG migration.
- **Effort:** Medium (3–5 days). **Risk:** Low–Medium (includes 1 additive index migration).
- **Fixes:** Eliminates remaining contention, NTFS fsync overhead, UI flicker/duplicates, SportScore spam, and slow settlement scans.
- **Leaves:** Single-writer ceiling of SQLite (still easily handles hundreds of concurrent readers and tens of trades/sec on SSD).
- **How to prove on Windows:** Zero `database is locked` over 24h normal use, `sync_runs_24h` error rate drops, `duration_p95_ms` drops, DB probe latency <5ms.

### Option 3 — Move to PostgreSQL
- **When/why:** Only when measured write throughput exceeds ~20–50 concurrent write tx/sec on SSD, or you need **multiple API servers** across machines, or high-availability replication.
- **What it solves:** Row-level locking across independent tables/markets/clusters (ONLY after removing `pg_advisory_xact_lock(7_290_041_101)` in `app/db_adapter.py`!).
- **What it does NOT solve:** Long LLM/HTTP calls inside transactions, event-loop blocking, double-firing frontend effects, SportScore rewrite spam, or missing dedupe.
- **Migration risk:** High without Git + extra local Windows service to install/maintain/backup. **Not justified by current evidence.**

### Recommended Staged Plan & Safe Non-Git Windows Delivery
1. **Now:** Run `diagnostics/esekoko_diag.ps1` on Windows and share the JSON back.
2. **Stage 1 (Option 1):** Deliver exact changed Python files only (`app/ai_pipeline.py`, `app/discovery_ops.py`, `app/sources/x_api.py`, `app/sources/youtube_api.py`, `app/worker.py`, `app/main.py`, `app/sources/runner.py`, `app/connectors.py`). **Zero schema migrations.**
3. **Stage 2 (Option 2):** Deliver tuning, additive index migration (safe `CREATE INDEX IF NOT EXISTS`), SportScore diffing/backoff, and `DiscoveryWorkspace.tsx` abort guard + frontend build.
4. **Windows backup & rollback procedure (preserves DB & `.env`):**
   - Stop the server cleanly.
   - Copy `isoko.db` (plus `-wal`/`-shm` if present) and `.env` to `C:\dev\backups\pre_stage1_YYYYMMDD\`.
   - Copy the replaced `.py` files to `C:\dev\backups\pre_stage1_YYYYMMDD\code\`.
   - Drop in the updated files (never overwrite `isoko.db` or `.env`).
   - Restart server and verify `/api/health` + `diagnostics/esekoko_diag.ps1`.
   - Rollback = stop server, restore the `.py` files from `code\` (and DB only if a Stage 2 migration needed reverting), restart.

---

## 10. Questions for You (Before Any Code Changes)

1. Can you run `diagnostics/esekoko_diag.ps1` on `C:\dev\esekoko-markets` and share the generated `.json` file?
2. On Windows, are you running **one** process (`WORKER_EMBEDDED=1`, default) or a separate `python -m app.worker` process as well?
3. How many data sources and active connectors are enabled right now, and roughly how large is `isoko.db` (and `isoko.db-wal`)?
4. Do you want us to start with **Stage 1 only** (smallest safe lock fixes, zero schema changes), or include **Stage 2** (SQLite tuning, indexes, SportScore diffing, frontend `AbortController`) right after reviewing your diagnostic JSON?
5. Would you like `ai-draft` to remain synchronous HTTP (with the DB lock released during the LLM call) or return immediately as a background job that the UI polls?
6. *(Optional)* Do you want the opt-in `DEBUG_DB_LOCKS=1` lock-timing logger added during Stage 1?

**Stopping here per your instructions — no application code, schema, config, or data has been modified. Awaiting your decision.**

---

## 11. Progress Update — Remediation Fixes & Verification (2027-01-01)

This addendum records the fixes applied after the live Chromium click-through, static check, worker health update, and full test re-runs.

### Bugs Fixed (Caught by Live Browser Click-Through)
1. **Missing `rss_atom` import in `app/main.py` (`NameError` in worker sources step):** Added `rss_atom` to `from .sources import (...)` so scheduled RSS/Atom polling runs cleanly without raising `NameError` every tick.
2. **Duplicate warning banner rendered `undefined`:** Aligned `frontend/src/control/controlApi.ts` (`DiscoverySourceDuplicateGroup`) and `frontend/src/control/components/DiscoveryWorkspace.tsx` to read `g.canonical_address` (with `g.address_key` fallback) instead of `g.address_key`. Verified in Chromium that the banner displays the real address (`rss-qa.xml`) and never prints `undefined`.
3. **Pausing an existing duplicate source returned `409 Conflict`:** Updated `PATCH /api/admin/v2/discovery/sources/{source_id}` in `app/discovery_ops.py` to snapshot canonical address keys before applying edits and call `_assert_no_duplicate_source` **only** when the address actually changes. Pause, resume, archive, delete, and unrelated edits (including saving the form with an unchanged URL) now always succeed on existing duplicates, while adding a duplicate or changing an address to collide with another active source still returns `409`.

### Static Check (`F821` / `F401`) Across `app/**/*.py`
- **`ruff` / `pyflakes` / `flake8` are not installed** in this container, so an AST-based scoped checker covering all `app/**/*.py` files was run instead.
- **Found before fixes:**
  - `F821` (5 occurrences, all in `app/main.py`): `rss_atom` at lines `802`, `803`, `847`, `5020`, `5023`.
  - `F401` (12 unused module-level imports): `app/discovery_ops.py:19` (`Request`), `app/main.py:31` (`backups`, `db_adapter`), `app/sources/bnr_fx.py:31` (`crosscheck`), `app/sources/nisr_cpi.py:15,17` (`datetime`, `json`), `app/sources/rpl_official.py:20,29` (`Decimal`, `crosscheck`), `app/sources/rse.py:16` (`InvalidOperation`), `app/sources/rss_atom.py:17` (`html`), `app/sources/x_api.py:30,33` (`httpx`, `runner`).
- **After fixes:** **`F821 = 0`**, **`F401 = 0`** across all implementation modules. (The only 13 remaining unreferenced imports reported by the AST script are the explicit `__all__` package re-exports in `app/sources/__init__.py`.)

### Worker Health & All-Sources Test
- **`app/worker.py`:** Persisted per-step success/failure state in `meta['worker_step_health']` (zero schema migration; skips steady-state writes while healthy). `get_worker_health()` now returns `step_health`, `degraded_steps`, and `worker_errors`, and sets `worker_status = "degraded"` whenever the heartbeat is fresh but any step has consecutive failures. Exposed in `/api/health` (`app/main.py`), `/api/admin/health/workers` (`app/control_centre.py`), and rendered in Control Centre (`ControlApp.tsx`, `HealthWorkspace.tsx`).
- **`tests/test_worker_all_sources.py` (3 new tests, local fakes only — zero live network):**
  - Runs the real `WorkerRuntime` and `build_worker_callbacks` with one enabled source of every scheduled type (`rss_atom`, `youtube_data_api`, `x_api`, `sportscore`), verifying zero exceptions, `worker_status == "healthy"`, `sync_runs` success rows for all 4 types, and ingested items for RSS/YouTube/X.
  - Verifies a repeatedly failing worker step marks `worker_status == "degraded"` with the step name and error message in both `get_worker_health()` and `/api/health`, then clears back to `"healthy"` on the next successful run.
  - Verifies pause, unrelated edits (including unchanged `feed_url`), archive, and delete all succeed on existing duplicates, while adding or changing an address to collide still returns `409`.

### UX Polish Fixes
- **Escape closes source dialogs:** Added an `Escape` `keydown` handler in `ModalShell` (`frontend/src/control/components/ui.tsx`) so pressing `Escape` cleanly closes Control Centre modals.
- **Item restore destination notice:** `POST /api/admin/v2/discovery/items/restore` now returns `restored_clusters` (`id`, `status`, `bucket`), and `DiscoveryWorkspace.tsx` displays where each restored cluster moved (e.g. `Restored 1 item(s). Story #1 moved to Needs Review.`).

### Verification Totals (Exact)
- **Backend (`./.venv/bin/pytest --tb=short --show-capture=no -q`):** `327 passed, 1 skipped, 1 warning in 216.15s (0:03:36)`
- **Frontend (`npm test`):** `220 pass, 0 fail` across `45` files (`2359 expect() calls`, `4.90s`)
- **Build & Typecheck (`compile_applet` + `lint_applet`):** Build succeeded; `tsc --noEmit` succeeded with zero errors
- **Playwright Chromium click-through (`node scripts/run-e2e.mjs tests/e2e/source-actions-and-awaiting.spec.ts`):** `1 passed (1.5m)` — verified duplicate banner shows `rss-qa.xml` (no `undefined`), Pause/Resume works on existing duplicate source `#1 QA Primary RSS`, `Escape` closes the Details/Edit modal, restore notice prints `Story #X moved to Needs Review.`, zero JS page errors, zero HTTP 5xx errors, and zero unexpected console errors (expected pre-login `401` and offline fetch `4xx` test-source errors ignored).


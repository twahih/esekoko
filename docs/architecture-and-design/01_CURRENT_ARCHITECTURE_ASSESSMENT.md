# A. Current Architecture Assessment

> **Evidence Tagging:** `[Verified]` indicates facts inspected directly in source files and AST/LOC scripts. `[Fixed Since Dec 31]` notes remediations applied relative to `reports/architecture-evaluation.md`.

---

## 1. Existing Component Inventory & Responsibilities `[Verified]`

| Layer | Primary Files & Measured Scale | Current Responsibilities & Coupling |
|---|---|---|
| **Edge / BFF** | `server.ts` (347 LOC), `Caddyfile`, `docker-compose.yml` | Express server on port `3000`; spawns `uvicorn --factory app.main:create_app` on `:8001` when `VITE_API_MODE=backend`; proxies `/api`, `/brand-*`, and SSE streams; serves `frontend/dist/index.html` and `frontend/dist/control.html`. |
| **Backend Mega-Closure** | `app/main.py` (**8,998 LOC**; `create_app()` = **7,695 LOC**, **218 nested functions**, **159 `@app.*` routes**, **494 SQL `.execute()` calls**, **130 tx blocks**, **69 Pydantic models**, **38 internal imports**) | Bootstraps FastAPI, CORS/CSRF/trusted-proxy/rate-limit middleware, `_build_worker_helpers` (556 LOC), market view queries, auth/OTP/TOTP, trading/orders/combos, portfolio/payments/webhooks, admin ops, suggestions, alerts, watchlist, metrics, and SPA catch-all—all sharing local closure state. |
| **Closure-Bound Route Modules** | `app/control_centre.py` (**5,285 LOC**, 46 nested funcs, 157 SQL calls, **only 7 `db.tx` blocks**), `app/discovery_ops.py` (**3,503 LOC**, 48 nested funcs, 158 SQL calls, 37 `tx` blocks), `app/discovery_public.py` (1,922 LOC, 15 nested funcs), `app/social.py` (1,415 LOC, 37 nested funcs, 103 SQL calls), `app/trading_ops.py` (1,050 LOC, 18 nested funcs) | Export `register_*_routes(app, conn, current, admin_roles, ...)` factories receiving closures from `create_app()`. Mix HTTP input parsing, authorization, raw SQL, transactions, and serialization inside nested closures. |
| **Core Trading & Money** | `app/engine.py` (1,135 LOC, 73 SQL calls), `app/lifecycle.py` (170 LOC), `app/payments.py` (336 LOC), `app/rbac.py` (334 LOC) | `engine.py` runs binary-contract CLOB matching (`PAYOUT = 100`), netting, cashout quoting, and settlement directly against `sqlite3`/adapter cursors and imports `db.post` and `push`. `payments.py` implements rail adapters behind `DynamicProvider`. `rbac.py` defines 12 roles and `CAPABILITY_ROLES`. |
| **Persistence & Dual-Dialect** | `app/db.py` (637 LOC), `app/pg.py` (872 LOC), `app/db_adapter.py` (412 LOC), `app/migrations.py` (**1,686 LOC**), `app/seed.py` (1,020 LOC) | SQLite schema is split across `db.py` `SCHEMA`, `migrations.py`, and ad-hoc `ALTER TABLE`/backfill loops in `db.init()`. PostgreSQL duplicates DDL (`POSTGRES_SCHEMA`, 79 tables) in `pg.py` and translates SQLite SQL via regexes (`translate_sql`, `TABLES_WITH_ID_PK`, `CompatRow`) in `db_adapter.py`. |
| **Workers & Connectors** | `app/worker.py` (423 LOC), `app/connectors.py` (413 LOC), `app/ai_pipeline.py` (1,634 LOC), `app/push.py`, `app/backups.py`, `app/sources/` (19 files) | `WorkerRuntime` executes 3 independent asyncio loops (`_lifecycle_loop`, `_ai_loop`, `_jobs_loop`) via `asyncio.to_thread` and `worker_leases`. `ai_pipeline.py` implements `BaseChatAdapter` subclasses with SSRF and monthly spend guardrails. `sources/*` ingest sports, macro, RSS, YouTube, and X. |
| **Consumer Frontend** | `frontend/src/App.tsx` (**3,946 LOC**), `HomeView.tsx` (2,935), `BetTicket.tsx` (1,994), `engine.ts` (**1,896**), `MarketDetailView.tsx` (1,722), `ComboBuilderModal.tsx` (1,483), `PortfolioView.tsx` (1,412), plus `api/`, `components/portfolio/` (10 files), `components/feedback/`, `discovery/` | Dual-mode SPA (`mock` vs `backend`) via `ExchangeServicesProvider`. Clean pockets (`api/`, `components/portfolio/`, `components/feedback/`) coexist with oversized view/controller files and direct imports of client-side `engine.ts` matching helpers. |
| **Control Centre Frontend** | `frontend/src/control/` (`controlApi.ts` **3,988 LOC**, `ControlApp.tsx` 602, `DiscoveryWorkspace.tsx` 2,683+, 23 workspace files) | Separate Vite SPA bundle (`control.html`). `controlApi.ts` bypasses `frontend/src/api/` contracts and aggregates every admin API domain in one file. |

---

## 2. Verified Import Cycles & Structural Weaknesses `[Verified]`

AST dependency inspection across `app/**/*.py` reveals **4 mutual import cycles** and deep fan-in/fan-out hubs:

```text
  [app.main] <───────(lazy import L402)─────── [app.worker]
   (38 internal imports)                        (9 internal imports)

  [app.db] <─────────────────────────────────> [app.migrations] (8 internal imports)
     ^                                              │
     └──────────> [app.engine] <────────────────────┘  (+ discovery_ops, connectors, liquidity)

  [app.connectors] <─────────────────────────> [app.evidence]
```

Key architectural risks observed in the codebase:
1. **Closure-Captured FastAPI Application:** Because `create_app()` (`app/main.py:1304–8998`) defines `conn`, `current`, `admin_roles`, `sha`, `attempts`, `pay`, and `cache` inside local scope and injects them into `register_*_routes(...)`, routes cannot be tested or mounted independently via FastAPI `APIRouter` and `app.dependency_overrides`.
2. **Inconsistent Dialect & Transaction Wiring:**
   - `app/payments.py:284` (`DynamicProvider._connector_for_rail`) calls `db.connect(self.settings.db_path)` directly instead of `db.open_connection(self.settings)`, bypassing PostgreSQL connector configuration and creating fresh `httpx` connections + OAuth tokens per call.
   - `app/worker.py:236, 259, 287, 320` also calls `db.connect(self.settings.db_path)` directly in worker step methods rather than `db.open_connection(self.settings)`.
   - `app/control_centre.py` runs 157 `.execute()` calls with only 7 `with db.tx(con):` blocks.
3. **Dual-Database Schema Drift & Regex SQL Rewriting:** Maintaining SQLite DDL across `db.py` + `migrations.py` + `db.init()` separately from `pg.py` (`POSTGRES_SCHEMA`), bridged by regex translation in `db_adapter.py` (`? -> %s`, `INSERT OR IGNORE`, `PRAGMA table_info`, hardcoded `TABLES_WITH_ID_PK` `RETURNING id`), hides dialect differences (`READ COMMITTED` MVCC vs. `BEGIN IMMEDIATE` serialization) and invites runtime drift.
4. **Domain Logic Duplication Across Python & TypeScript:** Binary CLOB math (`PAYOUT = 100`, matching, netting, `quoteCashout`) exists in both `app/engine.py` (1,135 LOC) and `frontend/src/engine.ts` (1,896 LOC) + `mockAdapter.ts` (3,290 LOC). While `vite.config.ts` replaces `mockAdapter.ts` with `mockStub.ts` in backend builds, `App.tsx` still imports `engine.ts` helpers directly.
5. **Process-Local Operational State:** `attempts = defaultdict(deque)` (`app/main.py:1370`) holds rate-limit counters in process memory rather than behind a shared interface (`cache.py` / Redis), which breaks under multi-worker API deployments.
6. **Concurrency Remediation Status:**
   - **`[Fixed Since Dec 31]`:** `WorkerRuntime` uses `asyncio.to_thread` across 3 isolated loops with `worker_leases` on lifecycle; `db_adapter.py` replaced the global `pg_advisory_xact_lock` with `psycopg_pool` + `lock_rows_for_update` (`SELECT ... FOR UPDATE`); `engine._table_columns` caches schema metadata; `lifecycle_tick(con)` was removed from `GET` endpoints (now invoked on 5 write paths in `app/main.py:7753–7933`).
   - **`[Open Structural Debt]`:** Hot-path read composition (`market_view()` and `get_merge_candidates` N+1 loops), `app/main.py`/`control_centre.py`/`App.tsx` concentration, closure coupling, and dual-schema maintenance remain unresolved.

---

## 3. Existing Investments Worth Preserving `[Verified]`

- **Ledger & Collateral Guarantees (`app/db.py`, `app/pg.py`, `app/engine.py`):** Integer RWF accounting, append-only `ledger` / `market_audit` / `admin_audit` database triggers, `CHECK (balance >= 0)`, pre-funded binary pairing (`YES + NO = 100 RWF`), and 2-admin maker/checker separation (`app/rbac.py`).
- **OOP Strategy/Adapter Pattern (`app/ai_pipeline.py`):** Clean `BaseChatAdapter` polymorphism, SSRF validation, prompt delimiters, monthly USD spend caps, and secret redaction.
- **Outbox Dispatch Pattern (`app/push.py`):** Short claim transaction -> lock release -> external HTTP -> short ack transaction.
- **Frontend Modular Pockets (`frontend/src/api/`, `components/portfolio/`, `components/feedback/`):** Typed `contracts/`, `ExchangeServicesContext`, and the 10-file `portfolio/` feature decomposition establish the exact pattern to scale across the rest of the UI.
- **Dual Deployment Topology (`server.ts`, `docker-compose.yml`):** Simple SQLite pilot (`WORKER_EMBEDDED=1`) with an explicit `--profile scale` PostgreSQL/Redis path.

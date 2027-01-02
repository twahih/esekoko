# G. Evolution Roadmap

Migration must proceed **incrementally along live seams**—preserving `isoko.db`, existing HTTP contracts, and green backend/frontend test suites (`327` pytest / `220` frontend tests) at every stage.

---

## 1. Staged Migration Plan

### Stage 0 — Hygiene, Dialect Consistency & Guardrails *(1–2 Weeks | Low Risk)*
- Route `app/worker.py` and `app/payments.py` (`DynamicProvider._connector_for_rail`) through `db.open_connection(settings)` instead of hardcoding `db.connect(settings.db_path)`.
- Wrap all remaining mutations in `app/control_centre.py` in explicit short write transactions.
- Extract rate-limit state out of `app/main.py` closure into a `RateLimiter` port (`InMemory` / `Redis`).
- Add `import-linter` and `eslint-plugin-boundaries` checks in warning mode to track cycles and layer violations.

### Stage 1 — Break Cycles & Replace Closure Factories with `APIRouter`s *(2–3 Weeks | Low–Medium Risk)*
- Create `app/container.py` holding initialized `Settings`, DB pools, cache, rate limiter, and shared FastAPI `Depends()` providers (`get_uow`, `current_user`, `require_capability`).
- Break `main <-> worker` cycle by wiring `worker_main.py` directly from `container.py`.
- Break `db <-> migrations <-> engine/discovery_ops` cycle by moving migration execution strictly to app startup/CLI bootstrap.
- Unpack closure routes out of `create_app()` (`app/main.py:1304–8998`), `control_centre.py`, `discovery_ops.py`, `discovery_public.py`, `social.py`, and `trading_ops.py` into stateless FastAPI `APIRouter` modules.

### Stage 2 — Extract Domain Cores, Application Services & Outbox *(3–5 Weeks | Medium Risk)*
- Split `app/engine.py` and `app/lifecycle.py` into pure `domain/` calculation/state-machine modules + `application/` handlers (`UnitOfWork`) + `infrastructure/` SQL repositories.
- Introduce unified `outbox_events` table + worker relay (`claim -> release -> dispatch -> ack`) for notifications, webhooks, price alerts, and push dispatches.
- Enforce pooled `httpx.Client` reuse and transaction-free HTTP boundaries across all `ingestion` connectors and `payments`.

### Stage 3 — Unify Dual-Database Schema & Retire Regex SQL Translation *(2–3 Weeks | Medium–High Risk)*
- Consolidate SQLite (`db.py` + `migrations.py` + `db.init()` backfills) and PostgreSQL (`pg.py`) into one Alembic migration baseline.
- Replace `db_adapter.translate_sql` regex rewrites (`TABLES_WITH_ID_PK`, `INSERT OR IGNORE`, `CompatRow`) context-by-context with explicit SQLAlchemy Core / dialect-clean repositories using explicit `SELECT ... FOR UPDATE` on PostgreSQL.

### Stage 4 — Decompose Frontend Monoliths *(2–4 Weeks | Low–Medium Risk)*
- Consolidate `controlApi.ts` (3,988 LOC) and `discoveryApi.ts` into `frontend/src/api/domains/*` over the shared `HttpClient`.
- Decompose `App.tsx` (3,946 LOC), `HomeView.tsx` (2,935 LOC), `BetTicket.tsx` (1,994 LOC), and `MarketDetailView.tsx` (1,722 LOC) into domain feature slices modeled on `components/portfolio/`.
- Remove direct `App.tsx` imports of `frontend/src/engine.ts` so backend responses remain the sole source of truth in production.

### Stage 5 — Future Service Extraction Path *(Only When Triggered)*

| Context | Extractable Later? | Concrete Extraction Trigger | Architectural Reason |
|---|---|---|---|
| **`discovery` + AI Pipeline** | **Yes (1st candidate)** | High LLM/clustering CPU load or independent editorial ML cadence | Communicates via outbox events and soft links; zero synchronous trade coupling. |
| **`ingestion` (Sources & Connectors)** | **Yes (2nd candidate)** | High-frequency sports/social feeds or dedicated egress IP allowlisting | Pure async polling producing `ObservationRecorded` / `GameUpdated` events. |
| **`social` & Push/Alerts** | **Yes (3rd candidate)** | High SSE/chat fanout exceeding monolith connection capacity | Downstream consumer of `Market`/`Order` outbox events. |
| **`trading` + `clearing`** | **Keep Together (ACID Core)** | Only offload read projections or external payment gateway proxy | Order matching, balance reservation, netting, and ledger posting require single-transaction atomicity; splitting creates distributed double-spend and reconciliation risk. |

---

## 2. Migration Risks & Mitigations

- **Financial Invariant Regression:** Run ledger/settlement invariant test suites (`ledger_sum == 0`, zero negative balances, settlement payout parity) across captured order-book scenarios before and after extracting each slice from `app/engine.py`.
- **Live SQLite -> Alembic Upgrade Drift:** Stamp existing `schema_migrations` databases cleanly via an idempotent baseline revision check and test upgrades against copies of real `isoko.db` files before release.
- **Half-Migrated Dual Patterns:** Flip `import-linter` and `eslint-plugin-boundaries` from report-only to CI-blocking for each bounded context immediately once its Stage 1–2 migration completes.

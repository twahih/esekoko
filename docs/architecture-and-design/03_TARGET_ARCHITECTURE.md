# C. Proposed Target Architecture

## 1. High-Level Architecture Diagram

```text
+----------------------------------------------------------------------------------------+
|                                CLIENT & BFF LAYER                                      |
|  Consumer SPA (frontend/src/apps/consumer)   Control Centre SPA (apps/control)         |
|    - Feature Slices + Thin Shell               - Role-Gated Ops Workspaces             |
|    - Unified Domain SDK Clients + SSE          - Unified Control SDK Client            |
+-------------------------------------------+--------------------------------------------+
                                            | HTTPS / JSON / SSE (Caddy / server.ts BFF)
                                            v
+========================================================================================+
|                        BACKEND MODULAR MONOLITH (FastAPI + Worker)                     |
|                                                                                        |
|  ENTRYPOINTS (HTTP APIRouters, SSE Read Feeds, Worker CLI — zero business logic)       |
|                                                                                        |
|  BOUNDED CONTEXT MODULES (Strict internal layers; cross-context via Ports / Outbox)    |
|   +--------------+  +--------------+  +----------------+  +-------------------------+  |
|   |   identity   |  |   markets    |  |    trading     |  |        clearing         |  |
|   | auth, KYC,   |  | catalog,     |  | CLOB matching, |  | double-entry ledger,    |  |
|   | sessions,    |  | lifecycle,   |  | risk, combos,  |  | wallets, payment rails, |  |
|   | RBAC         |  | determinations| | liquidity MM   |  | settlement payouts      |  |
|   +--------------+  +--------------+  +-------+--------+  +------------+------------+  |
|                                               |  ACID Port (same UoW)  |               |
|                                               +----------------------->+               |
|   +--------------+  +--------------+  +----------------+  +-------------------------+  |
|   |   discovery  |  |  ingestion   |  |     social     |  |        control          |  |
|   | clusters,    |  | sources,     |  | posts, chat,   |  | admin facades, 2A       |  |
|   | watch, AI    |  | connectors,  |  | alerts,        |  | governance, API keys,   |  |
|   | ChatAdapters |  | observations |  | moderation     |  | health, webhooks        |
|   +--------------+  +--------------+  +----------------+  +-------------------------+  |
|                                                                                        |
|  PLATFORM KERNEL (Money/Price types, UnitOfWork SQLite/PG, Outbox, RateLimiter, Crypto)|
+===========================================+============================================+
                                            |
           +--------------------------------+-------------------------------+
           v                                v                               v
+---------------------+       +--------------------------+      +------------------------+
| SQLite (WAL) OR     |       | Outbox & Worker Loops    |      | External Providers     |
| PostgreSQL (Pool)   |       | (Claim->Release->IO->    |      | MoMo/Airtel/Bank/Card  |
| Unified Alembic     |       |  Commit short tx)        |      | LLMs / SportScore / X  |
+---------------------+       +--------------------------+      +------------------------+
```

---

## 2. Dependency & Data-Access Rules

### Inside Each Context (Hexagonal Rule)
1. **`domain/`**: Pure Python (`stdlib` + `platform.money`). Zero imports from `fastapi`, `sqlite3`, `psycopg`, `httpx`, or `infrastructure/`.
2. **`ports/`**: `Protocol` / `ABC` interfaces defining repository and external service contracts owned by that context.
3. **`application/`**: Command/Query handlers executing inside `with uow:`. Loads domain state via ports, invokes domain rules, records outbox events in the same transaction, commits.
4. **`infrastructure/`**: Implements DB repositories (SQLite WAL + PostgreSQL `psycopg_pool`) and HTTP adapters (`httpx.Client` connection pooling + SSRF guards).
5. **`api/`**: Stateless FastAPI `APIRouter`s injected via `Depends()`. Maps validated Pydantic DTOs to application calls and translates `DomainError`s via shared exception handlers.

### Across Contexts (Modular Monolith Rule)
- **Table Ownership:** No module may `INSERT`, `UPDATE`, `DELETE`, or `JOIN` directly against another context’s tables.
  - *Exception — Read Projections (CQRS-lite):* High-volume read endpoints (`/api/markets`, `/api/markets/stream`, `/api/admin/v2/overview`) use dedicated batched SQL `queries.py` read models to avoid N+1 query loops (such as `market_view()` and `get_merge_candidates`).
  - *Co-Transaction Invariant:* `trading` coordinates collateral holds and fills with `clearing` through `ClearingTxPort` sharing the **same** `UnitOfWork` transaction so `ledger_sum == 0` and `balance >= 0` never drift.
- **PostgreSQL vs. SQLite Parity:** Eliminate `db_adapter.translate_sql` regex translation over time. Use explicit dialect-safe queries and enforce `SELECT ... FOR UPDATE` inside PostgreSQL write repositories for balance, position, order, and lease rows.

---

## 3. Worker, Outbox & Frontend Boundaries

- **Unified Container Bootstrap:** Both FastAPI (`app/main.py`) and standalone/embedded workers (`app/worker_main.py`) resolve dependencies from `app/container.py`, guaranteeing identical source/NBA/lifecycle/AI/push behavior in both `WORKER_EMBEDDED=1` and `WORKER_EMBEDDED=0`.
- **Transactional Outbox (`outbox_events`):** Domain events (`OrderFilled`, `MarketSettled`, `PriceAlertTriggered`, `WebhookRequested`) are written atomically inside the committing transaction and relayed asynchronously outside any DB write lock (`claim -> release -> external I/O -> mark processed`).
- **Frontend Boundaries:** Unify `discoveryApi.ts` and `controlApi.ts` under `frontend/src/api/domains/*` sharing one `HttpClient` (with CSRF, auth, and `AbortController` helpers). Move state and side-effects out of `App.tsx` into domain feature hooks, keeping server APIs as the single source of truth for matching and portfolio math in backend builds.

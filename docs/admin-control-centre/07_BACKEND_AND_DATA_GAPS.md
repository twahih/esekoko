# 07 — Backend, API & Data Gap Analysis (Updated after M0)

> **Status Update (M0 Complete):** Milestone 0 implemented the backend operational foundations in `app/control_centre.py`, `app/migrations.py` (**Migration 24**: `control-centre-indexes-and-audit-fields`), `app/db.py`, `app/pg.py`, and targeted audit hooks in `app/main.py`. Zero existing marketplace/matching/ledger/two-admin semantics were changed, and all legacy `/api/admin/*` response shapes remain intact.

---

## 1. Screen-to-API Coverage Matrix (Post-M0)

| Control Centre Domain | Legacy Endpoints (Preserved) | New M0 Endpoints / Foundations | Status & Remaining Gaps |
| :--- | :--- | :--- | :--- |
| **Sign-In & TOTP** (`/control/login`) | `POST /api/admin/login`, `GET /api/admin/me`, `POST /api/admin/totp/{setup,enable}` | — | **Existing & verified.** Future: admin session revocation list & step-up `admin_2fa_verified_at`. |
| **Command Overview** (`/control`) | `GET /api/admin/overview`, `/dashboard`, `/metrics` | — | **Backend ready; FE unused.** Future: real SQL bucketed 7d/30d `/trends` series. |
| **Markets Catalog** (`/control/markets`) | `GET /api/admin/markets`, `POST /api/admin/markets`, `/events`, `/import` | **`GET /api/admin/v2/markets`** (cursor paginated, status/category/source/event/real_money filters, batched `open_order_count` & `trade_volume_contracts`) | **M0 implemented.** Future: dedicated RPL drift endpoint (`GET /api/admin/rpl/matches`). |
| **Market Detail** (`/control/markets/:id`) | `GET /api/markets/{id}`, `PUT /api/admin/markets/{id}`, `/{clone,schedule,open,pause,resume,close,clarifications}` | Pause/close/MPC-halt now write `orders_cancelled` & before/after state to `admin_audit` | **M0 improved.** Future: dry-run order-cancel preview endpoint & human vs bot summary. |
| **Trading Operations** (`/control/trading`) | `GET /api/admin/risk`, `POST /api/admin/risk/{limits,emergency-stop}`, `/liquidity/*` | **`GET /api/admin/orders`**, **`GET /api/admin/trades`** (cursor paginated, `bot_only` / `is_bot` flags, deterministic `id DESC`) | **M0 implemented.** Future: admin single-order cancel endpoint if policy permits. |
| **Users & Accounts** (`/control/users`) | `GET /api/admin/users?q=`, `/users/{id}`, `/{limits,suspend}`, `/kyc/{id}/{decision}` | **`GET /api/admin/v2/users`** (cursor paginated `(created, id)` or `id`, `kyc_status`/`role`/`is_admin`/`suspended`/date filters, phone masking for `read_only`) | **M0 implemented.** Future: aggregate user investigation endpoint (trades/disputes/support) & persisted KYC rejection reason column. |
| **Suggestions** (`/control/suggestions`) | `GET /api/suggestions`, `PATCH /api/suggestions/{id}`, `/interest` | — | **Existing.** Future (M1/M2): add `'Tech & business'` in `AdminSuggestionsView.tsx`, optional `assigned_to`. |
| **Resolutions & Disputes** (`/control/resolutions`) | `GET /api/admin/determinations/pending`, `POST /api/admin/markets/{id}/{determine,determinations/*,disputes/*}` | **`GET /api/admin/determinations`**, **`GET /api/admin/disputes`** (cursor paginated across all statuses & markets) | **M0 implemented.** |
| **Financial Integrity** (`/control/finance`) | `GET /api/admin/finance`, `POST /api/admin/reconcile`, `/adjustments/*` | **`GET /api/admin/ledger`**, **`GET /api/admin/ledger/{id}`** (sibling `ref` correlation), **`GET /api/admin/payments`**, **`GET /api/admin/adjustments`**, **`GET /api/admin/finance/investigations`**; `reconcile` & adjustments audited in `admin_audit` | **M0 implemented.** Future: bounded audited CSV export. |
| **Moderation & Support** (`/control/moderation`) | `GET /api/admin/moderation/queue`, `POST /api/admin/moderation/*`, `GET /api/admin/support/messages` | **`GET /api/admin/moderation/audit`** (cursor-paginated read-back from `admin_audit`) | **M0 implemented.** Future: refactor `AdminModerationTab.tsx` off raw `fetch()`, paginate queue/support. |
| **Data Sources & Evidence** (`/control/sources`) | `GET/POST/PUT /api/admin/data-sources*`, `/connectors*`, `/sources/*/run`, `/observations`, `/automation-gates*`, `/bnr/mpc-halt`, `/evidence/{capture,id}` | **`GET /api/admin/v2/observations`** (batched `market_links`), **`GET /api/admin/v2/data-sources/{id}/runs`**, **`GET /api/admin/evidence`** (no body blob), **`POST /api/admin/evidence/{id}/verify`** (audited) | **M0 implemented.** Future: freshness SLA config. |
| **Platform Health** (`/control/health`) | `GET /api/health`, `GET /api/admin/readiness`, `GET /api/admin/metrics` | **`GET /api/admin/health/workers`**, **`/push`**, **`/backups`**, **`/sources`**, **`/postgres`** | **M0 implemented.** Missing instrumentation reported honestly (`heartbeat_history`, `restore_drill_history`, `offsite_upload_ledger` = `not_instrumented`). |
| **Governance & Audit** (`/control/governance`) | `GET /api/admin/roles`, `POST /api/admin/users/{id}/role`, `GET /api/admin/audit`, `/webhooks*`, `/api-keys*`, `/settings*` | **`GET /api/admin/v2/audit`** (`admin`/`market`/`all`), **`GET /api/admin/webhooks/{id}/deliveries`**, **`GET /api/admin/api-keys/{id}/usage`**; `admin_audit` extended with `reason`, `outcome`, `before_json`, `after_json`, `request_id` | **M0 implemented.** Future: admin directory filter, step-up TOTP, 6→10 RBAC split. |
| **Global Search** (`Ctrl+K`) | *None* | **`GET /api/admin/search?q=&types=&limit=`** (permission-aware across 10 entity types, exact ID/ref lookup, phone masked) | **M0 implemented.** |

---

## 2. M0 Pagination & Search Conventions

- **Response envelope:**
  ```json
  {
    "items": [],
    "page": { "mode": "cursor", "limit": 50, "returned": 0, "has_more": false, "next_cursor": null, "total": 0 },
    "sort": "id_desc",
    "filters": {}
  }
  ```
- **Cursor pagination:** Keyset encoded as URL-safe base64 JSON (`{"id": <int>}` for `id DESC`, or `{"ts": <float>, "id": <int>}` for `(created DESC, id DESC)` / `(closes_at, id)`). Always fetches `limit + 1` rows to compute `has_more` accurately with zero silent truncation.
- **Validation:** `limit` bounded to `1..100` (`1..50` for search). Malformed cursors, unknown enum filters, unknown search types, empty/oversized queries (`>120` chars), and inverted time ranges (`from > to`) return `HTTP 400`.
- **Global search permissions:**
  - `owner` and `read_only`: all 10 types (`users`, `markets`, `orders`, `trades`, `disputes`, `determinations`, `ledger`, `payments`, `suggestions`, `audit`); phone masked for `read_only`.
  - `support`: `markets`, `suggestions`, `users` (unmasked phone).
  - `finance`: `markets`, `suggestions`, `ledger`, `payments`.
  - `resolver`: `markets`, `suggestions`, `determinations`, `disputes`.
  - `market_creator`: `markets`, `suggestions`.
  - Excluded types are explicitly returned in `excluded_by_permission`.

---

## 3. Migration 24 Index Inventory (SQLite + PostgreSQL Parity)

Added in `app/migrations.py` (`@migration(24, "control-centre-indexes-and-audit-fields")`) and mirrored identically in `app/pg.py`:

| Index | Table & Columns | Supported Query / Access Pattern |
| :--- | :--- | :--- |
| `ix_users_created_id` | `users (created DESC, id DESC)` | `/api/admin/v2/users` cursor pagination |
| `ix_users_kyc_status` | `users (kyc_status, id)` | KYC review queue filter & count |
| `ix_markets_status_closes` | `markets (status, closes_at, id)` | `/api/admin/v2/markets` status filter + `closes_asc/desc` sort |
| `ix_markets_category_status` | `markets (category, status, id)` | Category + status facet filtering |
| `ix_orders_created_id` | `orders (created DESC, id DESC)` | Global order supervision ordering |
| `ix_orders_status_id` | `orders (status, id DESC)` | Open/filled/cancelled order filtering |
| `ix_trades_market_id` | `trades (market_id, id DESC)` | Per-market trade tape & volume rollup |
| `ix_trades_created_id` | `trades (created DESC, id DESC)` | Global trade tape & `trades_24h` metric |
| `ix_ledger_user_id` | `ledger (user_id, id DESC)` | User ledger explorer & balance parity subquery |
| `ix_ledger_account_id` | `ledger (account, id DESC)` | System account ledger explorer & parity check |
| `ix_ledger_created_id` | `ledger (created DESC, id DESC)` | Date-bounded ledger explorer |
| `ix_ledger_kind_id` | `ledger (kind, id DESC)` | Movement-kind filtering |
| `ix_ledger_ref` | `ledger (ref)` | Reference traceability, sibling lookup, unbalanced/missing ref checks |
| `ix_payments_status_created` | `payments (status, created DESC, id DESC)` | Pending payment triage & filtered pagination |
| `ix_payments_user_id` | `payments (user_id, id DESC)` | Per-user payment lookups |
| `ix_settlement_adjustments_status` | `settlement_adjustments (status, id DESC)` | Global pending/approved adjustment queue |
| `ix_determinations_status_proposed` | `determinations (status, proposed_at, id)` | Pending approval queue & global resolution history |
| `ix_disputes_status_created` | `disputes (status, created DESC, id DESC)` | Cross-market dispute queue |
| `ix_admin_audit_target` | `admin_audit (target_type, target_id, id DESC)` | Entity-scoped audit lookup |
| `ix_admin_audit_actor` | `admin_audit (actor_id, id DESC)` | Actor-scoped audit lookup |
| `ix_admin_audit_action` | `admin_audit (action, id DESC)` | Action filtering & `/api/admin/moderation/audit` |
| `ix_market_audit_created_id` | `market_audit (created DESC, id DESC)` | Global chronological market audit pagination |
| `ix_market_audit_actor` | `market_audit (actor_id, id DESC)` | Actor-scoped market audit lookup |
| `ix_sync_runs_source_id` | `sync_runs (source_id, id DESC)` | Paginated per-source run history |
| `ix_webhook_deliveries_webhook_id` | `webhook_deliveries (webhook_id, id DESC)` | Paginated per-webhook delivery history |
| `ix_observations_source_id` | `observations (source, id DESC)` | Source-filtered observations pagination |
| `ix_observations_series_id` | `observations (series_code, id DESC)` | Series-filtered observations pagination |
| `ix_raw_payloads_fetched_id` | `raw_payloads (fetched DESC, id DESC)` | Paginated evidence archive list |
| `ix_push_deliveries_status` | `push_deliveries (status, id DESC)` | Failed/invalid push delivery triage |

**Intentionally omitted to avoid redundant write overhead:** `api_key_usage` (PK `(key_id, minute)` already covers per-key window lookups) and `worker_leases` (tiny table, PK `job_name`).

---

## 4. PostgreSQL Compatibility Status (Honest 5-Point Assessment — Post-M6/M7)

1. **Schema & migration compatibility:** Defined in `app/pg.py` (`POSTGRES_SCHEMA`, 61 tables, append-only triggers on `ledger`, `admin_audit`, `market_audit`, structured M24 `admin_audit` columns, and M25 `sessions.admin_2fa_verified_at`). `app/migrate_to_pg.py` preserved intact.
2. **Index parity:** All 29 Migration 24 indexes are mirrored identically in `app/pg.py` (verified via automated test in `tests/test_control_centre_m0.py`).
3. **Query compatibility:** SQLite-style idioms (`?`, `INSERT OR IGNORE`, `PRAGMA table_info`, `PRAGMA journal_mode`, `PRAGMA integrity_check`, `BEGIN IMMEDIATE`, serial `RETURNING id`) are translated at runtime by `app/db_adapter.py` (covered by offline unit tests in `tests/test_pg_integration.py`).
4. **Application request-path integration:** **Integrated via `app/db_adapter.py`.** `app/db.py` (`open_connection(settings)`, `init_for_settings(settings)`, dialect-aware `tx()`), `app/config.py`, and `app/main.py` route requests through the adapter when `DB_BACKEND=postgres` (with optional `psycopg_pool.ConnectionPool`). `DB_BACKEND=sqlite` remains the default. Reported honestly in `GET /api/admin/health/postgres`.
5. **Transaction & concurrency correctness on PG:** **Not yet verified on a live PostgreSQL 16 instance.** Run `pytest tests/test_pg_integration.py` with `TEST_DATABASE_URL` set before enabling `DB_BACKEND=postgres` in production.

---

## 5. Remaining Backend Gaps (Post-M7)
- `GET /api/admin/trends` (real SQL bucketed 7d/30d metrics).
- `GET /api/admin/rpl/matches` (admin fixture-drift & kickoff-diff summary).
- Bounded, audited CSV export endpoints for ledger, users, and audit logs.
- Persistent backup/restore-drill history table (`backup_runs`) so restore drills survive beyond CLI stdout.
- Worker heartbeat history persistence (beyond current `worker_leases`).
- Paginated admin moderation queue & support inbox endpoints (`social.py`).
- Live PostgreSQL 16 concurrency execution of `tests/test_pg_integration.py` (`TEST_DATABASE_URL`).

---

## 6. What Must NOT Change
- Matching engine semantics (`app/engine.py`).
- Append-only double-entry ledger accounting and collateral lock math.
- Two-admin determination rule, non-trader rule, and 24-hour dispute freeze (`app/lifecycle.py`).
- PostgreSQL schema-parity contract (`app/pg.py`, `app/migrate_to_pg.py`).
- Real-money eligibility default (`real_money_eligible = 0`).

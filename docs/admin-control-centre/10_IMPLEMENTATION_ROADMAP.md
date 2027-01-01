# 10 — Implementation Roadmap & Risk Plan (Updated after M0)

> **Status:** **Milestones 0–7 implemented** — all 11 Control Centre domains (M0–M5), the PostgreSQL request-path adapter (M6; live PG 16 concurrency run pending an external PG instance), and the 10+1 institutional RBAC matrix with TOTP step-up governance (M7) are in place.
>
> **Preservation:** Existing backend invariants, matching engine, collateral accounting, two-admin approval, non-trader rule, dispute freeze, `bnr_cbr` always-manual lock, legacy `resolver` compatibility, `AdminOpsView`, and public marketplace flows remain intact. `DB_BACKEND=sqlite` stays the default.

---

## 1. Phased Implementation Sequence

### Milestone 0 — Database Indexes & Non-Breaking Backend Foundation (**DONE**)
- **Delivered:**
  - Migration 24 (`control-centre-indexes-and-audit-fields`) in `app/migrations.py`, fresh schema in `app/db.py`, and exact index/column parity in `app/pg.py` (29 operational indexes + `admin_audit` `reason`, `outcome`, `before_json`, `after_json`, `request_id` + idempotent append-only triggers).
  - Modular `app/control_centre.py` registered from `app/main.py` with backward-compatible cursor-paginated endpoints: `/api/admin/v2/users`, `/v2/markets`, `/orders`, `/trades`, `/ledger`, `/ledger/{id}`, `/payments`, `/adjustments`, `/determinations`, `/disputes`, `/v2/audit`, `/moderation/audit`, `/v2/observations`, `/v2/data-sources/{id}/runs`, `/webhooks/{id}/deliveries`, `/evidence`, `/evidence/{id}/verify`.
  - Permission-aware global search (`GET /api/admin/search`).
  - Financial integrity investigation endpoint (`GET /api/admin/finance/investigations`).
  - Operational visibility endpoints (`/api/admin/api-keys/{id}/usage`, `/health/workers`, `/health/push`, `/health/backups`, `/health/sources`, `/health/postgres`).
  - High-priority audit gaps closed (`reconcile-run`, `mpc-trading-halt`, `market-paused`, `market-closed`, `ledger-adjustment-proposed`, `ledger-adjustment-approved`).
  - Test evidence: `tests/test_control_centre_m0.py` (5 passed) + full backend suite (`186 passed, 1 warning`).
- **Explicitly deferred out of M0:** Frontend redesign (`control.html`), RBAC 6→10 expansion, CSV exports, backup/heartbeat history tables, PostgreSQL request-path integration.

### Milestone 1 — Dedicated `/control` Shell, Routing & Auth Gate (**DONE**)
- **Delivered:**
  - Separate Vite multi-page entry (`frontend/control.html` → `frontend/dist/control.html`) sharing `HttpClient` + CSRF/cookie session handling; release verifier checks both `index.html` and `control.html`.
  - Dedicated Control Centre shell (`AppShell` with dark-slate `#0F172A` sidebar covering all 11 primary domains in 4 operational groups, collapsible rail + mobile drawer, `BreadcrumbBar`, conditional `EmergencyStopBanner`).
  - Dedicated `/control/login` auth gate supporting password + TOTP verification and first-time TOTP enrollment (`/api/admin/totp/setup`, `/api/admin/totp/enable`).
  - Global `Ctrl+K` / `Cmd+K` `CommandPalette` wired to permission-aware `GET /api/admin/search` (displaying `excluded_by_permission` when applicable).
  - Live `Command Overview` (`/control`) backed by real `GET /api/admin/metrics`, `GET /api/admin/settings`, and `/api/admin/health/*`; read-only M0 preview views for the remaining 10 domains without fabricated metrics.
  - Server-side `/control` and `/control/*` serving in both `app/main.py` and `server.ts` (production static + Vite dev middleware), keeping legacy `AdminOpsView` intact.
  - Test evidence: `tests/test_control_centre_m1.py` + full backend suite (`188 passed, 1 warning`), `frontend/src/__tests__/control-shell.test.tsx` + full frontend suite (`85 pass, 0 fail`), `tsc --noEmit` exit 0, `npm run build` release verifier OK.

### Milestone 2 — Command Overview, Markets & Suggestions (**DONE**)
- **Delivered:**
  - Full `/control/markets` cursor-paginated catalog (`GET /api/admin/v2/markets`) with status/category/search/sort filters and CSV draft import modal (`POST /api/admin/markets/import`).
  - `/control/markets/new` draft creation form (EN/RW/FR, all 6 categories, event linking, policies, suggestion prefill).
  - `/control/markets/events` Event Groups listing & creation modal (`GET /api/events`, `POST /api/admin/events`).
  - `/control/markets/nba` NBA Schedule, bulk publish (`POST /api/admin/nba/markets/publish`), and owner live position cap (`POST /api/admin/nba/live-risk`).
  - `/control/markets/rpl` RPL matchday fixture supply (`GET /api/rpl/matches`) with operator-triggered dry-run/write ingestion (`POST /api/admin/sources/rpl/run`).
  - `/control/markets/:id` Market Detail & Lifecycle Workspace (`Schedule`, `Open`, `Pause`/`Close` with resting-order impact confirmation modal, `Resume`, `Clone`, trilingual `Clarification`, plus `Overview`, `Order book`, `Trades`, `Resolution`, `Audit` tabs).
  - `/control/suggestions` split-pane intake queue with all 6 categories (including `'Tech & business'`), backend-matched transition controls, internal/public notes, history, and `Convert to market draft` prefill.
  - Test evidence: `frontend/src/__tests__/control-m2.test.tsx` + full frontend suite (`89 pass, 0 fail`), `tsc --noEmit` exit 0, `npm run build` release verifier OK.

### Milestone 3 — Resolution & Dispute Centre + Financial Integrity (**DONE**)
- **Delivered:**
  - `/control/resolutions`, `/control/resolutions/disputes`, `/control/resolutions/overdue`, and `/control/resolutions/:marketId` split-pane workspace (`ResolutionsWorkspace.tsx`) wired to `GET /api/admin/determinations`, `POST /api/admin/markets/{id}/determine`, `approve`, `reject`, `POST /api/admin/determinations/approve-bulk`, `GET /api/admin/disputes`, and `POST /api/admin/markets/{id}/disputes/{id}` with client-side self-approval disables mirroring the server-enforced two-admin rule and dispute freeze.
  - `/control/finance`, `/control/finance/ledger`, `/control/finance/payments`, and `/control/finance/adjustments` workspace (`FinanceWorkspace.tsx`) wired to `GET /api/admin/finance/investigations`, `GET /api/admin/finance`, `POST /api/admin/reconcile`, `GET /api/admin/ledger`, `GET /api/admin/ledger/{id}` (slide-over detail drawer with sibling lines, net balance, and linked payment/adjustment), `GET /api/admin/payments`, and `GET/POST /api/admin/adjustments` two-admin flow.
  - Extended `ControlApi` with full typed M3 contracts and CSRF-protected mutations.
  - Test evidence: `frontend/src/__tests__/control-m3.test.tsx` + full frontend suite (`91 pass, 0 fail`, `852 expect()` calls across `17` files), `tsc --noEmit` exit 0, `npm run build` release verifier OK (`frontend/dist/control.html` `1.04 kB`, JS `control-D4NiIhqH.js` `281.16 kB`, CSS `control-DmRT3b-I.css` `88.03 kB`).

### Milestone 4 — Users, Trading Supervision & Moderation (**DONE**)
- **Delivered:**
  - `/control/users`, `/control/users/kyc`, and `/control/users/:userId` workspace (`UsersWorkspace.tsx`) backed by `GET /api/admin/v2/users` (cursor-paginated with PII masking hint for `read_only`), `GET /api/admin/users/{id}`, `POST /api/admin/kyc/{id}/{approve|reject}`, `POST /api/admin/users/{id}/limits`, `POST /api/admin/users/{id}/suspend`, and owner `POST /api/admin/users/{id}/role`.
  - `/control/trading` (`?tab=orders|trades|exposure|risk|liquidity`) workspace (`TradingWorkspace.tsx`) backed by `GET /api/admin/orders`, `GET /api/admin/trades`, `GET /api/admin/risk`, `POST /api/admin/risk/limits`, `POST /api/admin/risk/emergency-stop` (with confirmation modal), `GET /api/admin/liquidity`, `POST /api/admin/liquidity/markets`, and `POST /api/admin/liquidity/kill`.
  - `/control/moderation`, `/control/moderation/support`, and `/control/moderation/audit` workspace (`ModerationWorkspace.tsx`) backed by `GET /api/admin/moderation/queue`, `hide/restore/dismiss/suspend`, `GET /api/admin/support/messages`, `POST /api/admin/support/messages/{id}/resolve`, and cursor-paginated `GET /api/admin/moderation/audit`.
  - Refactored legacy `AdminModerationTab.tsx` off raw `fetch()` and manual CSRF parsing onto shared `HttpClient` (`bridge.services.http`) and wired `GET /api/admin/moderation/audit` in backend mode.
  - Extended `ControlApi` with full typed M4 contracts and CSRF-protected mutations.
  - Test evidence: `frontend/src/__tests__/control-m4.test.tsx` + full frontend suite (`93 pass, 0 fail`, `905 expect()` calls across `18` files), `tsc --noEmit` exit 0, `npm run build` release verifier OK (`frontend/dist/control.html` `1.04 kB`, JS `control-DvDSRgnV.js` `394.80 kB`, CSS `control-C-SLcDlY.css` `89.17 kB`).

### Milestone 5 — Data Sources, Platform Health & Governance (**DONE**)
- **Delivered:**
  - `/control/sources` (`registry`, `nisr-cpi`, `rwanda`, `observations`, `evidence`, `gates`, `connectors`) workspace (`SourcesWorkspace.tsx`) backed by `GET /api/admin/data-sources`, `POST /api/admin/data-sources/{id}/test`, `GET /api/admin/v2/data-sources/{id}/runs`, operator-triggered `POST /api/admin/sources/nisr_cpi/run` (HTML/PDF upload or URL, dry-run default), Rwanda supply runners (`bnr_fx`, `bnr_cbr`, `open_meteo`, `rse`, `worldbank`), cursor-paginated `GET /api/admin/v2/observations`, `GET /api/admin/evidence`, `POST /api/admin/evidence/{id}/verify` (SHA-256 verification), `GET/POST /api/admin/automation-gates`, and `GET /api/admin/connectors` + `test`.
  - `/control/health` (`readiness`, `workers`, `push`, `backups`) workspace (`HealthWorkspace.tsx`) backed by `GET /api/admin/health/{workers,push,backups,sources,postgres}`, surfacing explicit `not_instrumented` notes for unpersisted heartbeat/restore-drill/offsite history and PostgreSQL parity capabilities without fabricated metrics.
  - `/control/governance` (`roles`, `audit`, `integrations`, `settings`, `security`) workspace (`GovernanceWorkspace.tsx`) backed by `GET /api/admin/v2/users?is_admin=1`, `POST /api/admin/users/{id}/role`, cursor-paginated `GET /api/admin/v2/audit`, webhooks & delivery logs, API keys & 24h usage, runtime settings/logos toggle, and TOTP enrollment.
  - Extended `ControlApi` with full typed M5 contracts and CSRF-protected mutations.
  - Test evidence: `frontend/src/__tests__/control-m5.test.tsx` + full frontend suite (`95 pass, 0 fail`, `955 expect()` calls across `19` files), `tsc --noEmit` exit 0, `npm run build` release verifier OK (`frontend/dist/control.html` `1.04 kB`, JS `control-CuJLKfUd.js` `493.15 kB`, CSS `control-C8sqGstc.css` `89.34 kB`).

### Milestone 6 — Dedicated PostgreSQL Request-Path Integration (**ADAPTER INTEGRATED — LIVE PG 16 VERIFICATION PENDING**)
- **Delivered:**
  - Unified dialect adapter in `app/db_adapter.py` (`CompatRow`, `CursorResult`, `PostgresConnectionAdapter`, `translate_sql`, `table_columns`, allowlisted `lock_rows_for_update`, `write_tx`, optional `psycopg_pool.ConnectionPool` via `PG_POOL_MIN`/`PG_POOL_MAX`).
  - Wired `app/db.py` (`open_connection(settings)`, `init_for_settings(settings)`, dialect-aware `tx()`), `app/config.py` (replaced hard PG blocker with DSN check), `app/pg.py` (Migration 25 `sessions.admin_2fa_verified_at` parity), and `app/main.py` request/startup/stream/sports DB paths.
  - Updated `GET /api/admin/health/postgres` and `HealthWorkspace.tsx` to report `active_backend`, `driver_available`, `pool_available`/`pool_initialized`, `request_path_integrated: true`, and `concurrency_verified_on_pg: false`.
  - Added `tests/test_pg_integration.py` (offline translation/parity/allowlist tests + gated live PG 16 concurrency & trigger suite via `TEST_DATABASE_URL`).
- **Remaining before production PG cutover:** Run `pytest tests/test_pg_integration.py` against a live PostgreSQL 16 instance (`TEST_DATABASE_URL`).

### Milestone 7 — Institutional RBAC Expansion & Step-Up Auth (**DONE**)
- **Delivered:**
  - Centralized institutional RBAC module `app/rbac.py` implementing 10 target roles (`owner`, `platform_admin`, `market_creator`, `resolution_operator`, `resolution_approver`, `support`, `moderator`, `finance`, `system_operator`, `read_only`) + backward-compatible legacy transition role `resolver`, capability groups (`CAPABILITY_ROLES`), strict maker/checker separation, PII scoping, and per-role search permissions.
  - Migration 25 (`rbac-expansion-and-step-up-auth`) adding `sessions.admin_2fa_verified_at` across SQLite and PostgreSQL schemas.
  - Server-side `POST /api/admin/totp/step-up`, `admin_step_up_ttl_seconds` (default 300s), enriched `GET /api/admin/me` & `GET /api/admin/roles`, and step-up enforcement (`403 step_up_required`) on `emergency_stop`, `role_assignment`, `api_key_create`, `automation_gate_enable`, and `adjustment_approve`.
  - Applied capability checks across `app/main.py`, `app/control_centre.py`, and `app/social.py`.
  - Added Control Centre UI support (`frontend/src/control/roles.ts`, `StepUpModal.tsx`, Governance role matrix & step-up panel, workspace capability gates).
  - Added `tests/test_control_centre_m7_rbac.py` and `frontend/src/__tests__/control-m6-m7.test.tsx`.

---

## 2. Build First vs Defer

| Status | Item |
| :--- | :--- |
| **Done (M0–M5)** | Indexes & audit triggers, dedicated `/control` shell, Markets/Suggestions, Resolutions/Finance, Users/Trading/Moderation, Sources/Health/Governance |
| **Adapter Ready (M6)** | `app/db_adapter.py` request-path routing, pooling, PG schema parity & tests; live PG 16 concurrency run required before switching `DB_BACKEND=postgres` |
| **Done (M7)** | 10+1 institutional RBAC (`app/rbac.py`), maker/checker split, `sessions.admin_2fa_verified_at`, `POST /api/admin/totp/step-up`, `StepUpModal`, updated Governance matrix |
| **Defer** | Microservice split, custom SQL studio, drag-and-drop dashboard builder, ML fraud scoring |

---

## 3. Key Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
| :--- | :---: | :---: | :--- |
| Breaking two-admin or dispute-freeze guardrails during UI refactor | Low | Critical | All enforcement stays server-side; run full `pytest` every milestone |
| Feature regressions when breaking up 4,828-line `AdminOpsView.tsx` | High | Medium | Migrate domain by domain behind parallel `/control` entry before removing monolith |
| Assuming PostgreSQL is production-ready prematurely | Medium | High | Explicit 5-point status in `07_BACKEND_AND_DATA_GAPS.md` and `/api/admin/health/postgres` |
| Misleading operational metrics | Medium | High | Return `not_instrumented` explicitly for unpersisted drill/heartbeat history |
| Public/private bundle leak | Low | Medium | Separate Vite `control.html` entry; strict server-side `401`/`403` |

---

## 4. Verification Requirements per Milestone
- Backend: `pytest` (RBAC matrix, 2-admin rule, dispute freeze, ledger zero-sum, pagination/cursor tie-breakers, search permissions, PG schema/index parity).
- Frontend: `npm test` (`bun test frontend/src/__tests__`), `npm run lint` (`tsc --noEmit`), production build (`npm run build`), plus Playwright E2E checks once Playwright is installed in CI/local env.

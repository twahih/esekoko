# 11 — Functional Parity Audit (Pre-Retirement Baseline)

**Audit date:** 2026-12-28
**Scope:** Existing embedded marketplace admin (`AdminOpsView.tsx`, `AdminSuggestionsView.tsx`, `AdminModerationTab.tsx`, `backendAdapter.ts`) vs dedicated eSokoko Control Centre (`frontend/src/control/*`).
**Purpose:** Establish exact pre-retirement functional parity before retiring the embedded admin interface. All statuses below reflect the **pre-fix baseline** observed directly in source code and traced to backend endpoints in `app/main.py`, `app/control_centre.py`, and `app/social.py`.

> **Environment note:** This container has `node`, `npm`, `bun`, and `python3` (stdlib only — no `pytest`, FastAPI runtime, `uvicorn`, or live PostgreSQL 16). Backend live-HTTP persistence tests and browser automation cannot be executed inside this container; those items are explicitly marked with honest test status rather than falsely marked PASS.

## Summary of Pre-Fix Baseline

| Domain | Total Capabilities | PASS | PARTIAL | MISSING | BROKEN | BLOCKED | NOT APPLICABLE |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| A. Data Sources & Market Intelligence | 21 | 3 | 3 | 12 | 0 | 2 | 1 |
| B. Markets | 12 | 11 | 0 | 1 | 0 | 0 | 0 |
| C. Trading Operations | 7 | 7 | 0 | 0 | 0 | 0 | 0 |
| D. Users & Accounts | 8 | 8 | 0 | 0 | 0 | 0 | 0 |
| E. Suggestions | 6 | 6 | 0 | 0 | 0 | 0 | 0 |
| F. Moderation & Support | 7 | 7 | 0 | 0 | 0 | 0 | 0 |
| G. Resolutions & Disputes | 8 | 5 | 1 | 1 | 1 | 0 | 0 |
| H. Financial Integrity | 6 | 6 | 0 | 0 | 0 | 0 | 0 |
| I. Platform Health & Integrations | 10 | 10 | 0 | 0 | 0 | 0 | 0 |
| J. Governance & Auth | 9 | 9 | 0 | 0 | 0 | 0 | 0 |
| K. Command Overview | 3 | 3 | 0 | 0 | 0 | 0 | 0 |
| **Total** | **97** | **75** | **4** | **14** | **1** | **2** | **1** |

*(Note: PASS in this table reflects code-inspected, typed API-integrated, and Bun contract-tested capabilities; live HTTP/DB round-trip and browser verification notes are detailed in `13_CONTROL_CENTRE_VERIFICATION_REPORT.md`.)*

---

## A. Data Sources & Market Intelligence

| Function | Old location | New location | Backend operation | Permission | New UI available | API integrated | Operation tested | Persistence verified | Result | Gap |
| :--- | :--- | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| View registered data sources & registry | `AdminOpsView.tsx:3350` | `SourcesWorkspace.tsx` (`RegistryAndRunsView`) | `GET /api/admin/data-sources` | `read_only` | Yes | Yes | Contract tested | Code trace | PASS | — |
| Add new data source (all 11 registry types) | `AdminOpsView.tsx:3493` | `SourcesWorkspace.tsx` | `POST /api/admin/data-sources` | `cap:sources_config` | No | No | No | No | **MISSING** | Missing form & `ControlApi.createDataSource` |
| Edit data source config, name & daily cap | `AdminOpsView.tsx:3444` | `SourcesWorkspace.tsx` | `PUT /api/admin/data-sources/{id}` | `cap:sources_config` | No | No | No | No | **MISSING** | Missing edit form, `ControlApi.updateDataSource`; backend also lacks `"********"` secret preservation & update audit |
| Enable / disable data source | `AdminOpsView.tsx:3440` | `SourcesWorkspace.tsx` | `PUT /api/admin/data-sources/{id}` | `cap:sources_config` | No | No | No | No | **MISSING** | Missing enable/disable button |
| Delete / archive data source | *(not in old UI)* | *(not in new UI)* | *(no backend endpoint)* | — | No | No | No | No | NOT APPLICABLE | No delete/archive endpoint exists in backend; disable (`enabled: false`) is the supported lifecycle control |
| Test data source connectivity | `AdminOpsView.tsx:3383` | `SourcesWorkspace.tsx:155` | `POST /api/admin/data-sources/{id}/test` | `cap:sources_config` | Yes | Yes | Contract tested | Code trace | PASS | — |
| Configure scheduled sync interval | *(not in old UI)* | *(not in new UI)* | *(no backend endpoint)* | — | No | No | No | No | BLOCKED | Backend auto-creates `sync_jobs` on enabled `sportscore` creation; no schedule-edit endpoint exists |
| Enable / disable scheduled sync | *(not in old UI)* | *(not in new UI)* | *(auto-bound to `enabled`)* | — | No | No | No | No | BLOCKED | Controlled indirectly by enabling/disabling the source; no standalone job toggle endpoint |
| Trigger manual full sync | `AdminOpsView.tsx:3396` | `SourcesWorkspace.tsx` | `POST /api/admin/data-sources/{id}/sync` | `cap:sources_config` | No | No | No | No | **MISSING** | Missing Sync button & `ControlApi.syncDataSource` |
| Trigger SportScore live sync | `AdminOpsView.tsx:3408` | `SourcesWorkspace.tsx` | `POST /api/admin/data-sources/{id}/sync/live` | `cap:sources_config` | No | No | No | No | **MISSING** | Missing Live sync button & `ControlApi.syncDataSourceLive` |
| Inspect sync run history & errors | `AdminOpsView.tsx:3422` | `SourcesWorkspace.tsx:266` | `GET /api/admin/v2/data-sources/{id}/runs` | `read_only` | Yes | Yes | Contract tested | Code trace | **PARTIAL** | Missing `requests_used`, `records_changed`, `http_status`, `ended` columns, outcome filter (`success`/`error`), and retry action |
| Operator-triggered NISR CPI run (HTML/PDF/URL) | `AdminOpsView.tsx:3636` | `SourcesWorkspace.tsx:331` | `POST /api/admin/sources/nisr_cpi/run` | `cap:sources_run` | Yes | Yes | Contract tested | Code trace | PASS | — |
| Rwanda supply runners (`bnr_fx`, `bnr_cbr`, `open_meteo`, `rse`, `worldbank`, `rpl`) | `AdminOpsView.tsx:3853` | `SourcesWorkspace.tsx:491` + `MarketSupplyViews.tsx` | `POST /api/admin/sources/*/run` | `cap:sources_run` | Yes | Yes | Contract tested | Code trace | **PARTIAL** | `rpl` runner only exposed in `/control/markets/rpl`, not in `/control/sources/rwanda` |
| Pre-MPC trading halt | `AdminOpsView.tsx:3965` | `SourcesWorkspace.tsx` | `POST /api/admin/bnr/mpc-halt` | `cap:pre_mpc_halt` | No | No | No | No | **MISSING** | Missing Pre-MPC halt control & `ControlApi.bnrMpcHalt` |
| Inspect imported observations & linked markets | `AdminOpsView.tsx:4269` | `SourcesWorkspace.tsx:616` | `GET /api/admin/v2/observations` | `read_only` | Yes | Yes | Contract tested | Code trace | PASS | — |
| Manual observation entry (fallback with evidence) | `AdminOpsView.tsx:4116` | `SourcesWorkspace.tsx` | `POST /api/admin/observations` | `cap:sources_run` | No | No | No | No | **MISSING** | Missing form & `ControlApi.createObservation` |
| Promote observation to determination (w/ 5-item CPI checklist) | `AdminOpsView.tsx:4370` | `SourcesWorkspace.tsx` | `POST /api/admin/observations/{id}/promote` | `cap:determination_propose` | No | No | No | No | **MISSING** | Missing market selector, CPI checklist & `ControlApi.promoteObservation` |
| Inspect evidence records & verify SHA-256 hash | `AdminOpsView.tsx:1828` | `SourcesWorkspace.tsx:790` | `GET /api/admin/evidence`, `POST /api/admin/evidence/{id}/verify` | `read_only` / `cap:sources_run` | Yes | Yes | Contract tested | Code trace | **PARTIAL** | Missing Capture (URL/upload) & Download raw payload link (`GET /api/admin/evidence/{id}`) |
| Capture evidence directly (URL snapshot / file upload) | `AdminOpsView.tsx:1762, 4239` | `SourcesWorkspace.tsx` | `POST /api/admin/evidence/capture` | `resolver`, `market_creator`, `owner` | No | No | No | No | **MISSING** | Missing `ControlApi.captureEvidence` & upload/snapshot UI |
| Inspect & toggle automation gates (always-manual lock + step-up) | `AdminOpsView.tsx:4006` | `SourcesWorkspace.tsx:974` | `GET/POST /api/admin/automation-gates*` | `read_only` / `cap:automation_gates_write` | Yes | Yes | Contract tested | Code trace | **PARTIAL** | Missing `g.last_error` display, explicit `g.always_manual` disabled guard, and `StepUpModal` retry on enable |
| Manage connectors (add, edit, enable/disable, test, run, runs, proposals, promote) | `AdminOpsView.tsx:4423` | `SourcesWorkspace.tsx:1117` | `/api/admin/connectors*` | `cap:sources_config` / `cap:determination_propose` | Partial | Partial | Test only | No | **MISSING** | Only List & Test exist; missing Add, Edit, Enable/Disable, Run now, Run history, Proposals list, and Promote proposal |

*(Data sources table count note: `bnr_cbr` always-manual lock, `api_football`/`bnr_fx`/`bnr_cbr` feature flags are preserved.)*

---

## B. Markets

| Function | Old location | New location | Backend operation | Permission | New UI | API | Tested | Persisted | Result | Gap |
| :--- | :--- | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| List, filter, sort & search markets | `AdminOpsView.tsx` | `MarketsWorkspace.tsx` | `GET /api/admin/v2/markets` | `read_only` | Yes | Yes | Contract | Code trace | PASS | — |
| Create new market draft (EN/RW/FR) | `AdminOpsView.tsx` | `MarketSupplyViews.tsx` (`/control/markets/new`) | `POST /api/admin/markets` | `cap:market_write` | Yes | Yes | Contract | Code trace | PASS | — |
| Edit draft market (title, rules, category, source, close date) | `AdminOpsView.tsx:1062` | `MarketsWorkspace.tsx` | `PUT /api/admin/markets/{id}` | `cap:market_write` | No | No | No | No | **MISSING** | Missing Edit modal & `ControlApi.editMarket` |
| Import markets from CSV | `AdminOpsView.tsx:1214` | `MarketsWorkspace.tsx:234` | `POST /api/admin/markets/import` | `cap:market_write` | Yes | Yes | Contract | Code trace | PASS | — |
| Event groups list & create | `AdminOpsView.tsx` | `MarketSupplyViews.tsx` (`/control/markets/events`) | `GET /api/events`, `POST /api/admin/events` | `cap:market_write` | Yes | Yes | Contract | Code trace | PASS | — |
| NBA schedule, bulk publish & live risk cap | `AdminOpsView.tsx:1309, 3014` | `MarketSupplyViews.tsx` (`/control/markets/nba`) | `GET /api/admin/nba/markets`, `POST /publish`, `POST /live-risk` | `cap:market_write` / `cap:risk_write` | Yes | Yes | Contract | Code trace | PASS | — |
| RPL fixtures view & operator run | `AdminOpsView.tsx` | `MarketSupplyViews.tsx` (`/control/markets/rpl`) | `GET /api/rpl/matches`, `POST /api/admin/sources/rpl/run` | `cap:sources_run` | Yes | Yes | Contract | Code trace | PASS | — |
| Schedule draft market | `AdminOpsView.tsx:984` | `MarketsWorkspace.tsx:1070` | `POST /api/admin/markets/{id}/schedule` | `cap:market_write` | Yes | Yes | Contract | Code trace | PASS | — |
| Open scheduled market | `AdminOpsView.tsx:1002` | `MarketsWorkspace.tsx:684` | `POST /api/admin/markets/{id}/open` | `cap:market_write` | Yes | Yes | Contract | Code trace | PASS | — |
| Pause / Resume open market | `AdminOpsView.tsx:1017, 1032` | `MarketsWorkspace.tsx:694, 704` | `POST /api/admin/markets/{id}/{pause,resume}` | `cap:market_write` | Yes | Yes | Contract | Code trace | PASS | — |
| Close market (with resting-order impact modal) | `AdminOpsView.tsx:1050` | `MarketsWorkspace.tsx:714` | `POST /api/admin/markets/{id}/close` | `cap:market_write` | Yes | Yes | Contract | Code trace | PASS | — |
| Clone market & add trilingual clarification | `AdminOpsView.tsx:965, 2011` | `MarketsWorkspace.tsx:1137, 1202` | `POST /api/admin/markets/{id}/{clone,clarifications}` | `cap:market_write` | Yes | Yes | Contract | Code trace | PASS | — |

---

## C. Trading Operations

| Function | Old location | New location | Backend operation | Permission | Result | Gap |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| Inspect & filter orders | *(M0 API)* | `TradingWorkspace.tsx` | `GET /api/admin/orders` | `cap:trading_read` | PASS | — |
| Inspect & filter trades (incl. bot filter) | `AdminOpsView.tsx` | `TradingWorkspace.tsx` | `GET /api/admin/trades` | `cap:trading_read` | PASS | — |
| Exposure & risk overview | `AdminOpsView.tsx` | `TradingWorkspace.tsx` | `GET /api/admin/risk` | `cap:trading_read` | PASS | — |
| Set per-user market position limit | `AdminOpsView.tsx` | `TradingWorkspace.tsx` | `POST /api/admin/risk/limits` | `cap:risk_write` | PASS | — |
| Toggle emergency stop (with step-up & confirmation) | `AdminOpsView.tsx` | `TradingWorkspace.tsx` | `POST /api/admin/risk/emergency-stop` | `cap:emergency_stop` + step-up | PASS | — |
| Liquidity bot status & market config | `AdminOpsView.tsx` | `TradingWorkspace.tsx` | `GET /api/admin/liquidity`, `POST /liquidity/markets` | `cap:liquidity_write` | PASS | — |
| Liquidity bot global enable / kill switch | `AdminOpsView.tsx:2993` | `TradingWorkspace.tsx:1096` | `POST /api/admin/liquidity/kill` | `cap:liquidity_write` | PASS | — |

---

## D. Users & Accounts

| Function | Old location | New location | Backend operation | Permission | Result | Gap |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| Search & filter users (cursor-paginated, PII masking) | `AdminOpsView.tsx` | `UsersWorkspace.tsx` | `GET /api/admin/v2/users` | `cap:users_read` | PASS | — |
| Inspect user dossier (balances, positions, ledger, orders) | `AdminOpsView.tsx` | `UsersWorkspace.tsx` | `GET /api/admin/users/{id}` | `cap:users_read` | PASS | — |
| KYC pending queue | `AdminOpsView.tsx` | `UsersWorkspace.tsx` | `GET /api/admin/v2/users?kyc_status=pending` | `cap:kyc_write` | PASS | — |
| Approve / reject KYC with reason | `AdminOpsView.tsx` | `UsersWorkspace.tsx` | `POST /api/admin/kyc/{id}/{approve,reject}` | `cap:kyc_write` | PASS | — |
| Update deposit limit with reason | `AdminOpsView.tsx` | `UsersWorkspace.tsx` | `POST /api/admin/users/{id}/limits` | `cap:user_restrictions_write` | PASS | — |
| Suspend account (`days > 0`) | `AdminOpsView.tsx` | `UsersWorkspace.tsx` | `POST /api/admin/users/{id}/suspend` | `cap:user_restrictions_write` | PASS | — |
| Reactivate / unsuspend account (`days = 0`) | `AdminOpsView.tsx` | `UsersWorkspace.tsx` | `POST /api/admin/users/{id}/suspend` | `cap:user_restrictions_write` | PASS | — |
| Assign admin role (owner + step-up) | `AdminOpsView.tsx` | `UsersWorkspace.tsx` + `GovernanceWorkspace.tsx` | `POST /api/admin/users/{id}/role` | `owner` + step-up | PASS | — |

---

## E. Suggestions

| Function | Old location | New location | Backend operation | Permission | Result | Gap |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| List & filter suggestions (incl. `Tech & business`) | `AdminSuggestionsView.tsx` | `SuggestionsWorkspace.tsx` | `GET /api/suggestions` | `cap:suggestions_read` | PASS | — |
| Review & inspect suggestion details/notes/history | `AdminSuggestionsView.tsx` | `SuggestionsWorkspace.tsx` | `GET /api/suggestions` | `cap:suggestions_read` | PASS | — |
| Status transitions (review, approve, reject, clarify, publish) | `AdminSuggestionsView.tsx` | `SuggestionsWorkspace.tsx` | `PATCH /api/suggestions/{id}` | `cap:suggestions_write` | PASS | — |
| Internal / public note entry | `AdminSuggestionsView.tsx` | `SuggestionsWorkspace.tsx` | `PATCH /api/suggestions/{id}` | `cap:suggestions_write` | PASS | — |
| Category handling (all 6 categories) | `AdminSuggestionsView.tsx` | `SuggestionsWorkspace.tsx` | `GET/PATCH /api/suggestions` | `cap:suggestions_read` | PASS | — |
| Convert approved suggestion to market draft | `AdminSuggestionsView.tsx` | `SuggestionsWorkspace.tsx` -> `/control/markets/new` | Prefill draft form | `cap:market_write` | PASS | — |

---

## F. Moderation & Support

| Function | Old location | New location | Backend operation | Permission | Result | Gap |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| View moderation report queue | `AdminModerationTab.tsx` | `ModerationWorkspace.tsx` | `GET /api/admin/moderation/queue` | `cap:moderation_read` | PASS | — |
| Hide reported post with reason | `AdminModerationTab.tsx` | `ModerationWorkspace.tsx` | `POST /api/admin/moderation/posts/{id}/hide` | `cap:moderation_write` | PASS | — |
| Restore hidden post with reason | `AdminModerationTab.tsx` | `ModerationWorkspace.tsx` | `POST /api/admin/moderation/posts/{id}/restore` | `cap:moderation_write` | PASS | — |
| Dismiss report with reason | `AdminModerationTab.tsx` | `ModerationWorkspace.tsx` | `POST /api/admin/moderation/reports/{id}/dismiss` | `cap:moderation_write` | PASS | — |
| Suspend author (7d) with reason | `AdminModerationTab.tsx` | `ModerationWorkspace.tsx` | `POST /api/admin/moderation/users/{id}/suspend` | `cap:moderation_write` | PASS | — |
| View & resolve support inbox messages | `AdminModerationTab.tsx` | `ModerationWorkspace.tsx` | `GET /api/admin/support/messages`, `POST .../resolve` | `cap:support_inbox_*` | PASS | — |
| Moderation audit trail | `AdminModerationTab.tsx` | `ModerationWorkspace.tsx` | `GET /api/admin/moderation/audit` | `cap:moderation_read` | PASS | — |

---

## G. Resolutions & Disputes

| Function | Old location | New location | Backend operation | Permission | Result | Gap |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| List & filter determinations across statuses | `AdminOpsView.tsx` | `ResolutionsWorkspace.tsx` | `GET /api/admin/determinations` | `cap:determination_read` | PASS | — |
| Propose determination (Maker) | `AdminOpsView.tsx:1675` | `ResolutionsWorkspace.tsx:64` | `POST /api/admin/markets/{id}/determine` | `cap:determination_propose` | **BROKEN** | `canResolve` shows Propose button to `resolution_approver` (checker), who gets 403 on submit |
| Inline evidence capture (URL snapshot / file upload) on proposal | `AdminOpsView.tsx:1762, 1796` | `ResolutionsWorkspace.tsx` | `POST /api/admin/evidence/capture` | `resolver`, `market_creator`, `owner` | **PARTIAL** | Propose modal only accepts manual numeric `raw_payload_id`, no capture/upload/inspect buttons |
| Approve / reject determination (Checker 2A) | `AdminOpsView.tsx` | `ResolutionsWorkspace.tsx` | `POST /api/admin/markets/{id}/determinations/{id}/{approve,reject}` | `cap:determination_approve` | PASS | Needs `canApprove` split from `canPropose` so makers don't see approve buttons |
| Bulk approve determinations (2A) | `AdminOpsView.tsx:1512` | `ResolutionsWorkspace.tsx:395` | `POST /api/admin/determinations/approve-bulk` | `cap:determination_approve` | PASS | Needs `canApprove` split from `canPropose` |
| Disputes queue & uphold/dismiss decision | `AdminOpsView.tsx` | `ResolutionsWorkspace.tsx` | `GET /api/admin/disputes`, `POST /api/admin/markets/{id}/disputes/{id}` | `cap:dispute_resolve` | PASS | Needs `canDecideDispute` split from `canPropose` |
| Overdue publications view | `AdminOpsView.tsx:434` | `ResolutionsWorkspace.tsx:1012` | `GET /api/admin/v2/markets` | `cap:market_read` | PASS | — |
| Publication calendar (upcoming + frozen disputes) | `AdminOpsView.tsx:434` | `ResolutionsWorkspace.tsx` | `GET /api/admin/publication-calendar` | `resolver`, `market_creator`, `read_only` | **MISSING** | New Control Centre only filters overdue markets client-side instead of calling `/api/admin/publication-calendar` |

---

## H. Financial Integrity

| Function | Old location | New location | Backend operation | Permission | Result | Gap |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| Financial investigations (zero-sum, drift, large adjustments) | *(M0 API)* | `FinanceWorkspace.tsx` | `GET /api/admin/finance/investigations` | `cap:finance_read` | PASS | — |
| System accounts overview | `AdminOpsView.tsx` | `FinanceWorkspace.tsx` | `GET /api/admin/finance` | `cap:finance_read` | PASS | — |
| Run payment/ledger reconciliation | `AdminOpsView.tsx` | `FinanceWorkspace.tsx` | `POST /api/admin/reconcile` | `cap:reconcile_run` | PASS | — |
| Ledger explorer & sibling ref detail drawer | *(M0 API)* | `FinanceWorkspace.tsx` | `GET /api/admin/ledger`, `GET /api/admin/ledger/{id}` | `cap:finance_read` | PASS | — |
| Payments inspection & filtering | `AdminOpsView.tsx` | `FinanceWorkspace.tsx` | `GET /api/admin/payments` | `cap:finance_read` | PASS | — |
| Settlement adjustments propose & 2A approve (w/ step-up) | `AdminOpsView.tsx` | `FinanceWorkspace.tsx` | `GET /api/admin/adjustments`, `POST .../adjustments`, `POST .../approve` | `cap:adjustment_propose` / `cap:adjustment_approve` + step-up | PASS | — |

---

## I. Platform Health & Integrations

| Function | Old location | New location | Backend operation | Permission | Result | Gap |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| Workers / leases health | *(M0 API)* | `HealthWorkspace.tsx` | `GET /api/admin/health/workers` | `cap:health_read` | PASS | — |
| Push outbox & delivery health | *(M0 API)* | `HealthWorkspace.tsx` | `GET /api/admin/health/push` | `cap:health_read` | PASS | — |
| Backup status & checksum verification | *(M0 API)* | `HealthWorkspace.tsx` | `GET /api/admin/health/backups` | `cap:health_read` | PASS | — |
| Data source health rollup | *(M0 API)* | `HealthWorkspace.tsx` | `GET /api/admin/health/sources` | `cap:health_read` | PASS | — |
| PostgreSQL parity & adapter health | *(M0 API)* | `HealthWorkspace.tsx` | `GET /api/admin/health/postgres` | `cap:health_read` | PASS | — |
| List & create signed webhooks | `AdminOpsView.tsx:4625` | `GovernanceWorkspace.tsx` | `GET/POST /api/admin/webhooks` | `cap:webhooks_write` | PASS | — |
| Test webhook & view delivery log | `AdminOpsView.tsx:4691` | `GovernanceWorkspace.tsx:107, 714` | `POST /api/admin/webhooks/{id}/test`, `GET .../deliveries` | `cap:webhooks_write` | PASS | Already wired: `GovernanceWorkspace.tsx:107` passes `isOwner={canManageWebhooks}` (`owner` + `system_operator`) |
| List & create API keys (w/ step-up) | `AdminOpsView.tsx:4711` | `GovernanceWorkspace.tsx` | `GET/POST /api/admin/api-keys` | `cap:api_keys_manage` + step-up | PASS | — |
| Revoke API key | `AdminOpsView.tsx:4802` | `GovernanceWorkspace.tsx` | `DELETE /api/admin/api-keys/{id}` | `cap:api_keys_manage` | PASS | — |
| Inspect 24h API key usage | *(M0 API)* | `GovernanceWorkspace.tsx` | `GET /api/admin/api-keys/{id}/usage` | `cap:api_keys_manage` | PASS | — |

---

## J. Governance & Auth

| Function | Old location | New location | Backend operation | Permission | Result | Gap |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| Dedicated admin sign-in + TOTP enrollment | `AuthView` | `LoginGate.tsx` | `POST /api/admin/login`, `/totp/{setup,enable}` | Admin + TOTP | PASS | — |
| Step-up TOTP verification (5 min TTL) | *(M7)* | `StepUpModal.tsx` + `GovernanceWorkspace.tsx` | `POST /api/admin/totp/step-up` | Admin + TOTP | PASS | — |
| Admin directory & role matrix (10+1 roles) | `AdminOpsView.tsx` | `GovernanceWorkspace.tsx` | `GET /api/admin/v2/users?is_admin=1`, `GET /api/admin/roles` | `read_only` | PASS | — |
| Assign admin role (w/ reason & step-up) | `AdminOpsView.tsx` | `GovernanceWorkspace.tsx` | `POST /api/admin/users/{id}/role` | `owner` + step-up | PASS | — |
| Global audit log explorer (admin + market) | `AdminOpsView.tsx` | `GovernanceWorkspace.tsx` | `GET /api/admin/v2/audit` | `cap:audit_read` | PASS | — |
| Runtime settings view | `AdminOpsView.tsx` | `GovernanceWorkspace.tsx` | `GET /api/admin/settings` | `read_only` | PASS | — |
| Toggle team logos setting | `AdminOpsView.tsx` | `GovernanceWorkspace.tsx` | `POST /api/admin/settings/logos` | `cap:settings_write` | PASS | — |
| My security & TOTP setup/enable | `AdminOpsView.tsx:3205` | `GovernanceWorkspace.tsx` | `POST /api/admin/totp/{setup,enable}` | Authenticated admin | PASS | — |
| Global `Ctrl+K` / `Cmd+K` permission-aware search | *(M0/M1)* | `CommandPalette.tsx` | `GET /api/admin/search` | Per-role scoped | PASS | — |

---

## K. Command Overview

| Function | Old location | New location | Backend operation | Permission | Result | Gap |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| Live exception queues (disputes, frozen, overdue, payments, suggestions) | `AdminOpsView.tsx` | `OverviewView.tsx` | `GET /api/admin/metrics` | `cap:overview_read` | PASS | — |
| Operational pulse counters & source health rollup | `AdminOpsView.tsx` | `OverviewView.tsx` | `GET /api/admin/metrics` | `cap:overview_read` | PASS | — |
| Runtime readiness, emergency stop banner, worker/backup/PG cards | `AdminOpsView.tsx` | `OverviewView.tsx` + `AppShell.tsx` | `GET /api/admin/settings`, `/health/*` | `cap:overview_read` | PASS | — |

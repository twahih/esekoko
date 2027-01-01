# 01 — Current Administrative Experience Audit

> **Audit Basis:** Direct inspection of the live repository codebase (`app/main.py`, `app/social.py`, `app/admin.py`, `app/worker.py`, `app/lifecycle.py`, `app/db.py`, `app/migrations.py`, `app/evidence.py`, `app/push.py`, `app/backups.py`, `app/connectors.py`, `frontend/src/App.tsx`, `frontend/src/components/AdminOpsView.tsx`, `frontend/src/components/AdminSuggestionsView.tsx`, `frontend/src/components/AdminModerationTab.tsx`, `frontend/src/components/AccountDrawer.tsx`, and `frontend/src/components/AccountView.tsx`).
>
> **Visual Inspection Note:** Playwright / Chromium is **not installed** in this container environment (`no python playwright`, `no node playwright`), so fresh automated runtime screenshots of the running admin UI at 1440px/1280px could not be captured here. Existing repository screenshot artifacts under `docs/audit/` (e.g. `14_suggestions_admin_approved.png`, `16_browser_*.png`) were used as historical visual context only; all findings below are verified against the current source files.

---

## 1. Executive Critique: Why the Current Admin Experience Is Inadequate

The existing administrative experience is fundamentally **embedded inside the consumer marketplace** (`eSokoko Market`) rather than designed as a dedicated operational headquarters:

1. **Product Mixing & Navigation Confusion:** Administrators enter admin tools through `AccountDrawer.tsx` or `AccountView.tsx`, sharing the same top navigation, theme chrome, and React state route object (`setRoute({ view: 'admin-ops' })`) as ordinary traders placing bets and browsing categories.
2. **4,828-Line Monolith (`AdminOpsView.tsx`):** Eight unrelated operational domains (`overview`, `markets`, `governance`, `users`, `finance`, `risk`, `integrations`, `moderation`) live inside one 236 KB component, while **Suggestions Admin** (`AdminSuggestionsView.tsx`, 654 lines) sits in a separate top-level view (`view === 'admin-suggestions'`). Total admin-related UI spans **7,340 lines across 5 files**.
3. **Zero Deep Linking or Browser History:** Switching between `markets`, `governance`, `users`, `finance`, or a specific market/user detail relies solely on local React `useState`. Operators cannot share a link to a disputed market, bookmark the ledger explorer, or use browser Back/Forward during an investigation.
4. **Hard-Coded Row Caps & Zero Scale Architecture:** Every list endpoint returns a hard-coded `LIMIT` slice (`users: 200`, `finance.ledger: 500`, `finance.payments: 200`, `risk.trades: 300`, `risk.positions: 100`, `audit: 300`, `observations: 100`, `data_source_runs: 20`, `webhook_deliveries: 1`) with no server-side pagination, cursor, sorting, or multi-facet filtering.
5. **Unused Backend Operational Telemetry:** `GET /api/admin/metrics` already exists (`app/main.py:6380`) returning `users_total`, `active_sessions`, `open_markets`, `open_orders`, `trades_24h`, `pending_payments`, `open_disputes`, `frozen_disputes`, `overdue_publications`, `data_sources_healthy/error`, `open_suggestions`, `automation_gates`, and `feature_flags` — yet the frontend never calls it.
6. **Disconnected Security & Pattern Consistency:** `AdminModerationTab.tsx` bypasses the typed `HttpClient`/adapter layer with raw `fetch()` and manual cookie regex parsing for CSRF tokens, and in backend mode never populates `auditLog` from the server.
7. **Category & Workflow Drift:** `AdminSuggestionsView.tsx:42-48` still omits `'Tech & business'` from `MARKET_CATEGORIES`, causing drift from `types.ts`, `App.tsx`, and `AdminOpsView.tsx`.
8. **Missing Operational Visibility:** No UI exists for worker lease status (`worker_leases`), Web Push outbox/delivery failures (`push_outbox`, `push_deliveries`), backup/restore drill history, PostgreSQL schema parity checks, webhook delivery history beyond the last 1 attempt, or global cross-entity search.

---

## 2. Structural Comparison: Current Admin Architecture vs Target

| Dimension | Current State | Operational Impact |
| :--- | :--- | :--- |
| **Application Shell** | Embedded in consumer trader SPA (`App.tsx`) | High cognitive noise; accidental context mix |
| **URL Routing** | React state (`view: 'admin-ops'`, `tab` state) | No bookmarkable URLs, no entity deep links |
| **Primary Component** | `AdminOpsView.tsx` (4,828 lines / 236 KB) | Slow to maintain, hard to reason about, fragile |
| **Suggestions Admin** | Separate view (`AdminSuggestionsView.tsx`) | Splits market intake from market creation |
| **Moderation Client** | Raw `fetch()` in `AdminModerationTab.tsx` | Bypasses typed adapters, error handling, and audit log |
| **Pagination & Search** | Hard `LIMIT 100–500` caps, minimal search | Invisible older records once users/ledger grow > 200–500 rows |
| **Entity Workspaces** | Inline forms/cards inside massive tab scrolls | Excessive scrolling and loss of context when investigating |
| **Two-Admin UX** | Flat determination list without side-by-side diff | Easy to miss evidence mismatch or proposer identity |
| **RBAC Model** | 6 coarse roles (`owner`, `market_creator`, `resolver`, `support`, `finance`, `read_only`) | No distinct `moderator`, `auditor`, `system_operator`, or `resolution_approver` role |

---

## 3. Comprehensive Administrative Capability Inventory

Status legend: **Working** | **Partially working** | **UI-only** | **Backend-only** | **Missing** | **Requires verification**

| Capability | Existing Location | Backend Support | Data Available | Current Limitations | Risk | Redesign Treatment | Additional Work | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Admin Sign-In + TOTP 2FA | `App.tsx`, `AdminOpsView.tsx` (`integrations`), `/api/admin/login`, `/api/admin/me`, `/api/admin/totp/*` | Implemented | Admin account, role, `totp_enabled`, session `admin_2fa_verified` | Setup buried inside `integrations` tab of monolith; no session-history view for admins | High (admin hijack) | Dedicated `/control/login` & `/control/governance/security` | Separate login route + re-auth for high-risk mutations | **Working** |
| Command Overview KPIs | `AdminOpsView.tsx` (`overview`), `/api/admin/overview`, `/api/admin/dashboard` | Implemented | Active sessions, volume (human vs bot), OI, fees, bot P&L, pending KYC/disputes/closed/adjustments, ledger match | Ignores `GET /api/admin/metrics`; no 24h trade count, overdue pubs, source error count, or empty-book alert | Medium (blind spots) | `/control` Command Overview with exception queues first | Wire `/api/admin/metrics` + add time-windowed trends | **Partially working** |
| Platform Readiness & Metrics | `/api/admin/readiness`, `/api/admin/metrics` | Implemented | Config readiness, cache health, PG health, feature flags, gate rows, 24h trades | Never called in `AdminOpsView.tsx` (`readiness` stubbed in adapter only) | Medium | `/control/health` Platform Health view | Expose API endpoints in typed service & UI | **Backend-only** |
| Market Listing & Filtering | `AdminOpsView.tsx` (`markets`), `GET /api/admin/markets` | Implemented | Market catalog, status, event, volume, rules, schedules | Client-side filtering only; no server pagination, no saved views, no multi-facet filter | Medium | `/control/markets` high-density table + saved views | Server pagination, `status`/`category`/`source` query params | **Partially working** |
| Market Creation, Edit, Clone & CSV Import | `AdminOpsView.tsx` (`markets`), `/api/admin/markets`, `/{id}`, `/{id}/clone`, `/import`, `/events` | Implemented | Title/rules (en/fr/rw), category, source, close/open/pub dates, delay/revision/cancel policies | Huge stacked forms; no side-by-side preview of localized rules or mutually exclusive siblings | High (bad rules) | Dedicated `/control/markets/new` wizard + `/control/markets/:id` workspace | Add dry-run validation & trilingual preview | **Working** |
| Market Lifecycle Transitions | `AdminOpsView.tsx` (`markets`), `/{id}/{schedule,open,pause,resume,close,clarifications}` | Implemented | State transitions, `market_audit`, clarifications | No single-screen Market Detail workspace unifying book, trades, rules, audit, and actions | High (premature close/pause) | `/control/markets/:id` unified workspace with confirm dialogs | Impact summary (open orders count cancelled on pause/close) | **Working** |
| NBA Bulk Publish & Live Risk | `AdminOpsView.tsx` (`markets`), `/api/admin/nba/markets`, `/publish`, `/live-risk` | Implemented | Games, live score, freshness, publish reason, fair price, mismatch flags | Mixed inline with generic markets creation | Medium | `/control/markets/sports-nba` focused sub-view | Keep separate from general binary market catalog | **Working** |
| RPL Matchday Supply | `GET /api/rpl/matches`, `POST /api/admin/sources/rpl/run` | Implemented | Matchweek, canonical teams, 3-way markets, `Powered by SportScore`, fixture drift | No dedicated RPL operator table; only dry-run button in `integrations` | Medium | `/control/sources/rpl` + Market Ops RPL filter | Add fixture-drift alert table & kickoff sync preview | **Partially working** |
| Trading Supervision (Orders / Trades / Depth) | `AdminOpsView.tsx` (`risk`), `GET /api/admin/risk`, `GET /api/markets/{id}` | Partial | Last 300 trades, top 100 positions, risk limits, emergency stop | **No global orders explorer**, no order cancellation by admin, no partial-fill view, `LIMIT 300` cap | High (blind to resting liquidity) | `/control/trading` (Orders, Trades, Order Books, Exposure) | New paginated `/api/admin/orders` & `/api/admin/trades` endpoints | **Partially working** |
| Emergency Stop & Risk Limits | `AdminOpsView.tsx` (`risk`), `/api/admin/risk/emergency-stop`, `/api/admin/risk/limits` | Implemented | Global emergency stop flag, per-user/market position limits | Buried inside `risk` tab; no prominent persistent banner across all admin screens when active | Critical | Global active-halt banner + `/control/trading/risk` | Add explicit reason + typed confirmation on toggle | **Working** |
| Market-Maker / Liquidity Bot | `AdminOpsView.tsx` (`risk`), `/api/admin/liquidity`, `/markets`, `/kill` | Implemented | Bot balance, fair price, spread, size, inventory cap, max loss, headroom | Hard to distinguish bot-driven liquidity from organic human order book depth | High (liquidity illusion) | `/control/trading/liquidity` with explicit bot/human split | Add historical bot P&L series | **Working** |
| User Directory & Search | `AdminOpsView.tsx` (`users`), `GET /api/admin/users?q=` | Partial | Phone, name, role, KYC, balance, deposit limit, excluded_until | Hard `LIMIT 200`; no pagination, no filter by KYC/role/suspended, no sort | High at scale | `/control/users` paginated directory | Server pagination, filter params, DB indexes | **Partially working** |
| User Detail Investigation | `AdminOpsView.tsx` (`users`), `GET /api/admin/users/{id}`, `/limits`, `/suspend` | Partial | User record, positions, last 200 ledger rows, last 100 orders | No full trade history, no user suggestions/posts/disputes/support history in one screen | Medium | `/control/users/:id` tabbed investigation workspace | Aggregate endpoint or tabbed paginated sub-endpoints | **Partially working** |
| KYC Review Queue | `AdminOpsView.tsx` (`overview`), `POST /api/admin/kyc/{id}/{decision}` | Implemented | `id`, `name`, `phone`, `nid_last4` | No NID document preview/verification history, no rejection reason input captured in UI queue, mixed into overview | High (compliance) | `/control/users/kyc` dedicated review queue | Store KYC rejection reason & reviewer audit timestamp | **Partially working** |
| Market Suggestions Queue | `AdminSuggestionsView.tsx`, `/api/suggestions`, `PATCH /api/suggestions/{id}` | Implemented | Full 7-state lifecycle, interest count, history, internal notes | Separate top-level route outside Admin Ops; omits `'Tech & business'` category; no duplicate-detection helper | Medium | `/control/suggestions` integrated into Control Centre | Add `'Tech & business'`, review assignment, link to market draft | **Partially working** |
| Resolution Proposals & 2-Admin Approval | `AdminOpsView.tsx` (`governance`), `/api/admin/determinations/*`, `/{id}/determine` | Implemented | Outcome, observed value, source URL, SHA-256 evidence, cross-check, checklist, proposer/approver | Linear scroll instead of split-pane comparison; bulk approve lacks side-by-side evidence summary | Critical (settlement error) | `/control/resolutions` split-pane workbench | Explicitly display independence check & checklist diff | **Working** |
| Disputes & Freeze Enforcement | `AdminOpsView.tsx` (`governance`), `/api/admin/markets/{id}/disputes/{did}` | Implemented | Dispute reason, user, status, `dispute_until`, `frozen_disputes` | Disputes tucked inside single-market scroll; no global cross-market Disputes Queue tab | Critical (frozen payouts) | `/control/resolutions/disputes` global queue | New `GET /api/admin/disputes?status=open` endpoint | **Partially working** |
| Settlement Adjustments | `AdminOpsView.tsx` (`governance`), `/api/admin/markets/{id}/adjustments/*` | Implemented | User, amount, reason, proposer/approver | Buried inside single-market detail; no global pending adjustments queue | High (financial integrity) | `/control/finance/adjustments` & market resolution tab | Add `GET /api/admin/adjustments?status=proposed` | **Partially working** |
| Ledger Explorer & Reconciliation | `AdminOpsView.tsx` (`finance`), `GET /api/admin/finance`, `POST /api/admin/reconcile` | Partial | System accounts, last 500 ledger rows, last 200 payments | No pagination, no filters (date/kind/account/user), no row drill-down, no CSV export | High (auditability) | `/control/finance` Ledger Explorer + Reconciliation | Paginated `/api/admin/ledger`, `/api/admin/payments`, CSV export | **Partially working** |
| Community Moderation & Support | `AdminModerationTab.tsx`, `/api/admin/moderation/*`, `/api/admin/support/*` | Partial | Reported posts, support inbox | Raw `fetch()` bypassing adapter; backend `auditLog` always empty; no appeals or chat-room moderation | Medium | `/control/moderation` (Reports, Support, Audit) | Move to typed adapter, return server moderation audit log | **Partially working** |
| Data Sources, Connectors & Gates | `AdminOpsView.tsx` (`integrations`), `/api/admin/data-sources/*`, `/connectors/*`, `/sources/*/run`, `/automation-gates` | Implemented | Registry, instances, runs, observations, evidence, Rwanda runners, Slice 6 gates | Overloaded single tab mixing 2FA, API keys, webhooks, connectors, NISR CPI, Rwanda sources, and gates | High (ops errors) | `/control/sources` dedicated multi-tab module | Surface source freshness SLA & last-error timeline | **Working** |
| Evidence Archive Browser | `/api/admin/evidence/capture`, `GET /api/admin/evidence/{id}` | Partial | Upload/URL capture, SHA-256 download | No browsable archive list of all stored `raw_payloads` or hash-verification action | Medium | `/control/sources/evidence` | Add `GET /api/admin/evidence` paginated list + verify-hash check | **Partially working** |
| Webhooks & API Keys | `AdminOpsView.tsx` (`integrations`), `/api/admin/webhooks/*`, `/api/admin/api-keys/*` | Partial | Webhook CRUD/test, API key create/revoke | Webhook delivery history returns `LIMIT 1` only; no API key usage chart (`api_key_usage` exists!) | Medium | `/control/governance/integrations` | Paginated delivery log + key usage summary endpoint | **Partially working** |
| Background Worker & Push Outbox | `app/worker.py`, `worker_leases`, `push_outbox`, `push_deliveries` | Backend-only / Partial | DB tables exist | **Zero admin API or UI** to inspect worker leases, last tick, push failures, or backup status | High (silent outage) | `/control/health` | Add `GET /api/admin/health/workers`, `/push`, `/backups` | **Missing** |
| Backups & Restore Drills | `app/backups.py` | CLI-only | Backup/verify/restore/drill functions | **No admin API or UI** showing last backup timestamp, checksum status, or drill result | High (DR risk) | `/control/health/backups` (read-only status first) | Persist backup metadata row & expose read-only API | **Backend-only** |
| RBAC Roles & Admin Audit | `AdminOpsView.tsx` (`users`, `finance`), `/api/admin/roles`, `/users/{id}/role`, `/api/admin/audit` | Partial | 6 roles, `admin_audit` (last 300), `market_audit` (last 300) | Only 6 roles; no global admin account directory filter; audit log capped at 300 with no search/filter | High (governance) | `/control/governance` (Roles, Admins, Audit Explorer) | Paginated `/api/admin/audit` + role expansion path | **Partially working** |
| Global Cross-Entity Search | None | Missing | — | No command palette or global search across users, markets, orders, trades, suggestions, ledger refs | High (investigation speed) | `Ctrl+K` Command Palette + `/api/admin/search` | New indexed `GET /api/admin/search?q=` endpoint | **Missing** |
| Saved Views & Bulk CSV Exports | Only single-market client CSV import exists | Missing | — | No server-side filtered exports for large ledger/user/audit sets | Medium | Table export toolbar with row-count safety | Streaming CSV export endpoints with RBAC + audit | **Missing** |

---

## 4. Database & Index Gaps Identified in Actual Schema

Inspecting `app/db.py` and `app/migrations.py` reveals critical missing indexes for thousands/tens of thousands of records:

- `trades`: **no index** on `(market_id, id)` or `(created)` — slows both market trade history and `trades_24h` metrics.
- `ledger`: **no index** on `(user_id, id)`, `(created)`, or `(kind)` — slows user balance parity checks and ledger filtering.
- `users`: **no index** on `(created)` or `(kyc_status)` — slows KYC queue and cohort filtering.
- `payments`: **no index** on `(status, created)` or `(user_id, id)` — slows pending-payment triage.
- `orders`: has `ix_book` and `ix_user_orders`, but **no index** on `(created)` for global order supervision.
- `market_audit`: has `ix_market_audit (market_id, id)`, but **no index** on `(created)` or `(actor_id)` for global audit queries.

---

## 5. Security & Governance Observations

1. **Good existing safeguards to preserve unconditionally:**
   - Every `/api/admin/*` route enforces `is_admin`, `totp_enabled`, and `admin_2fa_verified` server-side (`app/main.py:749-761`).
   - Two-admin determination approval checks `proposer_id != user["id"]` and blocks traders who participated in the market.
   - Open disputes freeze settlement inside `app/lifecycle.py:127-141`.
   - Append-only `ledger` enforces zero-sum balance accounting and parity checks in `dashboard`.
   - `raw_payloads` stores SHA-256 hashes and immutable evidence files.
2. **Gaps to address in future backend milestones:**
   - `resolver` currently grants both propose **and** approve; separating `resolution_operator` and `resolution_approver` is desirable at institutional scale.
   - `owner` bypasses all role checks (`if role != "owner" and role not in roles`); no break-glass reason logging or step-up re-authentication exists for destructive owner actions (e.g., emergency stop, API key creation, role grant, automation gate toggle).
   - `app/social.py` hard-codes `admin_roles("support", "owner")` — there is no dedicated `moderator` role and `read_only` cannot inspect moderation queues.
   - Frontend navigation hiding is not a security boundary; moving to `/control/...` must retain strict server-side enforcement on every endpoint.

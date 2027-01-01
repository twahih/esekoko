# 03 — Product Requirements: eSokoko Control Centre

## 1. Product Vision & Separation Principle

**eSokoko Control Centre** is the private operational headquarters for running the eSokoko prediction-market exchange. It is intentionally separated from **eSokoko Market** (the public trading, discovery, portfolio, and community product).

- **eSokoko Market (`/markets/...`, public):** Traders discover markets, trade, inspect portfolios, submit suggestions, and participate in community discussions. Zero administrative navigation links appear in ordinary user chrome.
- **eSokoko Control Centre (`/control/...`, private):** Authorized personnel supervise markets, trading, users, suggestions, resolutions, disputes, ledger integrity, moderation, data sources, platform health, and governance.
- **Shared Foundation:** Both experiences share the existing FastAPI backend, authentication cookies/TOTP sessions, SQLite (and PostgreSQL parity) database, and exchange engine invariants. Separation is architectural and experiential — **no separate backend deployment is required**.

---

## 2. Primary User Personas & Operational Jobs-to-be-Done

| Persona | Core Responsibilities | Primary Control Centre Domains |
| :--- | :--- | :--- |
| **Platform Owner** | Full oversight, emergency stop, API keys, webhooks, role assignment, liquidity bot limits, automation gates | Overview, Governance, Health, Risk, Finance |
| **Market Operations Operator** | Review suggestions, author trilingual market rules, schedule/open/pause/close markets, manage NBA/RPL catalogs | Markets, Suggestions, Sources |
| **Resolution Operator (Maker)** | Run operator source ingests, archive HTML/PDF evidence, complete checklists, propose outcomes | Resolutions, Sources, Evidence Archive |
| **Resolution Approver (Checker)** | Independently verify proposals & evidence hashes, approve/reject, investigate & resolve disputes | Resolutions, Disputes, Audit |
| **User Support / KYC Specialist** | Review pending KYC, answer support inbox, check account orders/positions/limits, apply temporary restrictions | Users, KYC Queue, Support |
| **Community Moderator** | Review reported social posts/comments, hide/restore content, dismiss reports, escalate repeat offenders | Moderation, Audit |
| **Financial Auditor / Controller** | Run reconciliation, verify zero-sum invariants, trace ledger entries, inspect payments, approve settlement adjustments | Finance, Ledger Explorer, Audit |
| **System / Data Operator** | Monitor source freshness, worker leases, push delivery failures, backups, feature flags, circuit breakers | Sources, Health, Governance |
| **Read-Only Analyst** | Inspect metrics, markets, trading activity, and audit records without mutation privileges | Overview, Markets, Trading, Audit |

*(Note: See `05_ADMIN_PERMISSION_MATRIX.md` for how these target personas map cleanly onto the 6 existing backend roles and recommended incremental extensions.)*

---

## 3. Functional Requirements (FR)

### FR-01: Dedicated Application Shell & URL Routing
- Serve the Control Centre under `/control/*` with an independent layout shell, navigation rail, breadcrumb bar, and login/TOTP gate.
- Every primary screen and entity workspace must have a deterministic, bookmarkable URL (e.g., `/control/markets/42`, `/control/users/1042`, `/control/resolutions/disputes`).
- Unauthenticated or non-admin users navigating to `/control/*` must be redirected to `/control/login` and receive `403` from all `/api/admin/*` endpoints.

### FR-02: Command Overview (Exception-First)
- Lead with **active operational exception queues** (pending 2nd-admin approvals, open disputes / frozen settlements, overdue publications, pending KYC, open moderation reports, erroring data sources, pending suggestions).
- Display a compact metrics strip strictly grounded in existing endpoints (`/api/admin/dashboard`, `/api/admin/metrics`, `/api/admin/overview`) with explicit units, definitions, reporting windows, and last-updated timestamp.
- Never display sample or placeholder numbers as live exchange metrics.

### FR-03: Market Operations & Unified Detail Workspace
- High-density catalog table supporting all market statuses (`draft`, `scheduled`, `open`, `paused`, `closed`, `determined`, `disputed`, `settled`, `voided`).
- Separate views for general markets, **NBA Sportsbook feed**, **RPL Matchday supply**, and **Event Groups** (mutually exclusive buckets).
- Market Detail Workspace (`/control/markets/:id`) unifies: trilingual rules (`en`/`fr`/`rw`), source metadata, schedule & void horizon, sibling markets, depth-of-book snapshot, recent trades (human vs bot split), lifecycle controls with impact preview, clarifications, and immutable `market_audit` timeline.

### FR-04: Trading Operations & Risk Supervision
- Clearly distinguish: orders submitted, open resting orders, executed contract quantity, notional value, fees, human volume, bot volume, and open interest.
- Dedicated tabs for **Orders**, **Trades**, **Order Books**, **Positions / Exposure**, **Risk Limits**, and **Liquidity Bot**.
- Persistent high-visibility banner across every `/control/*` route whenever **Emergency Stop** is active.

### FR-05: Users & Account Investigation Workspace
- Paginated directory built for 10,000+ accounts with search (name, phone, ID), KYC filter, role filter, and suspension filter.
- User Detail Workspace (`/control/users/:id`) brings together KYC state, balances/collateral, open positions, orders, ledger movements, trading summary, community/suggestion history, support messages, and account audit entries.
- Dedicated **KYC Review Queue** (`/control/users/kyc`) capturing explicit reviewer rationale.

### FR-06: Integrated Suggestions Intake
- Move `AdminSuggestionsView` into `/control/suggestions`, preserving the full 7-state lifecycle (`submitted`, `under_review`, `needs_clarification`, `approved`, `rejected`, `listed`, `withdrawn`).
- Fix category parity by including `'Tech & business'`.
- Approving a suggestion creates/links a market **draft** only when explicitly initiated — never auto-publishing.

### FR-07: Resolution & Dispute Centre
- Dedicated queues: **Awaiting Proposal**, **Awaiting 2nd Admin Approval**, **Disputed / Frozen**, **Overdue Publications**, and **Recently Settled**.
- Side-by-side Maker vs Checker workbench showing proposer, independent non-trader verification, observed value, source URL, archived `raw_payload_id`, SHA-256 checksum, HTML/PDF cross-check status, and family-specific checklist (`NISR CPI` 5-item, `RPL` 4-item, `BNR FX` 4-item, `BNR CBR` 4-item, `Weather` 3-item, `Companies/RSE/RDB` 3-item).
- Preserve all backend guards unconditionally: two-admin rule, non-trader rule, 24h dispute window, dispute freeze, mirror URL blocking, and World Bank monthly CPI isolation.

### FR-08: Financial Integrity & Reconciliation
- Top-level live integrity readout: zero-sum ledger check (`SUM(amount) == 0`), user balance parity mismatches, and system account parity mismatches.
- Filterable, paginated **Ledger Explorer** with row drill-down linking to underlying trade/payment/settlement references.
- **Payments** view and **Settlement Adjustments** approval queue (two-admin enforced).

### FR-09: Community Moderation & Support Inbox
- Move moderation off raw `fetch()` onto the typed adapter layer with proper CSRF and error handling.
- Separate tabs for **Reported Content**, **Support Messages**, and **Moderation Audit Log** (backed by server persistence).

### FR-10: Data Sources, Evidence & Automation Gates
- Distinguish **Settlement Source** (authoritative resolving source) vs **Discovery / Cross-Check Feed** (e.g., SportScore, World Bank annual macro).
- Operator panels for NISR CPI (HTML/PDF cross-check), RPL fixtures/standings + kickoff sync, BNR FX (feature-flag gated), BNR CBR + **Pre-MPC Trading Halt**, Open-Meteo, RSE, RDB manual snapshot upload, and World Bank.
- **Automation Gates** table showing `manual_confirmations_count / required_confirmations`, `always_manual` lock, consecutive error circuit breaker (`0/3`), and feature flags.
- Preserve attribution rules: zero `CC BY 4.0` on NISR CPI; `CC BY 4.0` required on World Bank; `"Powered by SportScore"` on SportScore/RPL cross-check views.

### FR-11: Platform Health & System Status
- Surface real backend health only: API readiness, SQLite WAL status, PostgreSQL schema parity status, cache status, worker lease timestamps (`worker_leases`), Web Push outbox/delivery counts, backup status/drills, and active feature flags.
- Explicitly label uninstrumented signals as `"Not yet instrumented"` rather than inventing numbers.

### FR-12: Administration & Governance
- Manage administrative accounts, role assignments, TOTP enrollment status, webhooks (with paginated delivery history), API keys (with usage stats), and searchable global **Audit Log Explorer** (`admin_audit` + `market_audit`).

### FR-13: Shared Operational Patterns
- Global `Ctrl+K` / `Cmd+K` Command Palette searching markets, users, suggestions, orders, trades, and ledger references.
- Consistent table ergonomics: 36–44px row height, tabular numerals, explicit column sorting, saved filter URLs, skeleton loading, empty states with recovery actions, and error states with retry.
- Safe bulk actions with affected-record preview modal and partial-failure reporting.

---

## 4. Non-Functional Requirements (NFR)

| Category | Requirement |
| :--- | :--- |
| **Security & AuthZ** | Every endpoint enforces server-side `is_admin`, TOTP 2FA, and role checks. Client gating is UX only. Re-authentication recommended for owner-level high-risk mutations. |
| **Performance & Scale** | Designed for 10,000+ users, 1,000+ markets, 1,000,000+ ledger/trade rows via server-side pagination (`limit ≤ 100`), indexed queries, and bounded CSV exports. |
| **Reliability & Honesty** | Zero optimistic commits on financial, settlement, or lifecycle mutations. Zero fabricated telemetry. Clear distinction between live data and illustrative prototype data. |
| **Accessibility** | WCAG AA contrast (4.5:1 text), visible `focus-visible` outlines, keyboard-navigable queues and `Ctrl+K` palette, no color-only status signaling. |
| **Desktop & Responsive** | Optimized for 1440px and 1280px operations desks; graceful collapsible drawer rail down to 1024px/tablet and usable mobile read/triage fallback for urgent dispute/KYC checks. |
| **Auditability** | Every mutation records actor ID, timestamp (UTC + CAT display), target entity, before/after state, and mandatory reason for destructive/governance actions. |
| **Preservation** | Must not alter matching engine rules, collateral accounting, ledger append-only model, two-admin safeguards, or public marketplace flows. |

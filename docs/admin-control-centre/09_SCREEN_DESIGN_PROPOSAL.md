# 09 — Screen-by-Screen Design Proposal

> **Visual Reference Note:** Concept renders generated in this exercise (`src/assets/images/cc_*.jpg`) illustrate visual tone, layout zoning, and information density. Because image generation can introduce minor text artifacts, the **interactive HTML prototype** at `docs/admin-control-centre/prototype/index.html` serves as the authoritative typography, copy, and interaction reference for 10 representative screens (using clearly labeled *Illustrative Data*). The full specification below covers all **11 primary domains** (including separate sub-views and `Market Detail` / `User Detail` entity workspaces).

---

## 1. Command Overview (`/control`)
- **Concept visual:** `cc_command_overview` mockup + interactive prototype view `Overview`.
- **Purpose:** Answer *"Is the exchange healthy, and what needs a human decision right now?"* in under 5 seconds.
- **Layout:**
  1. Compact **Operational Summary Strip** (5 single-row cells, monospace `tabular-nums`, definitions + period + drilldown link): `Total Users`, `Active Sessions`, `Human vs Bot Volume (contracts)`, `Open Interest`, `Ledger Zero-Sum`.
  2. **Primary Split (65% / 35%):**
     - Left: **Actionable Exception Queues** table (`Awaiting 2nd Admin Approval`, `Open Disputes (Frozen)`, `Overdue Publications`, `Pending KYC`, `Pending Suggestions`, `Moderation Reports`, `Source Errors`) — each row shows count, oldest item age, severity text, and direct `Open queue` link.
     - Right: Two stacked hairline panels: **Data Source Freshness** (settlement vs discovery sources, last attempt, gate status) and **Runtime & Workers** (DB WAL, PG parity, worker lease status, feature flags).
- **States:** Loading skeletons matching row heights; "All clear" empty exception state; error retry banner if `/api/admin/metrics` fails.

## 2. Market Operations List (`/control/markets`)
- **Purpose:** Operate hundreds or thousands of binary markets, event buckets, and sports fixtures.
- **Header:** Title + `Create Market` (primary) + `Import CSV` / `NBA Bulk Publish` (secondary).
- **Controls:** Segmented status filter (`All`, `Draft`, `Scheduled`, `Open`, `Paused`, `Closed`, `Disputed`, `Settled`, `Voided`), Category dropdown (including `Tech & business`), Source filter, Search box.
- **Columns:** `ID`, `Question & Event`, `Category`, `Status`, `Closes (CAT)`, `Source`, `Volume (Human / Bot)`, `Open Orders`, `Real Money` (`Play Only` / `Eligible`), `Action`.
- **Bulk Actions:** Selected checkboxes unlock `Pause Selected`, `Close Selected` (with impact modal showing open orders cancelled).

## 3. Market Detail & Lifecycle Workspace (`/control/markets/:marketId`)
- **Concept visual:** `cc_market_detail` mockup + prototype view `Market Detail`.
- **Header:** Breadcrumb (`Markets / Dec 2026 Urban CPI / Above 21.5%`), unboxed status & close time, actions: `Pause`, `Close`, `Add Clarification`.
- **Sub-tabs:** `Overview`, `Order Book`, `Trades`, `Resolution & Evidence`, `Audit`.
- **2-Column Split (65% / 35%):**
  - Left: Structured **Resolution Criteria** (exact inequality, source URL, void horizon, delay/revision policy, linked sibling buckets) + **Depth-of-Book** bid/ask table aligned in monospace.
  - Right: **Activity & Exposure** (human vs bot split, open resting orders, open interest) + chronological immutable **Market Audit Timeline**.
- **Safety:** Pausing/closing opens `ConfirmImpactModal` showing exact count of resting orders cancelled + mandatory reason.

## 4. Trading Operations (`/control/trading`)
- **Sub-tabs:** `Orders`, `Trades`, `Positions & Exposure`, `Risk Limits & Emergency Stop`, `Liquidity Bot`.
- **Strict Separation:** Every table tags `Origin: Human` vs `Origin: Bot` and separates `Executed Contracts`, `Notional RWF`, `Fees`, and `Resting Depth`.
- **Risk Panel:** Global Emergency Stop toggle (typed confirmation + reason) + Per-user/market position limits CRUD.
- **Liquidity Bot Panel:** Bot balance, remaining loss headroom, spread/size/cap settings, and Kill Bot button.

## 5. User Directory (`/control/users`)
- **Purpose:** Fast triage across 10,000+ accounts.
- **Sub-tabs:** `All Accounts`, `KYC Review Queue`.
- **Controls:** Search (`name`, `phone`, `ID`), KYC filter, Role filter, Status filter (`Active`, `Suspended`, `Self-Excluded`), Sort, server-side pagination footer.
- **Columns:** `ID`, `Name`, `Phone (masked)`, `KYC Status`, `Role`, `Ledger Balance (RWF)`, `Positions`, `Account State`, `Registered`.
- **KYC Queue View:** Split pane listing pending applicants left; NID last-4, signup timestamp, `Approve KYC`, and `Reject (reason required)` right.

## 6. User Detail Investigation Workspace (`/control/users/:userId`)
- **Concept visual:** `cc_user_detail` mockup + prototype view `User Detail`.
- **Header:** Account name, masked phone (reveal button for authorized roles), KYC status, role, actions: `Approve KYC`, `Set Limit`, `Suspend`.
- **Summary Strip:** `Ledger Balance`, `Available Funds`, `Locked Collateral`, `Open Positions`, `Realized P&L`.
- **Tabs:** `Overview`, `Positions`, `Orders`, `Ledger`, `Community & Suggestions`, `Audit`.
- **Right Rail:** KYC verification info, deposit limit, self-exclusion state, immutable account audit history.

## 7. Resolution & Dispute Centre (`/control/resolutions`)
- **Concept visual:** `cc_resolution_dispute` mockup + prototype view `Resolutions`.
- **Split-Pane Layout:**
  - Left (`320px`): Queue segmented by `Awaiting 2nd Admin`, `Disputed / Frozen`, `Awaiting Proposal`, `Overdue`.
  - Right: **Maker / Checker Governance Comparison** showing Proposer ID/timestamp/observed value vs Independent 2nd Admin Review panel (`Non-Trader Verified`, `Approve (2nd Admin)`, `Reject` + mandatory reason).
  - Below: **Evidence Archive Card** (`raw_payload_id`, SHA-256 checksum, HTML vs PDF cross-check status, download link, family-specific interactive verification checklist).
  - Bottom (if disputed): **Active Dispute Record** clearly stating automatic settlement is **frozen** until resolved (`Uphold` / `Dismiss`).

## 8. Financial Integrity & Ledger Explorer (`/control/finance`)
- **Concept visual:** `cc_financial_ledger` mockup + prototype view `Finance`.
- **Top Integrity Bar:** `Zero-Sum Check (0 RWF delta)`, `User Balance Parity (0 mismatches)`, `System Accounts Parity (0 mismatches)` + `Run Reconciliation` CTA.
- **System Accounts Strip:** Compact table (`fees`, `clearing`, `escrow`, `external`, `liquidity-bot`) with exact monospace RWF balances.
- **Sub-tabs:** `Ledger Explorer`, `Payments`, `Settlement Adjustments`.
- **Ledger Filter Bar:** Date range, Account, Kind, User ID, Reference ID, `Export CSV`.
- **Row Click:** Opens `SlideOverDrawer` showing linked trade, payment, or settlement record + immutable `ref` chain.

## 9. Data Sources, Evidence & Automation Gates (`/control/sources`)
- **Concept visual:** `cc_sources_health` mockup + prototype view `Data Sources`.
- **Sub-tabs:** `Sources Registry`, `NISR CPI Operator`, `Rwanda Supply Operators`, `Evidence Archive`, `Automation Gates`.
- **Registry Columns:** `Source`, `Role` (`Settlement` vs `Discovery / Cross-Check`), `Mode` (`Operator`, `Flagged`, `Manual`), `Last Attempt`, `Freshness`, `Confirmations`, `Circuit Breaker (x/3)`, `Action` (`Dry Run` / `Open`).
- **Pre-MPC Halt Card:** Prominent BNR policy blackout control with reason field and confirmation modal.
- **Attribution Hygiene:** Zero `CC BY 4.0` on NISR CPI; `CC BY 4.0` marked required on World Bank; `"Powered by SportScore"` displayed on SportScore cross-check views.

## 10. Platform Health (`/control/health`)
- **Layout:** Clean diagnostic grid showing *only real backend data* (and explicitly marking gaps as `Not yet instrumented`):
  - Database (`SQLite WAL`, schema version `23`)
  - PostgreSQL Schema Parity (`61+ tables, read-only check`)
  - Cache & SSE Streams
  - Background Workers & Leases (`worker_leases` — *pending API*)
  - Web Push Outbox & Failures (`push_outbox` — *pending API*)
  - Backups & Restore Drills (`app/backups.py` — *pending API*)
  - Active Feature Flags (`FEATURE_BNR_FX`, `FEATURE_BNR_CBR`, `FEATURE_API_FOOTBALL`)

## 11. Administrative Governance & Audit Log (`/control/governance`)
- **Sub-tabs:** `Admin Accounts & Roles`, `Audit Log Explorer`, `Webhooks & API Keys`, `Settings`, `My Security & TOTP`.
- **Audit Explorer:** Unified searchable table across `admin_audit` and `market_audit` with filters (`Actor`, `Action`, `Target Type`, `Target ID`, `Date Range`), expandable JSON details drawer, and bounded CSV export.
- **Webhooks & API Keys:** Full delivery history (beyond `LIMIT 1`), retry inspection, API key creation/revocation with one-time secret display.

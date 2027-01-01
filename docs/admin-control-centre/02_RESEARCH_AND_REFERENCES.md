# 02 — External Research and Reference Platforms

> **Methodology:** Every reference below was verified via web search against current official documentation and credible engineering/UX case studies (accessed December 2026). Official vendor documentation is clearly separated from third-party analysis. No external UI should be copied verbatim; patterns are evaluated strictly for relevance to **eSokoko Control Centre**.

---

## 1. Reference Platform Matrix

| Platform | Primary Operational Strengths | Type of Sources Consulted | Relevance to eSokoko Control Centre |
| :--- | :--- | :--- | :--- |
| **Stripe Dashboard & Workbench** | Financial reconciliation, atomic balance transactions, dispute lifecycles, event/webhook debugging | Official Docs | **Very High** — Ledger explorer, dispute lifecycle, webhook/API event tracing |
| **Coinbase Prime** | Entity vs portfolio RBAC, maker-checker dual approval, auditor read-only keys, SOC-grade trails | Official Docs | **Very High** — Two-admin resolution governance, role separation, auditability |
| **Adyen Customer Area** | Risk case management, PSP/Merchant reference lookup timeline, batch settlement accounting | Official Docs + Third-Party | **High** — Investigation timelines, payment-to-ledger reconciliation |
| **TradingView Supercharts** | Multi-pane density, fixed edge zoning, zero-overlap toolbars, monospace numeric alignment | Official Docs + Third-Party | **High** — Market detail workspace, depth-of-book & trade tape density |
| **Datadog** | Timeboard vs Screenboard distinction, composite alerting, cross-product drilldown without losing context | Official Docs + Third-Party | **High** — Command Overview, Platform Health, source freshness & alert triage |
| **Linear** | Sub-50ms optimistic feel, `Cmd/Ctrl+K` command palette, keyboard-driven Triage Queue (`G+T`, `1/2/3`) | Official Docs + Third-Party | **High** — Suggestions triage, KYC/dispute queue velocity, keyboard navigation |
| **Retool** | Server-side pagination/sorting, explicit column schemas, bulk action confirmation safety, audit trail dashboards | Official Docs + Third-Party | **High** — Safe internal CRUD tables, bulk approval guardrails, operator tooling |

---

## 2. Detailed Platform Findings & Lessons for eSokoko

### 2.1 Stripe Dashboard & Workbench
- **What it does well:** Separates high-level finance visibility from **Workbench** (an operational event/webhook/API inspector). Every charge, refund, fee, and dispute maps to immutable **balance transactions (`txn_***`)** so ledger totals always explain bank payouts.
- **Adapt for eSokoko:**
  - Link every summary figure (fees, open interest, bot P&L) directly to underlying immutable `ledger` rows via `ref` IDs.
  - Give disputes an explicit multi-step financial/governance timeline (Proposed -> Disputed/Frozen -> Upheld/Dismissed -> Settled) analogous to Stripe's dispute lifecycle.
  - Surface webhook delivery attempts and API logs inside an operational inspector panel rather than showing only `LIMIT 1`.
- **Do NOT copy:** Stripe's developer-first SQL studio (**Sigma**) or marketing-facing growth analytics; eSokoko needs tight operational discipline first.
- **Sources:**
  - [Official] Stripe Docs — *Balance transactions & reconciliation reporting* (`https://stripe.com/docs/reports/balance-transactions` / via Stripe Documentation portal).
  - [Official] Stripe Docs — *Workbench overview* (`https://docs.stripe.com/workbench`).
  - [Official] Stripe Docs — *Disputes lifecycle & analytics* (`https://docs.stripe.com/disputes`).
  - [Third-party] Business Software & Optimus Tech guides on Stripe payout reconciliation principles (accessed Dec 2026; opinion/practice guides).

### 2.2 Coinbase Prime
- **What it does well:** Combines **access scope** (entity vs portfolio) with **functional role** (`Administrator`, `Initiator`, `Approver`, `Auditor`). Uses policy-driven **maker-checker consensus**, hardware/mobile approval checks, and read-only Auditor roles/keys.
- **Adapt for eSokoko:**
  - Preserve and elevate the existing two-admin rule visually into an unmistakable **Maker / Checker comparison panel** showing Proposer identity, non-trader verification, evidence hash, and independent Approver action.
  - Add dedicated `resolution_operator` (maker) vs `resolution_approver` (checker) and `auditor` (read-only financial/governance) roles in the target RBAC roadmap.
  - Require explicit reason capture and step-up verification when altering high-risk policies (e.g., automation gates, emergency stop, owner role grants).
- **Do NOT copy:** Institutional custody hardware-wallet workflows or video-verification call scheduling (disproportionate for current scale).
- **Sources:**
  - [Official] Coinbase Prime Help & Docs — *Roles and permissions*, *Transfer approval policies*, *Policy Engine*, *Auditor reporting & Prime Approvals* (`https://help.coinbase.com` / `https://docs.cdp.coinbase.com`, accessed Dec 2026).

### 2.3 Adyen Customer Area
- **What it does well:** Anchors investigation around canonical identifiers (`PSP Reference`, `Merchant Reference`), presenting a deterministic timeline (`Received -> Authorized -> SentForSettle -> Settled`). Separates batch settlement details from accounting reports, and routes risk exceptions (`RevenueProtect`) into explicit `Allow / Review / Block` case queues.
- **Adapt for eSokoko:**
  - Support instant global lookup by **Market ID, User ID, Phone, Order ID, Trade ID, Ledger Entry ID, Evidence Payload ID, or Determination ID**.
  - Render explicit state-progression timelines on **Markets**, **Disputes**, **Payments**, and **Determinations**.
  - Keep batch-to-ledger reconciliation distinct from pending payment triage.
- **Do NOT copy:** Heavy multi-level merchant-account hierarchies or card-scheme chargeback scoring (0–100) — eSokoko uses MoMo/bank/play rails without card-network rules.
- **Sources:**
  - [Official] Adyen Docs — *Customer Area overview*, *Risk management (RevenueProtect)*, *Settlement reconciliation*, *Reconcile payments* (`https://docs.adyen.com/`, accessed Dec 2026).
  - [Third-party] Thredfi & Optimus Tech summaries of Adyen settlement batch reporting (accessed Dec 2026).

### 2.4 TradingView Supercharts
- **What it does well:** Enforces **zero-overlap fixed edge zoning** (left rail, top toolbar, center data canvas, collapsible right rail). Pairs clean sans UI labels with **monospaced tabular numerals (`IBM Plex Mono`)** so rapidly updating bid/ask rows never jitter or cause optical misreads.
- **Adapt for eSokoko:**
  - Inside **Market Detail & Trading Operations**, pin metadata and lifecycle controls on the edges and dedicate the central split pane to resolution rules, depth-of-book, and recent trades.
  - Enforce `tabular-nums` / monospace alignment across **every** numeric column (prices, shares, RWF balances, timestamps, SHA-256 hashes).
- **Do NOT copy:** 8-chart trading grids, drawing tools, or technical-analysis indicators; administrators supervise liquidity and integrity rather than day-trading.
- **Sources:**
  - [Official] TradingView Advanced Charts Docs — *Layouts & synchronization* (`https://www.tradingview.com/charting-library-docs/`, accessed Dec 2026).
  - [Third-party] AdminLTE & RonDesignLab UI density analyses of TradingView layouts (accessed Dec 2026).

### 2.5 Datadog
- **What it does well:** Distinguishes **Screenboards** (status overviews with mixed refresh intervals) from **Timeboards** (synchronized time-windowed troubleshooting). Uses **cross-product pivoting** so clicking a metric opens the exact underlying trace/log/event without losing filters or timeframe.
- **Adapt for eSokoko:**
  - Command Overview acts as a calm status & exception Screenboard: every alert or count links straight into the **pre-filtered queue** (e.g., clicking `Overdue Publications (1)` opens `/control/resolutions?filter=overdue`).
  - Use **composite alert hygiene** (don't raise noisy alarms for every expected idle state like `FEATURE_BNR_FX=OFF` or `BNR CBR` draft markets).
- **Do NOT copy:** Free-form draggable widget editors or complex query DSLs (unnecessary maintenance burden).
- **Sources:**
  - [Official] Datadog Docs — *Dashboards*, *Monitors & alerting*, *Events Explorer*, *Watchdog* (`https://docs.datadoghq.com/`, accessed Dec 2026).

### 2.6 Linear
- **What it does well:** Treats speed as a product feature. The **`Cmd/Ctrl+K` Command Menu** acts as universal search and action launcher; the **Triage Queue (`G` then `T`)** lets operators accept, decline, mark duplicate, or snooze incoming items in seconds with `J/K` list navigation and keyboard shortcuts.
- **Adapt for eSokoko:**
  - Provide a global `Ctrl+K` / `Cmd+K` Command Palette inside Control Centre for jumping to any user, market, determination, or module.
  - Design **Suggestions Triage**, **KYC Review**, **Moderation Reports**, and **Pending Determinations** as crisp split-pane queues (compact list left, full decision context right, next-item progression on action).
- **Do NOT copy:** Aggressive optimistic UI updates for **financial or settlement mutations** — exchange governance actions must wait for authoritative server confirmation before updating state.
- **Sources:**
  - [Official] Linear Docs — *Triage*, *Keyboard shortcuts & Command Menu* (`https://linear.app/docs`, accessed Dec 2026).
  - [Third-party] Performance.dev, OpenHands, and FastShortcuts analyses of Linear's latency and triage ergonomics (accessed Dec 2026).

### 2.7 Retool
- **What it does well:** Documents exact engineering guardrails for enterprise internal tools: **server-side pagination/filtering/sorting**, explicit column definitions, bulk-action confirmation modals listing exact affected records/counts, optimistic concurrency checks on approvals (`status='pending'` guard), and dedicated searchable **audit trail views**.
- **Adapt for eSokoko:**
  - Replace all hard-coded `LIMIT 200/300/500` caps with server-side pagination, explicit column sorting, and facet filters.
  - Wrap bulk actions (e.g., NBA bulk publish, bulk determination approval) in preview modals showing exact record IDs, counts, and per-item partial-failure reporting.
- **Do NOT copy:** Low-code drag-and-drop canvas chrome or runtime SQL editors exposed to non-owner operators.
- **Sources:**
  - [Official] Retool Docs — *App building best practices*, *Tables*, *Workflows*, *Audit logging* (`https://docs.retool.com/`, accessed Dec 2026).
  - [Third-party] BoldTech & OpenObserve guides on audit trail apps and observability streaming (accessed Dec 2026).

---

## 3. Core Cross-Platform Design Principles Synthesized for eSokoko

1. **Queues beat KPI walls:** Start the landing page with *what requires a decision right now*, not vanity metrics.
2. **One entity, one workspace:** Clicking a market, user, dispute, or ledger entry opens a URL-addressable detail workspace combining context, evidence, and actions.
3. **Maker-checker clarity:** Governance approvals must visibly compare proposer vs approver, evidence hash, and independence checks.
4. **Honest precision:** Distinguish human vs bot volume, settlement source vs discovery feed, actual health telemetry vs uninstrumented gaps, and real server data vs illustrative sample data.
5. **Fast keyboard traversal, slow financial commits:** Keyboard shortcuts for reading/filtering/triage; explicit confirmation + server round-trip for every state-changing exchange action.

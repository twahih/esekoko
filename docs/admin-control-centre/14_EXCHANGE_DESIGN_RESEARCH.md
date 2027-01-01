# eSokoko Control Centre — Exchange-Grade Design Research & Visual System

Date: 2026-12-28  
Scope: Design research, Esekoko brand translation, visual architecture, copy governance, and interaction patterns for the Control Centre (`/control`).

---

## 1. Executive Summary

The initial Control Centre delivery established all 11 operational domains and full functional parity with the legacy admin routes, but its visual layer resembled a generic SaaS administration template: a disconnected `#0F172A` slate sidebar, bright un-themed `#FFFFFF` cards, inline technical status copy (`HttpOnly session cookies`, `SQLite backups on disk`, `Source: /api/admin/metrics`, `Not yet instrumented`), and desktop table overflow in the primary Markets catalog.

To transform `/control` into an exchange-grade operations environment that is unmistakably **eSokoko / Esekoko**, this document synthesizes five reference trading and market-operations platforms and translates their patterns into an institutional design system anchored in Esekoko's brand tokens (`esekoko-brand/BRAND.md`).

---

## 2. Reference Platform Study & Applied Patterns

### 2.1 Kalshi Pro
Reference: `https://news.kalshi.com/p/kalshi-pro-trading-terminal`

**Observed exchange patterns:**
- **Workspace-first navigation & scan density:** Distinct top-level workspaces (`Markets`, `Tape`, `Canvas`, `Portfolio`) with tight filter controls and instant keyboard navigation (`Ctrl+K`) rather than card clutter.
- **Price-ladder & YES/NO contract symmetry:** Side-by-side YES / NO book depth and executed print tape using right-aligned monospace numerics so spread, size, and implied prices scan cleanly vertically.
- **Continuous market activity:** Live recent trade prints and working orders paired directly beside market discovery rather than buried several clicks deep.

**Applied to eSokoko Control Centre:**
- Compact 52px top workspace header with instant `Ctrl+K` command palette, theme switch, and quick market jump.
- Preset operational market filters (`All`, `Open`, `Closing soon`, `Paused`, `Drafts`, `Settled & void`) combined with source, category, and sort controls.
- Side-by-side YES (`#1763D6` / `#6FA8FF`) and NO (`#C22F6B` / `#F87171`) depth ladder + recent prints in the Market Detail `Trading activity` tab, strictly respecting Esekoko's semantic rule that Emerald/Green represents brand/positive operational health while YES/NO use distinct Cobalt/Rose outcome hues plus explicit text labels.

---

### 2.2 Nasdaq Market Surveillance
Reference: `https://www.nasdaq.com/products/fintech/surveillance/market-surveillance`

**Observed exchange patterns:**
- **Severity-first triage over flat KPI grids:** Alerts and exception queues distinguish active unresolved risks from quiet 0-count queues so an operator's eye lands immediately on overdue publications, active disputes, or stuck settlements.
- **Entity-centric investigation:** Direct linking across Market → Orders → Executed Trades → Trader Account → Determination Evidence → Audit Log without dead ends.
- **Maker-checker evidence discipline:** Structured review panes showing supporting source citations, archive hashes, and immutable timelines.

**Applied to eSokoko Control Centre:**
- **Command Overview Exception Strip & Queue:** Non-zero exceptions (such as `6` overdue publications) carry clear semantic urgency (`--cc-warn` / `--cc-critical`) and direct triage links, while zero-count queues render cleanly without visual noise.
- **Unified Resolution & Evidence Views:** Evidence download/verification, CPI checklists, and independent dual-approval confirmations are presented with legal/compliance clarity instead of internal database field names.

---

### 2.3 CME Global Command Center
Reference: `https://www.cmegroup.com/solutions/market-access/globex/trade-on-globex/about-the-global-command-center.html`

**Observed exchange patterns:**
- **Continuous Exchange State Banner:** Always-visible operating posture (Trading Active vs. Trading Halted / Emergency Stop, Operating Mode, Settlement Rail, Open Exceptions) above detailed tables.
- **Incident & Halt Authority:** Clear, deliberate controls for market pauses, trading halts, and emergency stop interventions with explicit confirmation steps and incident audit trails.
- **Settlement Readiness:** Clear visibility into closing schedules, overdue feeds, and settlement verification readiness.

**Applied to eSokoko Control Centre:**
- Top **Exchange Status Strip** inside Command Overview summarizing:
  - Trading Status (`Active` vs. `Emergency Stop Active`)
  - Environment & Liquidity Mode (`Simulation — Paper Liquidity` vs. `Live Exchange` instead of raw `Mode play · Provider fake`)
  - Open Markets & Open Orders
  - Active Exceptions Total
  - Last Refreshed timestamp + manual Refresh trigger
- Explicit emergency stop banner rendered cleanly across workspaces whenever trading is halted.

---

### 2.4 Coinbase Prime
Reference: `https://www.coinbase.com/prime/trading`

**Observed exchange patterns:**
- **Institutional restraint & typography:** Clean 1px hairline separation, high-contrast neutral canvas (`Light` and `Dark` parity), and disciplined `tabular-nums` alignment on amounts, prices, balances, and IDs.
- **RWF / Currency & Order Blotter Precision:** Right-aligned numeric columns, clear `Filled / Qty`, explicit time-in-force/post-only indicators, and zero "pill overload."
- **Structured dual-pane workflows:** Creation and sensitive financial workflows paired with a live summary/readiness checklist panel before execution.

**Applied to eSokoko Control Centre:**
- Unified semantic surface ladder across both Light Mode (`#F8FAFC` / `#F6F8F7` canvas, `#FFFFFF` panels, `#08140F` ink rail) and Dark Mode (`#08140F` deep ink canvas, `#0F2119` panels, `#152C22` elevated controls, `#2EE6A6` mint focus/accents).
- Live **Draft Readiness Summary** panel paired beside the `Create market` form showing trilingual completion (`EN`, `RW`, `FR`), closing schedule verification, and settlement policy status prior to submission.

---

### 2.5 Shift Markets Back Office
Reference: Exchange Risk, Liquidity, KYC & Financial Back Office

**Observed exchange patterns:**
- **Centralized Risk & Liquidity Desk:** Unified monitoring of per-market exposure, liquidity bot loss headroom, risk caps, and operator kill switches.
- **Compliance & Dual-Control Governance:** Separation between creator/proposer (`Maker`) and approver (`Checker`) framed in clean institutional governance terminology (`Dual-approval control` / `Independent confirmation`) rather than internal codebase terms.
- **Technical Diagnostics Separation:** Infrastructure diagnostics (database engine details, background worker leases, schema checks) belong inside a dedicated technical diagnostics drawer/panel in System Health—never on the primary trading floor Overview.

---

## 3. Esekoko Brand Translation & Visual System

### 3.1 Brand Identity Tokens (`esekoko-brand/BRAND.md`)
- **Logo Assets:**
  - `/logo/lockup-light.svg` (Esekoko Ink wordmark + Emerald mark on light surfaces)
  - `/logo/lockup-dark.svg` (White wordmark + Mint mark on Ink `#08140F` rail and dark surfaces)
  - `/logo/mark-light.svg` / `/logo/mark-dark.svg` (Collapsed 64px navigation rail)
  - `/logo/favicon.svg` (Document favicon in `control.html`)
- **Typography:**
  - Primary UI & headings: `Schibsted Grotesk` (loaded via `@fontsource/schibsted-grotesk`)
  - Numeric/tabular & reference codes: `IBM Plex Mono` (`font-variant-numeric: tabular-nums` restricted strictly to prices, quantities, balances, timestamps, and IDs via `.cc-mono` / `.cc-tabular`).
- **Color Architecture (Semantic Light & Dark):**
  - Brand Ink (`#08140F`): Persistent brand anchor for navigation rail (dark ink in light mode for institutional contrast, deep obsidian surface in dark mode).
  - Primary Action & Brand Accent: `#00875F` (Light) / `#2EE6A6` (Dark, paired with `#08140F` text on solid primary buttons for WCAG AA/AAA contrast).
  - Binary Contract Semantics (never green for YES):
    - `YES` Contract: Cobalt `#1763D6` (Light) / `#6FA8FF` (Dark)
    - `NO` Contract: Rose `#C22F6B` (Light) / `#F87171` (Dark)
  - Operational Semantics:
    - Nominal / Healthy: Emerald `#059669` / `#34D399`
    - Attention / Overdue: Amber `#B45309` / `#FBBF24`
    - Critical / Halted / Rejected: Crimson `#DC2626` / `#F87171`

### 3.2 Anti-Pattern & Copy Governance Rules
1. **No developer jargon in operator surfaces:** Removed references to `HttpOnly`, `CSRF tokens`, `SQLite`, `PostgreSQL`, `/api/admin/...`, `Not yet instrumented`, `Embedded worker · 1 lease(s)`, `raw_payload`, `Two-admin rule` (replaced with `Dual-approval control` / `Independent sign-off`), `Mode play · Provider fake` (replaced with `Simulation · Paper rail`), `Always manual` / `Manual gated` (replaced with `Manual review` / `Guided confirmation`), and raw source slugs like `bnr_cbr` without display titles.
2. **Low-level engineering telemetry** (database parity, schema notes, worker lease diagnostics) is isolated inside an opt-in collapsible **"Technical diagnostics"** section at the bottom of `Platform Health`.
3. **No decorative AI-slop artifacts:** Zero pulsing dots, zero thick colored left-card borders, zero pill clutter, zero horizontal table clipping at standard 1280px–1440px desktop viewports.

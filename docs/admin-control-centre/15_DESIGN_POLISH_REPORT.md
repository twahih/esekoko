# eSokoko Control Centre — Exchange-Grade Design & UX Polish Report

## 1. Executive Summary

The dedicated eSokoko Control Centre (`/control`) has been upgraded from a generic slate-and-white administration dashboard into an institutional, exchange-grade operations platform anchored in the official **Esekoko** identity (`Schibsted Grotesk`, `IBM Plex Mono`, Brand Ink `#08140F`, Brand Emerald `#00875F`, Brand Mint `#2EE6A6`), with first-class **Light and Dark themes** across all 11 operational domains and zero loss of functional parity.

Design research grounding this upgrade is documented in `docs/admin-control-centre/14_EXCHANGE_DESIGN_RESEARCH.md` (synthesizing Kalshi Pro, Nasdaq Market Surveillance, CME Global Command Center, Coinbase Prime, Polymarket, and Stripe Dashboard).

---

## 2. Official Brand & Visual Token Architecture

- **Typography (`frontend/control.html`, `frontend/src/control/main.tsx`, `frontend/src/control/control.css`):**
  - UI & headers: `Schibsted Grotesk` (`@fontsource/schibsted-grotesk` weights 400–700).
  - IDs, prices, ledger figures, timestamps, hashes, and telemetry: `IBM Plex Mono` with `tabular-nums` (`.cc-mono`, `.cc-tabular`).
- **Official Esekoko Palette (`--cc-*` semantic CSS tokens in `control.css`):**
  - **Light mode (default):** Warm-neutral exchange canvas (`#F5F7F6`), crisp card surfaces (`#FFFFFF`), subtle recessed panels (`#EDF2EF`), Ink (`#08140F`), Emerald primary (`#00875F`), paired with the dark Esekoko Ink navigation rail (`#08140F`).
  - **Dark mode (`.dark` class via `@custom-variant dark (&:where(.dark, .dark *));`):** Deep Esekoko Ink canvas (`#08140F`), elevated forest surfaces (`#0F1F18` / `#142820`), muted structural hairlines (`#20352B`), high-contrast off-white ink (`#F1F7F4`), and Mint primary (`#2EE6A6`).
  - **Binary Contract Outcome Semantics:** **Green never means YES.** `YES` outcomes use Cobalt (`#1763D6` light / `#6FA8FF` dark) and `NO` outcomes use Rose (`#C22F6B` light / `#FB7185` dark), preserving emerald exclusively for operational health/nominal states (`--cc-nominal`).
- **Official Brand Logos (`AppShell.tsx`, `LoginGate.tsx`, `control.html`):**
  - Rail lockup uses `/logo/lockup-dark.svg` (collapsed rail uses `/logo/mark-dark.svg`).
  - Login gate displays `/logo/lockup-dark.svg` on the left Ink brief and theme-responsive mark on light/dark sign-in views.
  - Browser tab favicon uses `/logo/favicon.svg`.
- **Zero-Flicker Theme Switcher (`theme.ts`, `control.html`, `ui.tsx`):**
  - Pre-paint inline script reads `localStorage` (`esokoko-control-theme`) or OS preference before first paint.
  - Live `ThemeToggle` accessible from both the operator top bar (`AppShell.tsx`) and the pre-auth sign-in gate (`LoginGate.tsx`), synchronized across browser tabs.

---

## 3. Developer Jargon Removal & Operational Vocabulary

All implementation/architecture copy was removed from primary operator surfaces and replaced with concise venue operations terminology:

- **Sign-in (`LoginGate.tsx`):** Replaced `"HttpOnly session cookies, CSRF tokens"`, `"Password + TOTP"`, `"Two-admin rule"`, and internal milestone copy with institutional venue briefing (`"Two-factor access"`, `"Dual-control governance"`, `"Full audit trail"`).
- **Command Overview (`OverviewView.tsx`):**
  - Replaced `"Source: /api/admin/metrics"` with venue environment context (`Simulation desk` / `Live exchange`).
  - Replaced `"SQLite backups on disk"`, `"PostgreSQL request path"`, and `"Not yet instrumented"` with operator-focused readiness rows (`Latest backup snapshot`, `Lifecycle backlog`, `Emergency trading stop`, `Background worker`).
  - Replaced `"Always manual"`, `"Manual gated"`, and raw feed slugs (`nisr_cpi`, `bnr_cbr`, etc.) with clean source labels (`formatSourceName()`) and plain-English policy labels (`Manual review`, `Operator gated`, `Automated`).
- **Markets (`MarketsWorkspace.tsx`, `MarketSupplyViews.tsx`):** Replaced `"Cursor-paginated catalog..."` with exchange lifecycle phrasing; replaced raw slugs with `formatSourceName()` and Cobalt/Rose binary prices.
- **Trading & Resolutions (`TradingWorkspace.tsx`, `ResolutionsWorkspace.tsx`):**
  - Upgraded tabs to `Working orders`, `Execution tape`, `Exposure & surveillance`, `Risk & market halt`, `Market making`.
  - Replaced `"Two-admin rule"` phrasing with `"Dual-approval workflow"`; replaced `raw_payload #...` with clean `Evidence #...` links; applied `sideTextTone()` so `YES`/`NO` match exchange Cobalt/Rose tokens.
- **Users & Finance (`UsersWorkspace.tsx`, `FinanceWorkspace.tsx`):**
  - Removed raw endpoint path disclosures (`GET /api/admin/finance/investigations`).
  - Upgraded ledger slide-over detail drawer to structured key-value grids instead of raw JSON `<pre>` dumps.
- **Data Sources (`SourcesWorkspace.tsx`) & Platform Health (`HealthWorkspace.tsx`):**
  - Replaced `"no hard-delete endpoint exists"` with lifecycle disabling guidance; replaced `"Manual only (locked)"` with `"Manual review"`; replaced `raw_payload` terminology with `"Evidence"`.
  - Placed storage/pool capabilities (`healthPostgres`) and worker/backup instrumentation telemetry behind an opt-in collapsed `"Technical diagnostics"` disclosure inside `HealthWorkspace.tsx`, keeping primary operator dashboards uncluttered.
- **Governance (`GovernanceWorkspace.tsx`):**
  - Updated clearance matrix role badges (`Maker`, `Checker`, `Legacy`, `PII`) to theme-adaptive CSS variables (`--cc-info-*`, `--cc-nominal-*`, `--cc-warning-*`, `--cc-surface`) for crisp dark and light legibility.

---

## 4. Shared Primitives & Modular Upgrades

- Added shared primitives in `frontend/src/control/components/ui.tsx` (`ThemeToggle`, `PageHeader`, `StatusBanner`, `ModalShell`).
- Upgraded every Control Centre workspace (`OverviewView`, `MarketsWorkspace`, `MarketSupplyViews`, `TradingWorkspace`, `ResolutionsWorkspace`, `UsersWorkspace`, `FinanceWorkspace`, `SuggestionsWorkspace`, `ModerationWorkspace`, `SourcesWorkspace`, `HealthWorkspace`, `GovernanceWorkspace`, `CommandPalette`, `StepUpModal`, `DomainLandingView`, `ControlApp`) to `--cc-*` semantic surface classes (`.cc-card`, `.cc-card-subtle`, `.cc-table-head`, `.cc-table-body`, `.cc-table-row`, `.cc-input`, `.cc-btn-primary`, `.cc-btn-secondary`, `.cc-btn-danger`, `.cc-tab-active`, `.cc-tab-idle`).

---

## 5. Verification Results

- **Static & Unit Tests (`npm test` / `bun test`):** 104 passed, 0 failed (1,420 assertions across 22 files), including `frontend/src/__tests__/control-design-polish.test.tsx` enforcing Esekoko token definitions, light/dark storage logic, Cobalt/Rose YES/NO binary semantics, clean formatting helpers, zero legacy hex leaks (`#0F172A`, `#F8FAFC`, `bg-white`, etc.), and zero developer jargon strings across all Control Centre UI components.
- **TypeScript (`npx tsc --noEmit`):** 0 errors.
- **Backend Suite (`python3 -m pytest -q`):** 199 passed, 1 skipped.
- **Production Bundle & Lint:** Verified cleanly via `compile_applet` and `lint_applet`.
- **Browser Capture Note:** Live headless browser screenshots could not be captured inside this container because Playwright/Chromium binaries are not installed in the runtime environment.

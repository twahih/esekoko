# 08 — eSokoko Control Centre Design System

## 1. Visual Identity & Aesthetic Distinction

**eSokoko Control Centre** intentionally departs from the consumer trading aesthetic of **eSokoko Market** (`#08140F` dark green/mint card-driven retail UI):

| Dimension | eSokoko Market (Public) | eSokoko Control Centre (Private) |
| :--- | :--- | :--- |
| **Role** | Retail discovery, trading, social | Institutional exchange supervision & governance |
| **Canvas** | High-contrast dark-emerald consumer | Crisp cool light-slate (`#F8FAFC`) workspace with dark-slate (`#0F172A`) fixed left rail |
| **Surfaces** | Rounded cards (`12px`), vivid Yes/No buttons | Flat single-elevation panels (`6px–8px`), `1px` hairline borders (`#E2E8F0`), zero nested cards |
| **Density** | Airy browsing cards | High-density data grids (`36px–40px` row height) optimized for 1440px & 1280px desks |
| **Typography** | Expressive display + playful probabilities | `Plus Jakarta Sans` UI + `IBM Plex Mono` (`tabular-nums`) for every figure, ID, balance, timestamp, and hash |
| **Color Mood** | Energetic mint (`#2EE6A6`) & blue/red fills | Restrained 60-30-10 neutral slate with strict semantic text labels (emerald/amber/crimson) |

---

## 2. Color System (60-30-10 Discipline)

### Neutral Structural Tokens (90% of pixels)
| Token | Value | Usage |
| :--- | :--- | :--- |
| `--cc-rail` | `#0F172A` | Left navigation sidebar background |
| `--cc-rail-active` | `#1E293B` | Active nav row background |
| `--cc-rail-text` | `#CBD5E1` / `#FFFFFF` | Inactive / active sidebar labels |
| `--cc-canvas` | `#F8FAFC` | Main workspace background |
| `--cc-surface` | `#FFFFFF` | Table, detail pane, drawer, dialog surface |
| `--cc-surface-subtle` | `#F1F5F9` | Table header row, segmented control track, hover tint |
| `--cc-border` | `#E2E8F0` | 1px hairline dividers everywhere (no heavy drop shadows) |
| `--cc-ink` | `#0F172A` | Primary headings, active text, figures |
| `--cc-muted` | `#475569` | Secondary descriptions, metadata |
| `--cc-subtle` | `#64748B` | Captions, table column headers |

### Semantic Status & Action Tokens (10% budget — NEVER color-only!)
| Token | Hex | Paired Text Label Examples |
| :--- | :--- | :--- |
| `--cc-accent` | `#0F172A` | Primary button (`Approve`, `Save`, `Run Reconciliation`) |
| `--cc-nominal` | `#059669` | `Open`, `Healthy`, `Matched`, `Balanced`, `Approved` |
| `--cc-warning` | `#B45309` | `Pending Review`, `Paused`, `Gated`, `Stale`, `Overdue` |
| `--cc-critical` | `#B91C1C` | `Disputed / Frozen`, `Error`, `Mismatch`, `Emergency Stop`, `Suspended` |
| `--cc-info` | `#1D4ED8` | `Scheduled`, `Determined`, `Under Review` |

> **Accessibility rule:** Critical states always pair color with explicit plain-language text (never color dots or hues alone). All text achieves WCAG AA `>= 4.5:1` contrast.

---

## 3. Typography & Tabular Numerals

- **Primary UI Font (2+1 rule):** `Plus Jakarta Sans` (weights `400`, `600`, `700`).
- **Numeric & Technical Outlier:** `IBM Plex Mono` with `font-variant-numeric: tabular-nums` on **all** IDs, RWF amounts, contract quantities, percentages, prices, timestamps (UTC & CAT), and SHA-256 hashes.
- **Scale:**
  - Page Title: `20px` / `700` / `-0.015em`
  - Section Heading: `14px` / `600`
  - Body / Table Cell: `13px` / `400` (`1.45` line-height)
  - Table Header / Field Label: `11px` / `600` (sentence case, no all-caps shouting!)
  - KPI Primary Figure: `22px` / `700` / `tabular-nums`

---

## 4. Layout, Spacing & Elevation Rules

- **No nested cards:** Single-elevation panels separated by `16px–24px` whitespace and `1px solid var(--cc-border)` hairlines.
- **No thick left accent bars:** Use hairline borders or subtle tonal background shifts (`--cc-surface-subtle`).
- **Zero-pill static metadata:** Categories, statuses, timestamps, source types, and confirmations render as crisp unboxed text separated by `·` or `/` — reserve rounded bordered controls strictly for interactive `<button>` filter tabs.
- **No pulsing decorative dots or fake telemetry tickers.**
- **Radius scale:** `6px` inputs/buttons/controls, `8px` panels/drawers/modals.
- **Control sizing:** `32px–36px` compact desktop heights (`>= 40px` touch target on mobile drawers); horizontal padding `>= 2×` vertical padding.

---

## 5. Core Reusable Components

1. **AppShell:** Dark `240px` left rail (collapsible to `64px` or drawer `<1024px`) + `52px` top breadcrumb bar + conditional Emergency Stop banner + scrollable main canvas.
2. **CommandPalette (`Ctrl+K`):** Keyboard-first modal searching entities and jumping to any route or quick action.
3. **OpsTable:** Explicit column schema, sortable headers, right-aligned numeric columns, `38px` rows, sticky header, server-side pagination footer (`Showing 1–50 of 4,218`), loading skeletons, empty state with recovery button, error state with retry.
4. **QueueSplitView:** 320px left actionable item list + wide right investigation/decision workspace (used for Resolutions, Disputes, KYC, Suggestions, Moderation).
5. **EntityHeader:** Breadcrumb, primary title/ID, unboxed inline status & key metadata, right-aligned action group (max 1 primary dark CTA + 2 secondary outline actions).
6. **ConfirmImpactModal:** Required for destructive/governance mutations — displays affected record count (e.g. `14 open orders will be cancelled`), mandatory reason textarea, and explicit `Confirm` / `Cancel` buttons.
7. **SlideOverDrawer:** `460px` contextual inspector for ledger entries, trades, audit events, and webhook delivery attempts without leaving the filtered table.
8. **ActivityTimeline:** Clean chronological vertical list with `IBM Plex Mono` timestamp, actor name/role, action label, and JSON-diff expandable details.
9. **MakerCheckerCard:** Two-column governance comparison showing Proposal (Maker), Independence Verification, Evidence SHA-256 + Cross-Check, Checklist, and Independent Approval (Checker).
10. **HonestyBanner:** Subtle neutral strip clearly labeling any view showing `"Illustrative sample data — not live exchange metrics"` (for prototypes) or `"Not yet instrumented"` (for pending backend telemetry).

---

## 6. Motion & Responsive Behavior
- Transitions settle in `120ms–180ms` using `transform` / `opacity` only (`prefers-reduced-motion` respected).
- **1440px (primary):** Full rail + split panes + side-by-side detail rails.
- **1280px (secondary):** Rail narrows to `220px`; right contextual rail stacks neatly below primary pane when needed.
- **`<1024px` (tablet/mobile fallback):** Sidebar converts into slide-out drawer; tables scroll horizontally with pinned first column; critical KYC/Dispute/Emergency Stop actions remain readable and >= 44px tap height.

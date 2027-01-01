# 04 — Information Architecture & Route Structure

## 1. Dual-Application Separation

Two distinct front-end experiences, served cleanly from the same repository and backend:

| Experience | URL Prefix | Audience | Shell & Visual Tone |
| :--- | :--- | :--- | :--- |
| **eSokoko Market** | `/`, `/markets/*`, `/sports/*`, `/portfolio`, `/wallet`, `/suggestions`, `/social`, `/account` | Traders & Public | Consumer prediction-market UI; **zero admin modules in primary nav** |
| **eSokoko Control Centre** | `/control/*` | Authorized Admins | Private operations shell: fixed dark-slate left rail (`240px`), crisp light-slate canvas, breadcrumb topbar, global `Ctrl+K` search |

> **Deployment Note:** In the existing Vite + FastAPI architecture (`app/main.py:6456` SPA catch-all), `/control/*` can be served either as a separate Vite entry/bundle (`control.html` -> `frontend/dist/control.html` with route-level code splitting) OR as a lazy-loaded top-level route branch before the public marketplace layout mounts. **Recommended:** separate Vite multi-page entry (`control.html`) sharing common API client/contracts so public marketplace users never even download admin JS bundles (smaller public bundle + cleaner boundary). Server-side API auth remains the actual security boundary.

---

## 2. Navigation Hierarchy (11 Primary Domains in 4 Operational Groups)

Instead of listing database tables or stuffing disparate views into one file, navigation is grouped by **operational responsibility** across **11 primary domains**:

1. **Command Overview** (`/control`) — *Existing partial (`dashboard`, `overview`, `metrics` unused in FE)*
2. **Markets** (`/control/markets`) — *Existing (`markets`, `events`, `nba/markets`); v2 pagination added in M0*
3. **Trading Operations** (`/control/trading`) — *Partial (`risk`, `liquidity`); global `/orders` & `/trades` added in M0*
4. **Resolutions & Disputes** (`/control/resolutions`) — *Partial (`determinations/pending`); global `/disputes` & `/determinations` added in M0*
5. **Users & Accounts** (`/control/users`) — *Partial (`users` capped at 200); v2 pagination added in M0*
6. **Suggestions** (`/control/suggestions`) — *Existing (`/api/suggestions`)*
7. **Moderation & Support** (`/control/moderation`) — *Partial (queue/support exist); `/moderation/audit` added in M0*
8. **Financial Integrity** (`/control/finance`) — *Partial (`finance` capped); `/ledger`, `/payments`, `/adjustments`, `/finance/investigations` added in M0*
9. **Data Sources & Market Intelligence** (`/control/sources`) — *Existing runners/gates; paginated `observations`, `sync_runs`, `evidence` archive & verify added in M0*
10. **Platform Health** (`/control/health`) — *Partial (`readiness`, `metrics`); `/health/{workers,push,backups,sources,postgres}` added in M0*
11. **Governance** (`/control/governance`) — *Partial (`roles`, `audit` capped at 300); v2 `audit`, `webhooks/{id}/deliveries`, `api-keys/{id}/usage` added in M0*

> **Status classification:** *Existing & verified* = implemented and tested on current backend. *Existing but unexposed/capped* = backend exists with missing read API or arbitrary `LIMIT`. *New implementation (M0)* = added as backend foundation in M0. *Future enhancement (M1+)* = UI/RBAC/PostgreSQL request-path work outside M0.

```text
eSokoko Control Centre
│
├── OVERVIEW
│   └── Command Overview                    /control
│
├── EXCHANGE OPERATIONS
│   ├── Markets                             /control/markets
│   │   ├── All Markets (catalog)           /control/markets
│   │   ├── Create Market                   /control/markets/new
│   │   ├── Event Groups                    /control/markets/events
│   │   ├── NBA Schedule & Bulk Publish     /control/markets/nba
│   │   ├── RPL Matchday Supply             /control/markets/rpl
│   │   └── Market Detail Workspace         /control/markets/:marketId
│   │       ├── ?tab=overview
│   │       ├── ?tab=orderbook
│   │       ├── ?tab=trades
│   │       ├── ?tab=resolution
│   │       └── ?tab=audit
│   ├── Trading                             /control/trading
│   │   ├── Orders Explorer                 /control/trading?tab=orders
│   │   ├── Executed Trades                 /control/trading?tab=trades
│   │   ├── Positions & Exposure            /control/trading?tab=exposure
│   │   ├── Risk Limits & Emergency Stop    /control/trading?tab=risk
│   │   └── Liquidity Bot                   /control/trading?tab=liquidity
│   └── Resolutions & Disputes              /control/resolutions
│       ├── Awaiting Resolution / Approval  /control/resolutions
│       ├── Open Disputes & Frozen          /control/resolutions/disputes
│       ├── Overdue Publications            /control/resolutions/overdue
│       └── Resolution Workbench            /control/resolutions/:marketId
│
├── CUSTOMERS & COMMUNITY
│   ├── Users & Accounts                    /control/users
│   │   ├── Account Directory               /control/users
│   │   ├── KYC Review Queue                /control/users/kyc
│   │   └── User Detail Workspace           /control/users/:userId
│   │       ├── ?tab=overview
│   │       ├── ?tab=positions
│   │       ├── ?tab=orders
│   │       ├── ?tab=ledger
│   │       ├── ?tab=community
│   │       └── ?tab=audit
│   ├── Suggestions                         /control/suggestions
│   │   ├── Intake Queue                    /control/suggestions
│   │   └── Suggestion Detail               /control/suggestions/:id
│   └── Moderation & Support                /control/moderation
│       ├── Reported Content                /control/moderation
│       ├── Support Inbox                   /control/moderation/support
│       └── Moderation Audit                /control/moderation/audit
│
├── INTEGRITY & SYSTEMS
│   ├── Finance                             /control/finance
│   │   ├── Reconciliation Summary          /control/finance
│   │   ├── Ledger Explorer                 /control/finance/ledger
│   │   ├── Payments                        /control/finance/payments
│   │   └── Settlement Adjustments          /control/finance/adjustments
│   ├── Data Sources                        /control/sources
│   │   ├── Registry & Operator Runs        /control/sources
│   │   ├── NISR CPI Operator               /control/sources/nisr-cpi
│   │   ├── Rwanda Supply Operators         /control/sources/rwanda
│   │   ├── Observations & Vintages         /control/sources/observations
│   │   ├── Evidence Archive                /control/sources/evidence
│   │   ├── Automation Gates                /control/sources/gates
│   │   └── Legacy Connectors & Proposals   /control/sources/connectors
│   ├── Platform Health                     /control/health
│   │   ├── Runtime & DB Readiness          /control/health
│   │   ├── Workers & Leases                /control/health/workers
│   │   ├── Push & Delivery Outbox          /control/health/push
│   │   └── Backups & Feature Flags         /control/health/backups
│   └── Governance                          /control/governance
│       ├── Admin Accounts & Roles          /control/governance
│       ├── Audit Log Explorer              /control/governance/audit
│       ├── Webhooks & API Keys             /control/governance/integrations
│       ├── Settings & Branding             /control/governance/settings
│       └── My Security & TOTP              /control/governance/security
│
└── AUTH (unauthenticated shell)
    └── Control Centre Sign-In              /control/login
```

---

## 3. Cross-Module Entity Relationships

Every major operational object links directly to its neighbors so investigations never hit dead ends:

```text
Suggestion ──(explicitly convert)──► Market Draft ──(schedule/open)──► Market
                                                                         │
          ┌────────────────────┬────────────────────┬────────────────────┤
          ▼                    ▼                    ▼                    ▼
     Event Group          Order Book &         Market Links         Determination
  (mutually exclusive)    Orders / Trades    (Game / Series)       (2-admin + hash)
                               │                    │                    │
                               ▼                    ▼                    ▼
                             User ◄─────────── Data Source           Dispute
                               │              (raw_payloads)     (freezes settle)
                               ▼                    │                    │
                       Ledger Entries ◄─────────────┴────── Settlement / Adjustments
                               │
                               ▼
                         Admin Audit Log
```

---

## 4. Persistent Shell Layout & Chrome Budget

- **Left Sidebar (`240px` expanded, `64px` collapsed icon-only option, drawer `< 1024px`):** Fixed dark slate `#0F172A`, single brand wordmark (`eSokoko Control`), 4 subtle group headers, 11 primary items with compact unboxed queue counts (e.g., `Resolutions  4`), and bottom pinned account/role indicator + Sign out.
- **Top Breadcrumb Bar (`52px`):** Left = contextual breadcrumb (`Markets / Dec 2026 Urban CPI / Above 21.5%`); Center/Right = Global Search trigger (`Search or jump… Ctrl+K`) + compact utility menu (TOTP status, switch to public Market in new tab).
- **Emergency Stop Global Banner (conditional, `36px`):** Only renders when `emergency_stop === true` — high-contrast crimson bar across every `/control/*` page linking to `/control/trading?tab=risk`.
- **Main Content Area (`flex-1`, fluid up to `1440px–1600px`):** Dedicated workspace with compact page header, segmented view tabs where needed, and full-width hairline tables or split-pane investigation views.
- **Slide-Over Contextual Drawer (`420px–520px`, optional):** Used inside dense tables (Ledger Explorer, Trades, Audit Log, Webhook Deliveries) so operators inspect linked detail records without losing scroll position or filters.

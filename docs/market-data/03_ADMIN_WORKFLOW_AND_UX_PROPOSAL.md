# 03 — Admin Workflow and UX Proposal

## Design Goals
Transform the Control Centre's `Data Sources` and `Markets` sections from fragmented technical tabs into a calm, exchange-grade operating console where any non-developer administrator can immediately answer:
1. Where does external data come from?
2. How did it enter eSokoko, and did the last run succeed?
3. What fixtures or numeric readings are waiting to be reviewed?
4. How do I turn a fixture into draft market(s)?
5. How do I propose a resolution from an official numeric reading?
6. What is actually automated versus manual?

---

## 1. Unified Navigation Structure

### `Data Sources` Workspace
Primary tabs reduced from **7 overlapping tabs → 5 clear tabs**:

1. **`Sources`** (default) — Unified Source Catalogue + Selected Source Detail panel:
   - Shows every registered feed (`sportscore`, `rpl_official`, `nisr_cpi`, `bnr_fx`, `bnr_cbr`, `open_meteo`, `rse`, `worldbank`, `rdb`, `api_football`, `dummy`).
   - Clear status indicators: **Active (Scheduled)**, **Operator Run**, **Manual Only**, **Feature Flag Off**, **Not Configured**, **Error**.
   - Single-row summary: Ingestion mode, Health, Last run, Imported count, Linked markets.
   - Clicking any source opens an inline detail panel with:
     - **Overview & Capabilities** (exact stages supported vs. manual-only)
     - **Configure** (instance settings, enable/disable toggle, daily limit)
     - **Run / Import** (context-appropriate form — scheduled sync for SportScore, upload/fetch runner for NISR CPI, RPL, BNR FX, BNR CBR, Open-Meteo, RSE, World Bank — **never** a broken `Sync` button returning `409`!)
     - **Run History** (unified `sync_runs` rows for both scheduled and operator runs)
     - **Diagnostics** (last error, evidence count, gate status)
2. **`Imported data`** — Versioned readings (`observations`):
   - Filter by source, series code, period, and match status.
   - Explicit **`Rule match`** column showing whether a reading matches an existing closed market (`Matched`), is a fixture summary count (`Non-numeric / fixture count`), has a period mismatch (`Period mismatch`), or has no linked market (`No market rule`).
   - **`Propose resolution`** button replaces ambiguous `Promote` — enabled **only** when `rule_match_status === 'matched'`, otherwise disabled with the exact plain-English reason visible.
3. **`Evidence archive`** — Raw archived HTML/PDF/JSON payloads with SHA-256 verification.
4. **`Automation`** — Stage-by-stage honest breakdown (`Scheduled Sync`, `Event Import`, `Draft Creation`, `Publication`, `Resolution Proposal`, `Final Settlement`) alongside source confirmation counters and circuit-breaker health. Explicitly discloses the legacy NBA `ISOKO_MODE=play` behavior and marks unimplemented auto-proposal workers as **Manual only**.
5. **`Connectors`** — Clearly labeled *Operational integrations (payments, SMS, webhooks, generic HTTP)* so operators never confuse these with market data sources.

### `Markets` Workspace
Primary tabs reduced from **5 hard-coded/fragmented tabs → 4 scalable, data-driven tabs**:

1. **`All markets`** — Exchange catalog with search, status/category/source filters, bulk lifecycle controls, and drill-down.
2. **`Events`** — Unified **Event Catalogue** replacing hard-coded `NBA schedule`, `RPL matchday`, and `Event groups`:
   - Filters: Search, Kind (`All` / `Fixture` / `Group`), Category, Competition/League, Status, Source.
   - Displays fixture identity (`rpl:388`, matchweek, kickoff time in UTC, teams/score) so first-leg and return matches are immediately distinguishable.
   - Explicit **`Create draft market(s)`** action opening a template preview modal that shows the exact draft markets to be created (e.g., 3-way Home/Draw/Away for RPL, 2-way Moneyline for NBA), warns that they will be created as **Drafts**, and never silently publishes.
   - Inline links to existing linked markets (`#101 · Open`, etc.).
3. **`Create market`** — Manual creation wizard (plus option to start from a template or CSV import).
4. **`Templates`** — Read-only catalogue of reusable market templates (`nba_moneyline_2way`, `football_3way_90m`, `cpi_threshold_binary`, `cpi_bucket_group`, `fx_threshold_binary`, `manual_binary`) showing outcome structure, rule wording pattern, official resolution source, and eligible categories.

*Legacy deep links (`/control/markets/nba`, `/control/markets/rpl`, `/control/markets/events`, `/control/sources/nisr-cpi`, `/control/sources/rwanda`) continue to resolve cleanly into the unified tabs pre-filtered to the matching source/competition so no bookmark breaks.*

---

## 2. Core Operator Journeys

### Journey A — Importing & Listing a Rwanda Premier League Matchday
1. Open **Data Sources → Sources → Rwanda Premier League Official**.
2. In **Run / Import**, choose `Fixtures` and click **Fetch live** or paste HTML (with optional **Dry run** preview).
3. The backend archives raw HTML evidence, records a `sync_runs` row, upserts every parsed fixture into `games` (keeping first-leg and return matches distinct via `rpl:{external_id}`), and syncs any rescheduled kickoff times.
4. Click **Open in Event Catalogue** → filters directly to `Rwanda Premier League`.
5. Click **Create draft market(s)** on any fixture → select `Football 3-Way (90 min)` → preview the 3 binary markets (Home, Draw, Away) → confirm creation.
6. Markets appear as **Draft** in **Markets → All markets** ready for operator review and explicit publication.

### Journey B — Resolving an NISR CPI Market
1. Open **Data Sources → Sources → NISR Consumer Price Index**.
2. Run with HTML/PDF upload or live fetch for period `2026-12`.
3. Open **Data Sources → Imported data** → locate `RWA.CPI.URBAN.YOY` for `2026-12`.
4. Row shows **`Matched`** with linked closed market ID(s).
5. Click **`Propose resolution`** → submits a two-admin determination proposal attached to the SHA-256 archived evidence.
6. Second admin approves under **Resolutions & Disputes**.

### Journey C — Handling an Empty Backend Database
1. Fresh backend starts with zero fake markets, zero fake events, and zero fake observations.
2. **Markets → All markets**, **Markets → Events**, and **Data Sources → Imported data** show crisp empty states explaining what to do next (e.g., *"No imported events yet. Run Rwanda Premier League or enable SportScore under Data Sources to import fixtures."*).

---

## 3. Terminology Alignment (No Developer Jargon)
- `Promote` (on observations) → **`Propose resolution`**
- `Promote` (on events/fixtures) → **`Create draft market(s)`**
- `Observations` → **`Imported data`** (keeps API/technical series code secondary)
- `Rwanda supply` / `NISR CPI operator` → Integrated directly into each source's **Run / Import** panel inside **`Sources`**
- `Automation gates` → **`Automation`** (explicit stage table showing active vs. manual-only)

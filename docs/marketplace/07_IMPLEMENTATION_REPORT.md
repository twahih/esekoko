# eSokoko Public Marketplace & Market Creation — Implementation Report

**Document:** `docs/marketplace/07_IMPLEMENTATION_REPORT.md`  
**Status:** Complete  

---

## 1. Root Causes Resolved

1. **Duplicate Sports & Weather Market Cards**
   - Rwanda Premier League fixtures (3-way Home/Draw/Away) and Weather/Economic bucket series are genuinely separate binary contracts in the ledger (`markets` rows) so order-book matching, settlement, and accounting remain isolated and auditable.
   - Previously, `markets.event_id` was missing or unpopulated on fixture-backed markets, and public listing components rendered individual `markets` rows instead of grouping sibling contracts by canonical parent `events`.
   - Fixed at the data-model and API layers without changing settlement accounting or breaking existing fixture automation.

2. **Weather & Economic Scheduling Limitations**
   - Weather lacked multi-station, multi-variable, flexible date presets (`today`, `tomorrow`, `date`, `next_7_days`, `month`, `range`), explicit horizon separation (`forecast_window` <=16 days vs `scheduled_outlook` >16 days vs `historical_observation`), and mutually-exclusive bucket generation.
   - Economic markets lacked explicit separation between reporting period, market close time, and expected official publication time, plus 3-way BNR MPC Cut/Hold/Hike support.

3. **Control Centre Market Creation Fragmentation**
   - Market creation lacked a unified, category-aware workflow with a live public card preview and deep links from Events, Templates, and Imported Data.

---

## 2. Key Architecture & Code Changes

### Backend (FastAPI / SQLite / PostgreSQL)
- **`app/market_events.py`**: Shared canonical `events -> markets -> outcomes` helpers (`ensure_fixture_event`, `ensure_series_event`, `backfill_canonical_events_and_labels`, `fixture_short_labels`, `format_threshold_short_labels`, `unit_for_series`).
- **`app/migrations.py` & `app/pg.py`**: Migration 27 extends `events` (`event_kind`, `external_ref`, `starts_at`, `metadata_json`) and `markets` (`outcome_key`, `short_label_en/rw/fr`, `metadata_json`) and idempotently backfills existing game-linked markets and observation thresholds.
- **`app/sources/open_meteo.py`**: Added 6 Rwanda stations, 4 weather variables, Kigali-timezone date-window resolver (`resolve_date_window`), and honest horizon classification (`historical_observation`, `forecast_window`, `scheduled_outlook`).
- **`app/sources/rpl_official.py`**: Syncs canonical parent `events` rows on fixture import/reschedule via `ensure_fixture_event`.
- **`app/main.py`**: Preserves NBA auto-generation while attaching canonical fixture events & localized outcome labels; enriches `GET /api/events` and `GET /api/events/{id}` with canonical parent/child metadata.
- **`app/control_centre.py`**:
  - `GET /api/admin/v2/weather/capabilities` & `POST /api/admin/v2/weather/schedule` (multi-station, multi-variable, buckets/thresholds, duplicate prevention, historical live-open rejection).
  - `GET /api/admin/v2/economics/capabilities` & `POST /api/admin/v2/economics/schedule` (NISR CPI YoY/MoM, BNR CBR MPC Cut/Hold/Hike, BNR FX, World Bank CPI; strict `closes_at < expected_publication_at` validation; duplicate prevention).
  - `POST /api/admin/v2/events/create-with-markets` (atomic multi-outcome Event + 1–16 localized child markets creation with RBAC and audit trail).
  - Fixed capabilities queries to select `COALESCE(published, retrieved_at, updated) AS observed_at` matching the `observations` table schema, and included `outcome_key` in scheduled contract creation responses.

### Public Marketplace Frontend
- **`frontend/src/utils/eventGrouping.ts`**: Canonical grouping/sorting utilities (`groupMarketsToDisplayItems`, `resolveEventForMarket`, `sortEventMarkets` ordering `home -> draw -> away` and ascending numeric buckets, `countGroupedEvents`).
- **`frontend/src/types.ts`, `frontend/src/api/contracts/index.ts`, `frontend/src/api/adapters/backendAdapter.ts`**: Wired canonical event/outcome fields (`eventId`, `outcomeKey`, `shortLabel`, `thresholdValue`, `upperThresholdValue`, `expectedPublicationAt`, `metadata`) with zero mock leakage in `VITE_API_MODE=backend`.
- **`frontend/src/components/MarketCard.tsx`**: Kalshi-style grouped Event Card supporting single binary, 3-way fixture (`Home` / `Draw` / `Away`), NBA 2-way, and multi-outcome Weather/Economic buckets with `Prediction` and `Trader` modes.
- **`frontend/src/components/HomeView.tsx`, `frontend/src/components/nba/NbaHubView.tsx`**: Displays grouped Event Cards across Trending, Sports (RPL & NBA), Weather & farming, and Economy; accurate grouped event counts in side rails.
- **`frontend/src/components/MarketDetailView.tsx`**: Stacked outcome selector, `Important information` settlement banner, `How this settles` per-outcome rules dropdown, and 3-step `Timeline and payout` accordion.

### Control Centre Unified Market Builder
- **`frontend/src/control/control.css`**: Added `.cc-public-preview` light/dark CSS token bridge so the live preview renders the exact public `<MarketCard>`.
- **`frontend/src/control/controlApi.ts`**: Added typed Weather/Economics scheduler and multi-outcome event builder API methods; aligned `WeatherResolvedWindow` with backend `span_days` and `forecast_window`.
- **`frontend/src/control/components/MarketBuilderStudio.tsx`**: 5-mode Unified Market Builder (`Weather Scheduler`, `Economic Scheduler`, `Sports / Fixture`, `Multi-Outcome Event`, `Custom Binary`) with URL query pre-fill, sticky **Live Public Preview** (`EN/RW/FR`, `Prediction/Trader` toggle), and pre-flight readiness checklist.
- **`frontend/src/control/components/MarketSupplyViews.tsx`, `UnifiedEventsView.tsx`, `SourcesWorkspace.tsx`**: Exported `MarketBuilderStudio` as `CreateMarketView` and added `"Builder"` / `"Use in Builder"` deep links from fixtures, event groups, templates, and imported numeric observations while preserving all existing tab labels.

---

## 3. Defects Found & Fixed During Verification

1. **`observations.observed_at` SQL error in capabilities endpoints**: Replaced with `COALESCE(published, retrieved_at, updated) AS observed_at` in `app/control_centre.py`.
2. **Missing `outcome_key` in indicator scheduler response**: Added `outcome_key` to each created item returned by `_persist_scheduled_indicator_markets` in `app/control_centre.py`.
3. **Weather horizon banner mismatch (`forecast_window` / `span_days`)**: Caught during live Playwright screenshot inspection of Control Centre (`MarketBuilderStudio.tsx` fell through to `"Historical Observation Window"` and showed `(d)`). Fixed both `controlApi.ts` (`WeatherResolvedWindow`) and `MarketBuilderStudio.tsx`, rebuilt, and re-verified visually via Playwright screenshot (`Window: 2026-12-29 → 2027-01-04 (7d)` / `Live Forecast Eligible (<= 16d)`).

# 01 — Current Market Experience & Creation Audit

> Audit date: 2026-12-29 · Codebase commit inspected at workspace `/app/applet` · Baseline tests verified: `npm test` (115/115 pass), `pytest` (213 pass, 1 skip, 1 pre-existing fail — documented in Section 8).

---

## 1. Executive Summary

Automatic fixture ingestion and draft/auto market generation now work end-to-end inside eSokoko's Control Centre (`Markets → Events`), yet the **Public Marketplace** and the **Control Centre Market Creation** experience fail to present structured markets coherently:

1. **Sports fixtures split into multiple top-level cards** (e.g. each Rwanda Premier League match appears as 3 standalone cards; future multi-market NBA games would do the same) because Control Centre fixture market creation (`_create_markets_for_fixture()` in `app/control_centre.py:3203-3348`) and NBA auto-draft (`ensure_game_market_draft()` in `app/main.py:1025-1080`) insert rows into `markets` with **`event_id = NULL`**, linking only via `market_links (entity_type='game', entity_id=games.id)` and `markets.game_id`.
2. **Weather & Economic event groups still render ungrouped in Category Explorer** (3-card Weather rainfall event renders 3 duplicate cards above AND 3 cards below in `Weather & farming`!) because:
   - `HomeView.tsx` Explorer grid (`line 2549`) maps raw `explorerMarkets` directly to `<MarketCard>` **without grouping by `eventId` or passing `event` / `eventMarkets`**, whereas Trending (`line 1788`) does group by `m.eventId`.
   - Category views in `HomeView.tsx:2462-2495` render an extra duplicate highlight strip above the Explorer grid for Weather/Finance/Companies.
   - `frontend/src/api/backendAdapter.ts:124-135` hardcodes `shortLabel` extraction regexes **only** for the 3 Dec 2026 CPI buckets; all Weather, RPL, BNR CBR, FX, and future groups get `shortLabel = undefined`.
3. **Weather & Economic market creation is blocked behind prior observation ingestion** and lacks proper scheduling semantics:
   - `open_meteo.py` is hardcoded to a single Kigali URL (`forecast_days=7`), cannot schedule dates/ranges/months flexibly across the year, and mixes Open-Meteo's ~16-day forecast horizon with >16-day future outlook markets.
   - Economic series (`nisr_cpi`, `bnr_fx`, `bnr_cbr`, `worldbank`) rely on `control_create_market_from_observation` (`Sources → Imported data`) instead of natively separating **reporting period** vs **expected publication date** vs **trading close date**.
4. **Control Centre Market Creation (`CreateMarketView`)** only supports a single manual binary contract with no category-smart templates, no multi-outcome group builder, no Weather/Economics scheduler integration, and no **Live Public Preview** before Draft/Publish.

---

## 2. Current End-to-End Architecture & Lifecycle

| Layer | Concept | Storage / Code Location | Notes / Gaps |
|---|---|---|---|
| **External Data** | Fixtures (`games`), Indicators (`observations`) | `app/sources/*.py`, `app/main.py`, `app/control_centre.py` | Sports: `sportscore` (NBA), `rpl_official` (RPL). Economic/Weather: `open_meteo`, `nisr_cpi`, `bnr_fx`, `bnr_cbr`, `rse`, `worldbank`. |
| **Event Container** | Grouped Event / Sports Fixture | `events` table (`id`, `category`, `title`, `mutually_exclusive`, `source_key`) & `games` table | **Split brain**: Sports live in `games`, multi-outcome groups live in `events`. No unified `events` parent row created for sports fixtures. |
| **Market (Question)** | Individual tradable binary `YES`/`NO` contract | `markets` table (`id`, `event_id`, `category`, `title_*`, `rules_*`, `source`, `closes_at`, `expected_publication_at`, `latest_determination_at`, `contract_type`, `game_id`, `status`) | Orderbook (`orders`), fills (`trades`), positions (`positions`), ledger (`ledger`), and settlement all execute per `market_id`. |
| **Outcome / Contract** | Label & linkage of one market within an Event | `market_links` (`entity_type`, `entity_id`, `outcome`, `series_code`, `comparison`, `threshold_value`, `period`, `release_type`) | **Not returned by `market_view()`** in `app/main.py:1947`, starving public frontend of structured outcome keys, thresholds, periods, and fixture IDs. |
| **Public API** | Marketplace payloads | `GET /api/markets`, `GET /api/events`, `GET /api/nba/games`, `GET /api/rpl/matches` (`app/main.py`) | `/api/markets` returns flat list of open/active markets. `/api/events` only reads `events` table (excludes sports fixtures unless seeded by `app/seed.py`). |
| **Public UI** | Discovery & Trading | `HomeView.tsx`, `MarketCard.tsx`, `MarketDetailView.tsx`, `FeaturedCarousel.tsx`, `NbaHubView.tsx`, `NbaGameDetailView.tsx` | Grouping is inconsistent across tabs (`Trending` groups by `eventId`, `Explorer`/`Search`/`Watchlist` do not; `NbaHubView` leaks mock groups on sub-tabs). |

### Key Lifecycle Rule (Non-Destructive Guarantee)
In eSokoko's exchange ledger (`app/engine.py`, `app/migrations.py`), **every tradable YES/NO contract has its own `market_id`** backed by strict double-entry RWF accounting (`positions`, `orders`, `trades`, `ledger`).
Therefore, a 3-way football match **must** remain 3 distinct tradable `markets` records (`home`, `draw`, `away`) under 1 parent Event, and a Weather/CPI bucket event **must** remain N distinct `markets` records linked to 1 `event_id`. Fixing presentation means fixing relational Event-to-Market grouping and Event-aware UI rendering—**never deleting or collapsing valid market rows**.

---

## 3. Exact Trace: Rwanda Premier League (RPL) Workflow

1. **Ingestion (`app/sources/rpl_official.py`)**:
   - Operator runs `POST /api/admin/sources/rpl/run` (`target="fixtures"`).
   - `upsert_rpl_fixtures()` inserts/updates rows in `games` with `sport='football'`, `league='rwanda-premier-league'`, `source_key='rpl_official'`, `provider_ref='rpl:{external_id}'`, `matchweek`, `season`, `start_time`, `home_team_name`, `away_team_name`.
   - When kickoffs change, `upsert_rpl_fixtures()` updates `games.start_time` and shifts linked markets (`market_links entity_type='game'`).
2. **Market Generation (`app/control_centre.py:3203-3348`, `_create_markets_for_fixture`)**:
   - Triggered from Control Centre `Markets → Events` (`POST /api/admin/v2/events/fixture/{game_id}/create-markets` or `/auto-create`) with template `football_3way_90m` (`outcome_mode='three_way_90m'`).
   - Inserts **3 `markets` rows** (`home`, `draw`, `away`), sets `contract_type = okey` and `game_id = entity_id`, and writes 3 `market_links (entity_type='game', entity_id=game_id, outcome=home|draw|away)` rows.
   - **Root Cause #1 (`event_id = NULL`)**: `_create_markets_for_fixture` never creates or links a parent `events` row, leaving `markets.event_id = NULL` on all 3 markets (contrast with `app/seed.py`, which explicitly inserts a parent `events` row so seeded matches grouped!).
   - In `ISOKO_MODE=play` with `creation_mode='auto'`, all 3 markets open immediately (12 fixtures × 3 = 36 `open` markets).
3. **Public API & Frontend Exposure**:
   - `market_view()` (`app/main.py:1947`) serializes `event_id: None` and omits `game_id`, `outcome_key`, and `short_label_*`.
   - `HomeView.tsx:1788` computes `const key = m.eventId ?? 'single:' + m.id;` — since `eventId` is `undefined`, all 36 RPL markets become **36 separate cards** (`image_14712028.png`).
   - `HomeView.tsx:1479` Sports sidebar counts raw `markets` instead of grouped fixtures/events, displaying `Rwanda Premier League 36` instead of `12`.
   - Inside `MarketDetailView.tsx`, because `market.eventId` is null and `/api/events` has no RPL event row, clicking one outcome opens a dead-end single-market view without showing Home / Draw / Away sibling rows or combined multi-line chart.

---

## 4. Exact Trace: NBA Workflow & Test Regression Finding

1. **Ingestion (`app/main.py` SportScore full + live sync & `app/control_centre.py`)**:
   - `scheduled-full` fetches upcoming/live fixtures (`national-basketball-association`) into `games` (`source_key='sportscore'`). `scheduled-live` polls every `20s` when any NBA fixture is `live` (else `900s`).
   - Two creation paths exist:
     - **Path A (Control Centre `Events` tab)**: `_create_markets_for_fixture()` (`nba_moneyline_2way`) creates 1 binary market per game (`outcome_key='moneyline'`, `contract_type='moneyline'`, `game_id=game.id`, `event_id=NULL`).
     - **Path B (`ensure_game_market_draft`, `app/main.py:1025-1080`)**: Creates 1 binary market linked via `market_links (outcome='home')`, **`event_id=NULL`**, and in `mode='play'` calls `auto_publish_nba_market()`.
2. **Pre-existing Pytest Failure Diagnosed (`tests/test_integrations.py:547`)**:
   - `test_lifespan_scheduler_polls_live_every_20_seconds` fails at `assert fixture_game["market_status"] == "open"` (`None` observed).
   - **Exact Cause**: Following migration `26` (`docs/market-data/04_IMPLEMENTATION_AND_MIGRATION_REPORT.md`), automatic calls to `ensure_game_market_draft(con, game_id)` were removed from the SportScore `scheduled-full` sync loop (`app/main.py:1503-1519`, where only `close_or_pause_game_market` remained). Because `app/control_centre.py` uses explicit Events auto-create while `tests/test_integrations.py:547` expects `mode="play"` SportScore full-sync to auto-draft/publish upcoming fixtures (or `ensure_game_market_draft` was invoked during scheduled full sync in `play` mode), this mismatch must be resolved cleanly so Control Centre explicit workflow AND legacy `play`-mode SportScore integration contract both align cleanly.
3. **Why NBA Presentation Also Breaks Across Views**:
   - In `NbaHubView.tsx`:
     - `Games` tab renders game cards from `/api/nba/games` + `/api/markets`.
     - However, **`Futures`, `Awards`, `Player Futures`, `Events`, and `Guides` tabs (`NbaHubView.tsx:730-834`) unconditionally render static `NBA_MARKET_GROUPS` / `ODDS_GUIDES` mock data even when `VITE_API_MODE=backend`**, misleading operators and leaking non-backend markets!
   - When an NBA game has multiple markets linked (e.g., Moneyline + Spread + Total, or duplicate links before backfill) or is viewed in **Trending / Explorer / Search / Watchlist**, having `event_id = NULL` means `HomeView` cannot group fixture legs into a single Game Event Card (`El Gaish vs Ceramica` / Kalshi sports card pattern) or render sibling Spread/Total tabs inside `NbaGameDetailView` / `MarketDetailView`.

---

## 5. Why Weather & Economic Grouping Breaks on Public Pages

Inspection of `image_1bd7a3ed.png`, `HomeView.tsx`, `app/control_centre.py:3654-3722`, and `frontend/src/api/backendAdapter.ts`:

1. **`control_create_market_from_observation()` IS creating the `events` row**, e.g. `event:1` (`Kigali total rainfall — 2026-12`, linking markets `#95`, `#96`, `#97`).
2. **Yet `Weather & farming` renders 6 cards for 1 event**:
   - **Bug A (`HomeView.tsx:2549-2562`)**: Category Explorer renders `explorerMarkets.map((m) => <MarketCard key={m.id} state={state} market={m} />)` **without calling `groupMarketsToDisplayItems` or passing `event` / `eventMarkets`**! Every grouped event expands into all N child cards.
   - **Bug B (`HomeView.tsx:2462-2495`)**: When `!searchQuery` on `Weather & farming`, `Finance`, or `Companies`, `HomeView` renders a 3-column highlight strip of `categoryAllMarkets` (lines 2466-2485) **right above** `explorerMarkets` (which renders the exact same 3 markets again at line 2549!). Result: 3 markets render as **6 cards**.
   - **Bug C (`HomeView.tsx:2092-2246`)**: Rich hubs (`WeatherHubView`, `FinanceHubView`, `CompaniesHubView`) are gated behind `!isBackendMode`, leaving backend users with an ungrouped grid without timeframe/station context.
   - **Bug D (`frontend/src/api/backendAdapter.ts:124-135`)**: `mapBackendMarket` hardcodes `shortLabel` extraction only for 3 legacy CPI threshold strings (`22.0%`, `22.1%–23.5%`, `23.5%`). Weather thresholds (`>= 19mm`, `>= 24mm`, `>= 29mm`), FX thresholds, CBR decisions, and future CPI events render verbose titles instead of concise outcome rows.

---

## 6. Weather, Economic & Control Centre Creation Workflow Gaps

### A. Weather Creation & Scheduling (`app/sources/open_meteo.py` + `SourcesWorkspace.tsx`)
- Hardcoded single URL: `Kigali (-1.9441, 30.0619)`, `forecast_days=7`, fixed `daily=precipitation_sum,temperature_2m_max,temperature_2m_min`.
- Only inserts observations for `SERIES_KIGALI_RAIN` (`precipitation_sum` total over the fetched 7-day range); `SERIES_KIGALI_TMAX` is defined at line 21 but never recorded or selectable in scheduling.
- **No direct scheduler**: Operators cannot pick **Today / Tomorrow / Specific date / Next 7 days / Specific week / Full month / Custom date range**, nor pick other Rwanda weather stations (Huye, Musanze, Rubavu, Nyagatare, Rusizi).
- **No Forecast vs Horizon Distinction**: Open-Meteo `/v1/forecast` covers up to **16 days ahead** (`forecast_days <= 16`). Dates beyond 16 days must be handled honestly as **scheduled outlook contracts** settled via `archive-api.open-meteo.com` / Meteo Rwanda once the window finishes—never pretending live 16-day forecast API returns data 90 days out.
- **Coupled Creation**: Creating markets (`control_create_market_from_observation`) requires running an observation first (`POST /api/admin/sources/observations/{obs_id}/create-market`), forces immediate close offsets based on observation timestamp (`closes_at = now + 7d`), lacks duplicate prevention per `(series_code, period, comparison, threshold_value)`, and defaults status dangerously via `initial_status` instead of draft-by-default workflow.

### B. Economic Creation & Scheduling (`nisr_cpi.py`, `bnr_fx.py`, `worldbank.py`)
- Exact same observation-first bottleneck: Operators cannot create markets for upcoming **NISR Urban CPI** releases (`2027-01`, `2027-02`, ...), **BNR MPC CBR** meetings (`Q1 2027`, etc.), or **BNR USD/RWF Average FX** periods until an observation row exists or they manually type everything into raw `CreateMarketView`.
- **Conflated Timestamps**: `control_create_market_from_observation` sets `expected_publication_at = closes_at + 3h` regardless of whether a CPI month ends on `2027-01-31` (market closes before release) while NISR publishes around `2027-02-10`, or whether BNR MPC announces mid-day.
- **No Period/Bucket Batch Builder or Duplicate Guard**: Creating Kalshi-style mutually exclusive CPI bands or hike/hold/cut CBR sets requires repetitive clicks or manual observation seeding, with zero check against duplicate `(series_code, period, comparison, threshold_value)`.

### C. Control Centre Market Builder (`frontend/src/control/components/MarketSupplyViews.tsx`)
- `CreateMarketView` (`/control/markets/new`) handles only a **single raw binary market**, with flat inputs (`title_en/rw/fr`, `rules_en/rw/fr`, timestamps, 3 policy strings).
- Weak event linking: `<select>` only lists raw `events` groups (doesn't surface sports fixtures or let you create a parent Event + multiple child outcomes in one coherent flow).
- Zero category-specific workflows (Sports fixture vs Weather station/variable/window vs CPI/FX/CBR period & publication dates).
- Right sidebar only shows a 5-item boolean checklist (`Draft readiness`)—**no Live Public Preview** rendering the actual public `MarketCard` or outcome layout before saving a draft or opening.
- Weak client/server validation on incomplete contracts, invalid open/close/publication ordering, or missing official resolution source.

---

## 7. Kalshi Comparison Summary (Target Bar)

From inspection of `https://kalshi.com/` and reference captures (`image_1`, `image_2`, `image_5`):
- **One Event = One Card** on discovery surfaces: e.g. *El Gaish vs Ceramica* shows competition/time header, 3 clean outcome rows (`El Gaish 18%`, `Ceramica Cleopatra 26%`, `Tie 57%`) with hairline probability progress bars, multiplier (`1.70x`), and one-click action pills (`18%` / `No`).
- **Event Detail Page** unifies:
  - Event header (icon/badge, title, live score/venue/countdown, volume).
  - Single-axis **multi-line probability chart** (`LIVE / 1D / 1W / 1M / ALL`) with color-coded series labels.
  - **Outcome Ladder** (multiple markets inside the event with Yes/No buy buttons + optional secondary contract groups).
  - **Market Rules** with outcome selector dropdown (`Tie ⌄`) switching rules dynamically per outcome contract.
  - **Timeline & Payout** visual 3-step stepper (`Market open` → `Market closes` → `Projected payout`) showing clear UTC/local times & rules.
  - Sticky right **Order Ticket / Combo Slip** that switches seamlessly when clicking any outcome row.
  - Clean `People are also trading` & `Social / Activity` tabs backed by real data.

---

## 8. Baseline Verification Snapshot & Immediate Fix Targets

- **Frontend (`npm test`)**: 115 pass, 0 fail (1,564 assertions across 25 test files).
- **Backend (`.venv/bin/pytest -q`)**: 213 pass, 1 skip, 1 fail (`tests/test_integrations.py::test_lifespan_scheduler_polls_live_every_20_seconds` — `fixture_game["market_status"] == None`, caused by SportScore `scheduled-full` loop omitting `ensure_game_market_draft` in `play` mode).
- **Priority Resolution Order** (detailed in Documents `02`–`06`):
  1. Unify `Event -> Market -> Outcome/Contract` data model (Migration 27 + PG parity + backfill).
  2. Overhaul Public Marketplace grouping, `MarketCard`, `MarketDetailView`, Sports hubs, and category views to Kalshi quality using eSokoko branding.
  3. Build flexible Weather (`open_meteo.py`) & Economic (`nisr_cpi`, `bnr_fx`, `bnr_cbr`) scheduling & batch creation APIs.
  4. Replace `CreateMarketView` with unified multi-entry **Market Builder** + **Live Public Preview**.

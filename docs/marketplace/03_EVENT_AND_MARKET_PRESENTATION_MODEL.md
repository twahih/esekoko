# 03 — Canonical Event, Market & Outcome Presentation Model

## 1. Core Domain Ontology (Non-Destructive Relational Model)

Every tradable contract in eSokoko must conform unambiguously to a three-tier hierarchy:

1. **Event (`events` + optional linked `games` row)**:
   - Represents a single real-world occurrence, sporting fixture, weather measurement window, or economic release (`event_kind`: `'fixture' | 'group' | 'indicator'`).
   - Examples:
     - *RPL Fixture*: `Al Hilal SC vs AMAGAJU FC` (`event_kind='fixture'`, `external_ref='rpl:388'`, `starts_at=1798635600`).
     - *NBA Game*: `Houston Rockets vs Oklahoma City Thunder` (`event_kind='fixture'`, `external_ref='sportscore:houston-...'`).
     - *Weather Event*: `Kigali Total Rainfall — Jan 2027` (`event_kind='indicator'`, `source_key='open_meteo'`).
     - *Economic Event*: `Rwanda Urban CPI YoY — Jan 2027` (`event_kind='indicator'`, `source_key='nisr_cpi'`).
   - An Event is **not directly tradable**; it is the grouping, discovery, and chart container.

2. **Market (`markets` row)**:
   - Represents one specific, settleable binary (`YES` / `NO`) proposition linked to its parent `events.id` via `markets.event_id` (required for grouped/fixture markets; optional `NULL` only for truly standalone one-off binary questions).
   - Holds full orderbook liquidity, matching engine state, positions, escrow, determinations, disputes, and settlement accounting (`market_id` primary key).
   - Examples under one Event:
     - RPL 3-Way Match → 3 `markets` rows (`outcome_key`: `'home'`, `'draw'`, `'away'`).
     - NBA Match → 1 Moneyline market (`outcome_key='moneyline'`) plus optional future Spread / Total markets (`contract_type='spread' | 'total'`) all sharing the same parent `event_id` and `game_id`.
     - Weather Rainfall Event → N threshold/range `markets` rows (`short_label_en`: `'19+ mm'`, `'24+ mm'`, `'29+ mm'`).

3. **Outcome / Contract Link (`market_links` + `markets` outcome metadata)**:
   - Captures structured semantics connecting a `market_id` to either a `game` (`entity_type='game'`, `entity_id=games.id`, `outcome`) or an indicator series (`entity_type='observation'`, `series_code`, `comparison`, `threshold_value`, `upper_threshold_value`, `period`, `release_type`).

---

## 2. Database Schema Extensions (Migration v27 + PostgreSQL Parity)

Added safely via **Migration 27** in `app/migrations.py` and mirrored identically in `app/pg.py`:

### `events` Table Additions
- `event_kind TEXT NOT NULL DEFAULT 'group'` (`'fixture' | 'group' | 'indicator'`)
- `external_ref TEXT` (indexed `ix_events_external_ref`, stores canonical deduplicated key like `'game:42'`, `'weather:RWA.WEATHER.KIGALI.RAIN.MM:2027-01'`, `'econ:RWA.CPI.URBAN.YOY:2027-01'`)
- `starts_at REAL` (kickoff or window start timestamp)
- `metadata_json TEXT NOT NULL DEFAULT '{}'` (station coords, variable, unit, reporting period, expected publication, competition, league, teams)

### `markets` Table Additions
- `outcome_key TEXT` (`'home' | 'draw' | 'away' | 'moneyline' | 'threshold' | 'bucket' | 'custom'`)
- `short_label_en TEXT`, `short_label_rw TEXT`, `short_label_fr TEXT` (canonical UI outcome row labels rendered on Event Cards & multi-line legends, eliminating fragile frontend title regexes!)
- `metadata_json TEXT NOT NULL DEFAULT '{}'` (structured schedule/forecast provenance, comparison bounds, period details)

### `market_links` Table Additions
- `upper_threshold_value REAL` (supports closed numeric range buckets like `22.1% – 23.5%` cleanly alongside `threshold_value`)

### Idempotent Migration Backfill (`v27`)
Executed automatically inside migration `27` (preserving every existing market, order, fill, and position):
1. For every `games` row that has linked markets (`markets.game_id` or `market_links entity_type='game'`) whose `markets.event_id IS NULL`:
   - Find or insert a canonical parent `events` row with `external_ref = 'game:' || game.id`, `event_kind = 'fixture'`, `category = 'Sports'`, `title = home || ' vs ' || away`, `starts_at = ...`, `source_key = game.source_key`, `mutually_exclusive = 1`.
   - Set `markets.event_id = event.id` and `markets.game_id = game.id` on all linked markets.
2. Backfill `outcome_key` and localized `short_label_en/rw/fr`:
   - `home` → `{home_team_name}` / `draw` → `'Draw'` (`'Kunganya'` / `'Match nul'`) / `away` → `{away_team_name}` / `moneyline` → `{home_team_name}`.
   - Linked observation threshold/bucket markets → derive `short_label_*` directly from `comparison`, `threshold_value`, `upper_threshold_value`, and series unit (`mm`, `°C`, `%`, `RWF`), rather than hardcoding 3 legacy Dec 2026 titles.

---

## 3. API Contract Extensions (`app/main.py` & `app/control_centre.py`)

### Enriched `market_view()` (`GET /api/markets`, `GET /api/markets/{id}`)
Expose structured presentation fields natively on every market payload (both SQLite & PG paths):
- `event_id` (always populated for grouped & fixture markets)
- `game_id`, `contract_type`, `outcome_key`
- `short_label`, `short_label_en`, `short_label_rw`, `short_label_fr`
- `series_code`, `comparison`, `threshold_value`, `upper_threshold_value`, `unit`, `period`, `release_type`
- `expected_publication_at`, `metadata` (parsed dict from `metadata_json`)
- Parent `event_summary` optional/cached linkable fields (`event_title`, `event_kind`, `starts_at`).

### Unified Event Endpoints
- `GET /api/events`: Returns all `events` having at least 1 public/active market (plus `event_kind`, `starts_at`, `source_key`, `metadata`, ordered `market_ids` sorted deterministically: `home → draw → away` for 3-way, ascending thresholds for buckets/thresholds).
- `GET /api/events/{event_id}`: Returns canonical event object, linked fixture snapshot (live scores, clock, matchweek, teams if `fixture`), and full `markets[]` list with probabilities and metadata for instant Event Detail page hydration.

---

## 4. Deterministic Frontend Grouping & Adapter Rules

1. **`frontend/src/api/backendAdapter.ts`**:
   - Prefer backend-supplied `short_label_{en,rw,fr}` directly when present.
   - Retain structured fallback derivation from `(comparison, thresholdValue, upperThresholdValue, unit, outcomeKey, gameInfo)` — removing hardcoded Dec 2026 regex dependency.
2. **`frontend/src/utils/eventGrouping.ts`** (single source of truth):
   ```ts
   export interface DisplayEventGroup {
     key: string;                 // `event:${eventId}` | `game:${gameId}` | `single:${marketId}`
     kind: 'event_multi' | 'fixture_3way' | 'fixture_binary' | 'single';
     event?: MarketEvent;
     primaryMarket: Market;
     markets: Market[];           // sorted deterministically
   }
   ```
   - Group key resolution: `m.eventId ? 'event:' + m.eventId : m.gameId ? 'game:' + m.gameId : 'single:' + m.id`.
   - When `markets.length === 1` and `!m.gameId` and `!event?.mutuallyExclusive`: renders clean binary single card.
   - When `markets.length >= 2` OR `m.gameId` is present with fixture context: renders unified **Event Card** (1 card per fixture or indicator event) across **every** marketplace view:
     - `All / Trending` carousel, ranked movers, and grid
     - `Category Explorer` (Sports, Economy, Weather & farming, Finance, Companies, Tech & business)
     - `Search` results & `Watchlist`
     - `Sports Hub` sidebar counts (`events/fixtures count`, not raw outcome leg count).
3. **Rescheduling & Duplicate Prevention**:
   - Updating a game's `start_time` updates both `games.start_time`, `events.starts_at`, and closes/resyncs linked `markets` via existing `sync_game_market_copy()` / `upsert_rpl_fixtures()` — preserving the same single `event_id`.
   - Both `ensure_game_market_draft()` (SportScore play-mode sync) and `_create_markets_for_fixture()` call a shared helper `ensure_fixture_event(con, game_id)` before inserting any market row so race conditions or duplicate creation paths can never create orphan `event_id = NULL` fixture markets.

# 04 — Implementation and Migration Report

## Summary of Changes

### 1. Database Schema & Migration (`app/migrations.py`, `app/pg.py`)
Added non-destructive migration **`26` (`event-catalogue-and-templates`)**, mirrored in `app/pg.py`:
- Added `source_key TEXT` column to `games` and `events` (backfilled `sportscore` for NBA and `rpl_official` for `rpl:*` football rows).
- Created `market_templates` table storing reusable market templates (`nba_moneyline_2way`, `football_3way_90m`, `cpi_threshold_binary`, `cpi_bucket_group`, `fx_threshold_binary`, `manual_binary`).
- Deduped any legacy duplicate `(sport, league, provider_ref)` rows before adding partial unique index `ix_games_unique_provider_ref` so first-leg and return fixtures remain distinct and repeat imports are idempotent.
- Added indexes `ix_games_source_key` and `ix_events_source_key`.
- **Untouched:** `ledger`, `orders`, `positions`, `trades`, `determinations`, `disputes`, matching engine (`app/engine.py`), and settlement logic.

### 2. Strict Demo vs. Backend Separation (`app/config.py`, `app/main.py`)
- Added `seed_demo: int = _env("ISOKO_SEED_DEMO", 0)` in `app/config.py`.
- Updated `create_app()` in `app/main.py` so `seed.markets(s.db_path)` only runs when `ISOKO_SEED_DEMO=1` is explicitly set.
- Clean SQLite and PostgreSQL backends now both start genuinely empty without silently injecting synthetic markets, events, or observations.
- Existing `app/demo.py` and frontend mock mode remain unchanged.

### 3. Unified Source Execution & RPL Fixture Persistence (`app/sources/templates.py`, `app/sources/runner.py`, `app/sources/rpl_official.py`, `app/main.py`)
- Created `app/sources/templates.py` holding canonical `DEFAULT_MARKET_TEMPLATES`, `ensure_default_templates(con)`, and honest `SOURCE_CAPABILITIES` metadata (`get_source_capability()`).
- Added `ensure_data_source_row()` and `record_operator_sync_run()` in `app/sources/runner.py` (fixed a package-shadowing import bug where `from . import registry` imported the function instead of the module — replaced with `from .registry import REGISTRY`).
- Wired `record_operator_sync_run()` into all 7 operator source endpoints (`nisr_cpi`, `rpl`, `bnr_fx`, `bnr_cbr`, `open_meteo`, `rse`, `worldbank`) for **both** success and error outcomes so `sync_runs` now holds unified history for scheduled and operator imports.
- Added `upsert_rpl_fixtures()` in `app/sources/rpl_official.py` and called it inside `run_rpl_official()` when `target="fixtures"` and `not dry_run`. Every parsed fixture is persisted into `games` keyed by stable `rpl:{external_id}`, keeping first-leg and return matches distinct and syncing rescheduled kickoffs onto linked markets.
- Enriched `GET /api/admin/automation-gates` with `mode` and an honest `stages[]` table distinguishing active scheduled syncs, legacy NBA `play`-mode auto-draft/publish, unimplemented auto-propose workers (`manual_only`), and mandatory two-admin settlement.

### 4. New Unified Control Centre APIs (`app/control_centre.py`)
All legacy routes remain intact. Added:
- `GET /api/admin/v2/sources/overview` — single unified view of registered sources, capabilities, health, latest `sync_runs`, imported counts, linked market counts, and confirmation gates.
- `GET /api/admin/v2/market-templates` — reusable market templates catalog.
- `GET /api/admin/v2/events` — unified Event Catalogue combining `games` (fixtures) and `events` (groups) with filters (`q`, `kind`, `category`, `competition`, `source_key`, `status`).
- `POST /api/admin/v2/events/{kind}/{entity_id}/create-markets` — explicit, idempotent **draft** market creation from a fixture using a chosen template (never auto-publishes).
- Enriched `GET /api/admin/v2/observations` with `rule_match_status`, `rule_match_reason`, and `matched_market_ids[]`.

### 5. Control Centre UI Consolidation (`frontend/src/control/`)
- Created `frontend/src/control/components/UnifiedSourcesView.tsx` — unified source catalogue table + selected source detail panel with capability matrix, contextual Run/Import form (no broken `Sync` button returning `409`), recent `sync_runs` history, and direct links to Event Catalogue / Imported data / Evidence archive.
- Created `frontend/src/control/components/UnifiedEventsView.tsx` — unified Event Catalogue (`All`/`Fixture`/`Group` + competition/category/status filters, visible `rpl:{id}` and matchweek identifiers, explicit **Create draft market(s)** preview modal) and **Market Templates** catalogue.
- Updated `frontend/src/control/routes.ts`:
  - `Markets` tabs: `All markets`, `Events`, `Create market`, `Templates`.
  - `Data Sources` tabs: `Sources`, `Imported data`, `Evidence archive`, `Automation`, `Connectors`.
  - Legacy deep links (`/control/markets/nba`, `/control/markets/rpl`, `/control/sources/nisr-cpi`, `/control/sources/rwanda`) continue working and open the matching unified view pre-filtered.
- Updated `frontend/src/control/components/SourcesWorkspace.tsx`:
  - Replaced ambiguous `Promote` with **`Propose resolution`**.
  - Added **`Rule match`** column showing why each reading is matched, non-numeric/summary count, period mismatch, or unlinked.
  - Disabled `Propose resolution` unless `rule_match_status === 'matched'`; RPL fixture summary rows offer a direct **`Open Events`** button.
  - Added honest **Pipeline automation stages (actual behavior)** table to `Automation`.
  - Clearly labeled `Connectors` as operational integrations (payments, SMS, identity, generic HTTP webhooks).
- Updated `frontend/src/control/components/MarketsWorkspace.tsx` and `frontend/src/control/controlApi.ts`.

## Upgrade / Migration Notes
- Existing SQLite databases upgrade automatically to migration `26` on next `db.init()` startup.
- To opt into seeded demo markets on a fresh SQLite DB, start with `ISOKO_SEED_DEMO=1` or run `python -m app.demo seed --db <path>`.
- PostgreSQL deployments mirror migration `26` in `app/pg.py`.

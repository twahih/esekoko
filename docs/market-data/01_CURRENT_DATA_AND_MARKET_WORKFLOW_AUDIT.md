# 01 — Current Data and Market Workflow Audit

## Purpose
This audit documents how eSokoko currently ingests external data, stores observations and events, links records to markets, manages automation, and exposes operations in the Control Centre. Every finding is grounded directly in the current codebase (file paths, endpoints, and database tables).

---

## 1. Executive Summary of Conceptual Problems

Operators currently face **11 overlapping concepts** across two fragmented Control Centre workspaces (`Data Sources` and `Markets`) without one coherent pipeline:

| Term in UI | Actual Code / Table | Real Responsibility Today | Core Problem |
| :--- | :--- | :--- | :--- |
| **Source Registry** | `app/sources/registry.py`, table `data_sources` | Holds 11 source definitions (`dummy`, `sportscore`, `nisr_cpi`, `rpl_official`, `api_football`, `bnr_fx`, `bnr_cbr`, `open_meteo`, `rse`, `rdb`, `worldbank`). | Clicking `Sync` only works for `dummy` & `sportscore`; all other sources return HTTP `409` (or `501` for `rdb`/`api_football`). |
| **NISR CPI Operator** | `POST /api/admin/sources/nisr_cpi/run`, `app/sources/nisr_cpi.py` | Manual/upload/remote fetch of NISR Urban CPI YoY/MoM, cross-checking HTML vs PDF. | Isolated in its own tab, bypasses `sync_runs`, and mixes ingest with resolution proposals (`auto_propose`). |
| **Rwanda Supply** | `POST /api/admin/sources/{rpl\|bnr_fx\|bnr_cbr\|open_meteo\|rse\|worldbank}/run` | Manual/upload/remote operator runners for 6 Rwanda sources. | Separate tab from Source Registry and NISR Operator; does not write to `sync_runs`. |
| **Connectors** | `app/connectors.py`, tables `connectors`, `connector_runs`, `connector_proposals` | Second, parallel registry (7 keys: `generic_http_json`, payment rails, SMS rails, `identity_manual`). | Shares the `Data Sources` workspace and uses a second `Promote to determination` flow (`POST /api/admin/connectors/proposals/{id}/promote`). |
| **Sync Runs** | Tables `sync_jobs`, `sync_runs` | Tracks scheduled/triggered polls for `dummy` and `sportscore` only. | Operator runs (`nisr_cpi`, `rpl_official`, `bnr_fx`, `bnr_cbr`, `open_meteo`, `rse`, `worldbank`) **never** record rows in `sync_runs`. |
| **Observations** | Table `observations`, unique index `(source, series_code, period, release_type)` | Immutable `first_published` readings (+ `revised` vintages) used for **resolution checks**. | Displays a `Promote` button on *every* row — even summary fixture counts (`RWA.SPORTS.RPL.FIXTURES = "24"`) or mismatched forecast periods (`open_meteo`). |
| **Evidence Archive** | Table `raw_payloads` | Stores raw HTML/PDF/JSON bodies with SHA-256 checksums and optional disk artifacts. | Solid foundation, but buried as a separate peer tab rather than linked directly from each source run and observation. |
| **Automation Gates** | Table `source_automation_gates`, `GET /api/admin/automation-gates` | Tracks `auto_propose_enabled`, `manual_confirmations_count`, `required_confirmations`, `always_manual`, `consecutive_errors`. | **Misleading:** no background worker executes auto-proposals for Rwanda sources. Flipping `auto_propose_enabled` does not enable automated ingestion or settlement. Meanwhile, NBA auto-drafts/auto-publishes regardless of this table. |
| **Event Groups** | Table `events`, `POST /api/admin/events` | Grouping container (`mutually_exclusive` 0/1) for multi-outcome markets (e.g., CPI buckets). | Separate from `games` (sports fixtures) and scheduled macro releases. |
| **NBA Schedule** | `games` (`sport='basketball'`), `GET /api/admin/nba/markets`, `sync_nba_games` | Automatically creates draft markets via `ensure_game_market_draft()` and auto-publishes with a market maker in `play` mode (`auto_publish_nba_market()`). | Runs silently on every worker tick and even during `GET /api/admin/nba/markets`. Hard-coded top-level tab under `Markets`. |
| **RPL Matchday** | `games` (`sport='football'`), `GET /api/rpl/matches`, `POST /api/admin/sources/rpl/run` | Displays seeded football matches (`rpl:442`, `rpl:443`) and provides a manual HTML runner. | `run_rpl_official()` **never inserts newly parsed fixtures into `games`**. It only updates kickoff times on already-existing `games` rows. Hard-coded top-level tab under `Markets`. |

---

## 2. Database Schema Reality

Primary tables involved in data-to-market operations (`app/db.py`, `app/migrations.py` up to v25, `app/pg.py`):

- **`data_sources`**: Configured source instances (`source_key`, `name`, `enabled`, `config_encrypted`, `health`, `last_success`, `last_error`, `requests_used_today`, `request_limit`).
- **`sync_jobs` / `sync_runs`**: Scheduler queue and run history (only populated by `dummy` and `sportscore`).
- **`raw_payloads`**: SHA-256 archived responses (`run_id` nullable — operator runs pass `None`).
- **`observations`**: Versioned readings (`series_code`, `period`, `value`, `unit`, `source`, `release_type`, `raw_payload_id`, `source_url`, `retrieved_at`). Unique index on `(source, series_code, period, release_type)`.
- **`source_automation_gates`**: Per-source gate flags and manual confirmation counters (`source_key` PK).
- **`teams` / `games` / `standings` / `external_ids`**: Sports entities. Note: `games` currently has **no** `UNIQUE(sport, league, provider_ref)` index in SQLite migrations or `app/pg.py`.
- **`events`**: Market grouping container (`category`, `title`, trilingual fields, `mutually_exclusive`).
- **`markets`**: Tradable binary contracts (`event_id`, `game_id`, `category`, `title`, `rules`, `source`, `status`, `open_at`, `closes_at`, `expected_publication_at`, `latest_determination_at`, `contract_type`, `line`, `real_money_eligible`).
- **`market_links`**: Connects a market either to a sports fixture (`entity_type='game'`, `entity_id=games.id`, `outcome`) OR to an observation rule (`series_code`, `period`, `comparison`, `threshold_value`, `upper_threshold_value`, `unit`, `release_type`).
- **`determinations` / `disputes`**: Two-admin resolution proposals and dispute records.
- **`connectors` / `connector_runs` / `connector_proposals`**: Legacy/parallel integration subsystem.

---

## 3. Unconditional Backend Seeding (Mock vs Backend Blur)

In `app/main.py` lines 550–552:
```python
db.init_for_settings(s)
if s.db_backend == "sqlite":
    seed.markets(s.db_path)
```
`create_app()` **unconditionally** seeds SQLite databases on startup with:
- 12 `LAUNCH` markets (7 open, 5 draft)
- 3 `CPI_BUCKETS` under 1 `events` row
- 2 `RPL_MATCHDAY_EVENTS` (`rpl:442`, `rpl:443`) with 3 open markets each (6 markets)
- 20 canonical RPL teams + `external_ids`
- 7 `LAUNCH_OBSERVATION_LINKS` (`market_links`)
- 8 `source_automation_gates` rows (all `auto_propose_enabled=0`)

PostgreSQL startups skip `seed.markets()`, creating inconsistent behavior between SQLite and PostgreSQL. Demo/sample data should never appear silently in a clean backend database unless explicitly requested via an opt-in seed flag or `app/demo.py`.

---

## 4. Direct Answers to Key Diagnostic Questions

### 4.1 Why does `Registry & runs` fail with "not implemented" or `409`?
`POST /api/admin/data-sources/{source_id}/sync` (`app/main.py:3332`) only executes adapters with a live/scheduled `sync()` implementation (`dummy` and `sportscore`). Operator-run sources (`nisr_cpi`, `rpl_official`, `bnr_fx`, `bnr_cbr`, `open_meteo`, `rse`, `worldbank`) explicitly raise errors pointing to their separate operator endpoints (`/api/admin/sources/.../run`), returning HTTP `409`. `rdb` and `api_football` return `501`.

### 4.2 Why does "Promote" fail on RPL fixtures and Open-Meteo readings?
`POST /api/admin/observations/{obs_id}/promote` (`app/main.py:4506`) **does NOT create an event or market**. It calls `crosscheck.evaluate_observation_market(con, body.market_id, obs)` (`app/sources/crosscheck.py:104-139`), which requires:
1. An **already-existing closed market** with a `market_links` row matching `series_code`, `period`, `release_type='first_published'`, `comparison`, and `threshold_value`.
2. A **numeric reading** whose rule evaluation yields `'yes'` or `'no'`.
3. It then inserts a **determination (settlement) proposal** into `determinations`.

Specific failure causes:
- **RPL (`rpl_official`)**: `run_rpl_official()` (`app/sources/rpl_official.py:657`) writes only a single count observation (`series_code='RWA.SPORTS.RPL.FIXTURES'`, `value=str(parsed["count"])`, `unit='count'`). No market is linked to a fixture-count series, and **parsed fixture rows are never inserted into `games`**. Clicking `Promote` therefore cannot create markets or resolve matches.
- **Open-Meteo (`open_meteo`)**: Stores `period = YYYY-MM-DD..YYYY-MM-DD` (7-day forecast), which does not match the seeded link period (`2027-MAM`).

### 4.3 How are RPL first-leg vs. return fixtures identified?
In `app/sources/rpl_official.py`, each parsed fixture computes:
- `external_id = str(modal_data.get("id") or f"rpl-{poster_mw}-{home_canon}-{away_canon}")`
- `provider_ref = f"rpl:{external_id}"`

On `rwandapremierleague.rw`, first-leg and return fixtures between the same two clubs have **distinct match IDs and matchweeks**. Therefore `provider_ref = f"rpl:{external_id}"` uniquely separates first-leg and return fixtures — **as long as** parsed rows are actually upserted into `games` and a `UNIQUE` index prevents duplicate rows for the same `(sport, league, provider_ref)`.

Previously, two parser bugs also caused duplicate or corrupted fixtures: duplicate `openModal(...)` attributes in a single HTML row, and `15:00` kickoff times being misread as `15-0` final scores. Both were fixed in `app/sources/rpl_official.py` and covered by unit tests in `tests/test_rpl_sources.py`.

### 4.4 How does NBA differ from RPL and macro sources?
- `sync_nba_games(con)` (`app/main.py:1197`) runs on every worker tick.
- `GET /api/admin/nba/markets` (`app/main.py:5935`) has write side effects: it loops over every NBA `games` row and calls `ensure_game_market_draft()` + `close_or_pause_game_market()`.
- In `play` mode, `auto_publish_nba_market()` (`app/main.py:1073`) silently attaches a market maker and sets `status='open'` **without admin confirmation** and **without checking `source_automation_gates`**.

### 4.5 What happens in `SourcesWorkspace.tsx` and `MarketsWorkspace.tsx`?
- `frontend/src/control/routes.ts` exposes:
  - `Markets` tabs: `All markets`, `Create market`, `Event groups`, `NBA schedule`, `RPL matchday`.
  - `Data Sources` tabs: `Registry & runs`, `NISR CPI operator`, `Rwanda supply`, `Observations`, `Evidence archive`, `Automation gates`, `Connectors`.
- `SourcesWorkspace.tsx:1683` renders a `Promote` button on every observation row without checking whether a market rule link exists, matches period/series, or is even numeric.
- `MarketSupplyViews.tsx` hard-codes separate `NbaMarketsView` and `RplSupplyView` screens instead of one data-driven Event Catalogue and reusable Market Templates.

---

## 5. Summary of Root Causes to Fix
1. **Conflation of two workflows under "Promote"**: creating markets from imported events vs. proposing settlement from a numeric observation.
2. **Missing RPL fixture persistence**: `rpl_official` parses fixtures and archives HTML but never upserts them into `games`.
3. **Ununified run history**: operator runs never record rows in `sync_runs`.
4. **Hard-coded per-league UI tabs**: `NBA schedule` and `RPL matchday` do not scale to additional leagues, weather stations, or macro releases.
5. **Misleading automation toggles**: `source_automation_gates` does not drive automated proposal jobs, while NBA auto-draft/auto-publish bypasses gates entirely.
6. **Silent startup seeding**: SQLite unconditionally runs `seed.markets()` inside `create_app()`.

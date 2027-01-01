# 02 — Proposed Data-to-Market Operating Architecture

## 1. Canonical Operating Model

Every tradable market in eSokoko follows **one explicit, auditable pipeline** regardless of category (Sports, Economy, Finance, Weather, Companies):

```text
[1. Data Source]
  (Configured provider + schedule/manual mode + health + capabilities)
       │
       ▼  Fetch / Upload / Scheduled Poll  (recorded in `sync_runs` + `raw_payloads`)
[2. Imported Data]
  ├── Structured Events / Fixtures  ──► `games` (sports fixtures) & `events` (multi-outcome groups)
  └── Numeric Readings / Vintages   ──► `observations` (immutable `first_published`, `revised` alerts)
       │                                      │
       ▼  Explicit Admin Action               ▼  Rule Match Evaluation (only when matched!)
[3. Market Templates]                   [Resolution Proposal]
  (Draft creation only — NEVER silent    (`POST /api/admin/observations/{id}/promote`
   auto-publish on new events)            creates a two-admin determination proposal)
       │
       ▼
[4. Markets Workspace]
  (`draft` -> `scheduled` -> `open` -> `paused` -> `closed` -> `determined` -> `settled`/`voided`)
```

---

## 2. Strict Separation of Concepts

### 2.1 Data Sources vs. Connectors
- **Data Sources** (`data_sources` + `app/sources/registry.py`): Official external market-data feeds (SportScore, RPL Official, NISR CPI, BNR FX, BNR CBR, Open-Meteo, RSE, RDB, World Bank, API-Football, Dummy).
- **Connectors** (`connectors` table): Non-market operational integrations (payments, SMS, identity verification, generic HTTP webhooks). They remain isolated in the `Connectors` sub-tab so operators never confuse a payment rail with a market data feed.

### 2.2 Unified Execution & Run History (`sync_runs`)
Every source run — whether triggered by the background scheduler (`sportscore`, `dummy`) OR by an operator (`nisr_cpi`, `rpl_official`, `bnr_fx`, `bnr_cbr`, `open_meteo`, `rse`, `worldbank`) — records a row in `sync_runs` (auto-creating the corresponding `data_sources` row if needed when executed from an operator runner).

Each source exposes **honest capability metadata** in `GET /api/admin/v2/sources/overview`:
- `ingestion_mode`: `'scheduled'` | `'operator_manual'` | `'manual_only'` | `'feature_flagged'`
- `supports_scheduled_sync`: boolean
- `supports_manual_run`: boolean
- `supports_auto_draft`: boolean
- `supports_auto_publish`: boolean
- `supports_auto_propose`: boolean
- `supports_auto_settle`: boolean (always `false` — settlement requires two-admin approval + dispute window)
- `runner_endpoint`: exact endpoint used by the Control Centre (or `null` when unavailable)

### 2.3 Event Catalogue (Unifying Fixtures & Multi-Outcome Groups)
`GET /api/admin/v2/events` presents a single, filterable catalogue combining:
1. **`event_kind = "fixture"`** (from `games`): NBA, Rwanda Premier League, and any future sports league.
   - Stable external identity: `provider_ref` (`rpl:{external_id}` for RPL, SportScore slug/id for NBA).
   - Migration `26` adds a unique index `ix_games_unique_provider_ref` on `(sport, league, provider_ref) WHERE provider_ref IS NOT NULL` (both SQLite & PostgreSQL), guaranteeing first-leg and return fixtures remain distinct and repeat imports are idempotent.
   - `rpl_official.run_rpl_official()` now **upserts every parsed fixture into `games`** with canonical home/away teams, matchweek, season, kickoff timestamp, status, scores, and `postponed_from` (`rescheduled_from`).
2. **`event_kind = "group"`** (from `events`): Multi-outcome buckets (e.g., CPI buckets, RPL season champion).

Each Event Catalogue row includes:
- `event_kind`, `entity_id`, `external_id`, `source_key`
- `category`, `competition`, `season`, `matchweek`
- `title`, `home_team`, `away_team`, `home_score`, `away_score`, `start_time`, `status`
- `linked_markets[]` (with `id`, `title`, `status`, `outcome_key`)
- `template_key` (recommended market template, e.g. `football_3way_90m` or `nba_moneyline_2way`)
- `eligibility_status` (`ready` | `has_markets` | `missing_schedule` | `finished` | `cancelled`)

### 2.4 Reusable Market Templates (Replacing Hard-Coded League Logic)
Instead of hard-coding separate creation paths for NBA, RPL, and macro markets, migration `26` introduces a lightweight `market_templates` table (seeded idempotently with canonical definitions; safe on both SQLite and PostgreSQL):

| Template Key | Category | Outcomes | Resolution Source | Default Eligibility |
| :--- | :--- | :--- | :--- | :--- |
| `nba_moneyline_2way` | Sports | 1 binary YES/NO (`away` vs `home` incl. OT) | NBA.com / SportScore final score | Play-only until licensed |
| `football_3way_90m` | Sports | 3 binary markets (`home`, `draw`, `away` in 90m+stoppage) | Official RPL match report | Play-only until licensed |
| `cpi_threshold_binary` | Economy | 1 binary YES/NO (`>=`, `>`, `<=`, `<` threshold) | NISR Urban CPI YoY | Eligible after review |
| `cpi_bucket_group` | Economy | Mutually exclusive group container | NISR Urban CPI YoY | Eligible after review |
| `fx_threshold_binary` | Finance | 1 binary YES/NO (`USD/RWF` average) | BNR Official FX | Eligible after review |
| `manual_binary` | Custom | 1 binary YES/NO | Operator-specified source | Play-only until reviewed |

`POST /api/admin/v2/events/{kind}/{entity_id}/create-markets`:
- Always creates **draft** markets (`status='draft'`). **Never** silently publishes.
- Idempotently skips any `outcome_key` already linked in `market_links` for that fixture/event.
- Populates trilingual (`en`, `rw`, `fr`) titles, rules, policies, `market_links`, `market_audit`, and `admin_audit`.
- Works identically for RPL 3-way, NBA 2-way, and future football leagues.

### 2.5 Replacing Ambiguous "Promote"
The single overloaded **"Promote"** action is split into two unmistakable workflows:
1. **Events → Markets**: **`Create draft market(s)`** (`POST /api/admin/v2/events/{kind}/{entity_id}/create-markets`). Turns an imported fixture or group into draft tradable market(s) using a selected template.
2. **Imported Data (Observations) → Resolutions**: **`Propose resolution`** (`POST /api/admin/observations/{obs_id}/promote` kept for API backwards compatibility).
   - `GET /api/admin/v2/observations` now computes exact match metadata per observation:
     - `rule_match_status`: `'matched'` | `'non_numeric'` | `'no_rule_link'` | `'period_mismatch'` | `'market_not_closed'` | `'already_proposed'`
     - `rule_match_reason`: clear plain-English explanation (e.g., *"Summary fixture count — open Events to create match markets"* or *"Observation period 2026-12-29..2027-01-04 does not match linked market period 2027-MAM"*).
     - `matched_market_ids[]`: only markets that can legitimately accept a resolution proposal from this reading.
   - The UI **disables** `Propose resolution` whenever `rule_match_status !== 'matched'` and displays the exact reason inline.

---

## 3. Honest, Granular Automation Model

Each stage of the pipeline is explicitly separated in `GET /api/admin/automation-gates`:

| Stage | Current Implementation Status | Controls |
| :--- | :--- | :--- |
| **Scheduled Sync** | Active **only** for `sportscore` & `dummy` | Controlled by `data_sources.enabled` |
| **Event Import** | Active for `sportscore` (automatic) & `rpl_official` (operator run) | Automatic upsert into `games` with stable `provider_ref` |
| **Draft Market Creation** | Manual via template endpoint **except** legacy NBA `play`-mode worker (`ensure_game_market_draft`) | Disclosed explicitly in UI |
| **Publication** | Manual approval **except** legacy NBA `ISOKO_MODE=play` (`auto_publish_nba_market`) | Disclosed explicitly in UI |
| **Resolution Proposal** | Manual (`Propose resolution` when rule-matched). `auto_propose_enabled` flag is **not** executed by a background job for Rwanda sources | Marked `manual_only: true` / `implemented: false` in stage breakdown |
| **Final Settlement** | Two-admin approval + dispute window | Always manual (`always_manual: true`) |

This eliminates misleading toggles that imply full automation where none exists.

---

## 4. Strict Backend vs. Mock/Demo Separation

- In `app/main.py` `create_app()`: `seed.markets(s.db_path)` is now gated behind **`ISOKO_SEED_DEMO=1`** (default `0` in `app/config.py`).
- A clean backend database (SQLite or PostgreSQL) starts **genuinely empty** unless an operator explicitly runs:
  - `ISOKO_SEED_DEMO=1` on startup, OR
  - `python -m app.demo seed --db <path>`, OR
  - `app.seed.markets(<path>)` in tests/fixtures.
- Existing demo/mock mode behavior (`frontend` mock adapter and `app/demo.py`) remains completely intact.
- Control Centre views show honest empty states (with a direct action to add a source or run an import) instead of silent synthetic fallback data.

---

## 5. Compatibility & Safety Guarantees
- **Zero changes** to `engine.py` matching, `ledger` double-entry accounting, `positions`, `trades`, settlement math, dispute windows, auth/TOTP/CSRF, or public NBA unification.
- **Additive migration `26`** (`event-catalogue-and-templates`): safe on SQLite & PostgreSQL (`app/pg.py` updated in lockstep).
- **All legacy API endpoints** remain intact and functional so existing scripts and clients never break.

# Part 1 — Codebase & Operations Audit

**Audit Date:** 28 December 2026 (`2026-12-28T21:05Z` / `23:05 CAT`)  
**Scope:** End-to-end market lifecycle, external data-source & connector subsystems, NBA/SportScore coupling, admin/operator tooling, scheduling/secrets/monitoring, PostgreSQL parity, and launch-catalog alignment.

---

## 1. End-to-End Market Lifecycle Audit

Esekoko's core binary exchange engine (`app/engine.py`) and state machine (`app/lifecycle.py`, `app/main.py`) implement a complete collateralized binary order book (`YES` / `NO` contracts in integer RWF paying `100 RWF` to the winner or `50 RWF` each on `VOID`) with append-only ledger triggers (`app/db.py`, `app/migrations.py` migration 10).

### 1.1 Implemented Lifecycle States & Transitions

| State | Entry Points | Allowed Transitions | Enforcement & Audit |
|---|---|---|---|
| `draft` | `POST /api/admin/markets`, `clone`, `import`, `ensure_game_market_draft()` | `scheduled` (`schedule_market`), `open` (`auto_publish_nba_market`, `publish_nba_markets`), `closed` (`close_market` / `_close`) | Editable (`edit_market`) only while zero trades exist; `market_audit` logs `created` / `nba-game-market-drafted`. |
| `scheduled` | `POST /api/admin/markets/{id}/schedule` | `open` (`open_market` or `lifecycle.process_due` when `open_at <= now`), `closed` (if `closes_at <= now`) | Requires all 3 locale titles and rules (`rw`, `en`, `fr`) plus `expected_publication_at >= closes_at`. |
| `open` | `open_market`, `lifecycle.process_due`, NBA publish | `paused` (`pause_market`, `close_or_pause_game_market`), `closed` (`close_market`, `lifecycle.process_due`) | Orders match via `engine.place_order()`; `engine.nba_game_quote_allowed()` adds live NBA staleness/Q4-clock gates. |
| `paused` | `pause_market`, `close_or_pause_game_market` | `open` (`resume_market`, `close_or_pause_game_market`), `closed` (`close_market`, `lifecycle.process_due`) | Cancels resting `open` orders on NBA pause (`main.py:928`); manual `pause_market` (`main.py:3868`) does **not** cancel open orders. |
| `closed` | `close_market`, `lifecycle.process_due`, `propose_determination` (auto-closes mutually exclusive siblings) | `determined` (`approve_determination`, `approve_determinations_bulk`), `closed` (on rejected determination or upheld dispute) | Open resting orders cancelled on close (`lifecycle._close`). `void_due=1` flagged automatically once `latest_determination_at <= now`. |
| `determined` | `approve_determination` (second independent resolver admin) | `disputed` (`POST /api/markets/{id}/disputes`), `settled` / `voided` (`lifecycle.process_due` once `dispute_until <= now`) | Two-admin separation enforced (`proposer_id != approver_id`), conflict-of-interest check forbids any admin who traded or holds a position in the market/event (`has_position` / `has_traded`). |
| `disputed` | `file_dispute` (by any trader who traded the market/event within `dispute_until`) | `closed` (`decide_dispute` `uphold`), `determined` (`decide_dispute` `dismiss` when 0 open disputes remain), `settled`/`voided` (if `dispute_until` expires via `lifecycle.process_due`) | **Gap:** When `dispute_until <= now` while `market_status == 'disputed'`, `lifecycle.process_due` (`lifecycle.py:115-126`) marks open disputes `'expired'` and automatically settles the market anyway rather than blocking auto-settlement until an admin resolves open disputes. |
| `settled` / `voided` | `lifecycle.settle` -> `engine._settle_market` | Terminal (post-settlement financial corrections go through two-admin `settlement_adjustments`) | Pays `100 RWF` per winning contract (or `50 RWF` on `void`); settles mutually exclusive `closed` siblings to `no` when one sibling settles `yes`. |

### 1.2 Notable Lifecycle Findings

1. **Dispute Expiry Auto-Settles Open Disputes:** `lifecycle.process_due` (`app/lifecycle.py:115-131`) expires unresolved user disputes when `dispute_until` passes and executes settlement. For slow-moving publication disputes (e.g., contested NISR index or RPL disciplinary ruling), an open dispute should **freeze** settlement until resolved by an admin rather than auto-expiring after 24 hours.
2. **Manual Pause Does Not Cancel Resting Orders:** `close_or_pause_game_market` cancels open orders when pausing NBA games (`app/main.py:928-930`), whereas `POST /api/admin/markets/{id}/pause` (`app/main.py:3868-3879`) leaves resting orders open while trading is paused. For BNR MPC pre-announcement halts, stale resting quotes must be cancelled or prevented from filling unexpectedly on resume.
3. **Mutually Exclusive Event Race Edge:** Sibling markets close when one sibling is proposed (`propose_determination`), and `settle()` settles `closed` siblings as `no` (`app/lifecycle.py:52-64`). If a sibling is still `paused` when another sibling resolves, `propose_determination` closes it, cancelling open orders.
4. **Seed Catalog Drift (`app/seed.py`):**
   - Seed launch markets include `Will BNR raise its policy rate at its first 2027 decision?` closing `2027-02-10`, whereas BNR's official 2027 calendar schedules the first MPC meeting on **23 February 2027** (a 13-day premature market close).
   - Seed launch markets quote November 2026 Urban CPI (`21.5%`) and `above 9.5%` CBR (consistent with Nov 2026's `9.50%` hike), but `LAUNCH` sets `expected_publication_at = None` and leaves `VOID` at a flat `+60 days`.

---

## 2. External Data-Source & Connector Architecture Audit

The codebase currently has **two parallel, partially overlapping external-data subsystems**:

### 2.1 Subsystem A: `app/connectors.py` (Oracle & Payment/SMS Connectors)

- **Tables:** `connectors`, `connector_runs`, `connector_proposals` (`app/db.py:154-168`).
- **Registry (`connectors.REGISTRY`):** `generic_http_json` (`verified`), `payment_fake` (`verified`), `payment_momo` (`unverified`), `payment_airtel` (`planned`), `sms_fake` (`verified`), `sms_real` (`unverified`), `identity_manual` (`verified`).
- **Reusable Strengths:**
  - Fernet symmetric encryption (`encrypt_config` / `decrypt_config`) keyed off `CONNECTOR_SECRET_KEY` with secret redaction (`redact_config`).
  - SSRF-hardened outbound HTTP (`safe_url` / `fetch_safe`), resolving DNS to block loopback/private/link-local/reserved IPs, limiting redirects to 5 hops, and stripping `Authorization` headers across hosts.
- **Architectural & Operational Gaps:**
  - `generic_http_json` only compares a single scalar numeric JSON path (`>`, `>=`, `<`, `<=`, `==`) against a fixed `threshold` for a single `market_id`. It cannot parse HTML tables, PDFs, SDMX dimensions, multi-outcome sports matches, or cross-check two sources.
  - `connector_proposals` records (`app/connectors.py:315-321`) are displayed read-only in `AdminOpsView.tsx` (`line 3090`), **but there is no backend endpoint or UI workflow to promote a `connector_proposal` into `determinations`**, nor does it store a `raw_payloads` foreign key or SHA-256 hash.
  - `connectors.process_due` runs via `lifecycle_worker` -> `asyncio.to_thread(process_connectors_and_webhooks, s.db_path)` every 1 second; any slow HTTP call blocks that thread for up to 15s and skips `raw_payloads` archival.

### 2.2 Subsystem B: `app/sources/` + `data_sources` Framework

- **Code:** `app/sources/__init__.py`, `app/sources/registry.py`, `app/sources/sportscore.py`, `app/evidence.py`, `app/main.py:1017-1348` and `2826-3160`.
- **Tables (Migration 2, 4, 6, 7, 8, 14):** `data_sources`, `sync_jobs`, `sync_runs`, `raw_payloads`, `teams`, `games`, `standings`, `external_ids`, `observations`, `market_links`.

#### What Is Reusable vs NBA-Specific

| Component | Reusable for Phase 3? | NBA / SportScore Specific Today? | Notes from Code Inspection |
|---|---|---|---|
| `data_sources`, `sync_jobs`, `sync_runs` tables | **Yes (Core)** | Hardcoded dispatch in `main.py` | `process_data_source_jobs_with_connection()` has `if source["source_key"] != "sportscore": continue` (`main.py:1028`). `sync_data_source()` & `test_data_source()` return `501` for anything other than `sportscore` or `dummy`. |
| Daily API request quota (`requests_used_today`, `request_day`, `request_limit`) | **Yes (Core)** | Budget thresholds (`1` live / `10` full) hardcoded for SportScore | Tracks UTC day quota and pauses source (`health='paused'`, HTTP `429` log in `sync_runs`). |
| `app/evidence.py` (`store_raw_payload`, `verify_payload_hash`) & `raw_payloads` | **Yes (Core — Unused)** | Not wired anywhere in `main.py` or `connectors.py` | Defined cleanly and unit-tested (`tests/test_round3_stdlib.py`), **but never called by SportScore sync, `generic_http_json`, or `propose_determination`**. |
| `observations` & `external_ids` tables | **Yes (Core — Unused)** | Zero callers in `app/` | Schema already exists in Migration 2 (`series_code`, `period`, `value`, `unit`, `published`, `source`; `external_ids(source, entity_type, provider_id, entity_id)`), ready for NISR/BNR/RPL series and team/league IDs. |
| `market_links` table | **Yes (Needs small extension)** | Used only for `entity_type='game'` | Columns `(market_id, entity_type, entity_id, outcome, comparison, series_code)` already anticipate `observation` linking (`series_code`, `comparison`), though `outcome` has no threshold value column. |
| `app/sources/sportscore.py` | **Partially reusable (Football + HTTP retry helper)** | Hardcodes `sport=basketball` in `fixtures()`, `live()`, `detail()`, `standings()` | SportScore `/api/v1` actually supports `sport=football` and `rwandan-national-league` (verified live in Part 2), so generalizing `sport` parameter makes `sportscore.py` reusable for Rwanda Premier League cross-checking. Note: `sportscore._get()` does **not** use `connectors.fetch_safe()` and stores retries in module-global `LAST_REQUEST_ATTEMPTS` (not concurrency-safe across workers). |
| `games` & `standings` tables | **Partially reusable** | NBA-focused columns (`live_minute`, `periods_json`, `box_score_json`) | Uses generic `sport` & `league` columns (`'basketball'`, `'national-basketball-association'`), so football matches (`'football'`, `'rwandan-national-league'`) fit cleanly with minor additions (e.g., `season`, `matchweek`, `home_penalties`, `away_penalties`, `postponed_from`). |
| `ensure_game_market_draft`, `auto_publish_nba_market`, `close_or_pause_game_market`, `engine.nba_game_quote_allowed`, `propose_determination` NBA checks | **No (NBA-specific)** | Hardcoded `"national-basketball-association"`, Q4 `2:00` clock rule, `nba.com` HTTPS check, `'Home: <score>; Away: <score>'` parser, play-only auto-publish (`fair_price=50`) | Football (RPL) requires 90m+stoppage rules, 3-way (`Home`/`Draw`/`Away`) or explicit Draw=NO logic, and `rwandapremierleague.rw` / FERWAFA evidence rather than `nba.com`. |

---

## 3. Data-Model Gaps: Publication-Based vs Event/Match-Based Markets

1. **No First-Class Publication / Series Contract Binding:** `markets` stores free-text `source`, `rules`, `expected_publication_at`, `latest_determination_at`, `delay_policy`, `revision_policy`, and `cancellation_policy`, while `market_links` is unused outside NBA games. There is no enforced link binding an Economy/BNR market to `(series_code, reference_period, threshold, comparison, unit, index_basis, publication_cadence)`.
2. **Evidence Integrity Not Enforced at Resolution:** `determinations` stores plain-text `source_url` and `evidence_copy` (`>= 10 chars`), with no foreign key to `raw_payloads.id`, no SHA-256 checksum, no binary artifact reference (e.g., archived NISR PDF or RPL PDF/HTML snapshot), and no `retrieved_at` timestamp distinct from `proposed_at`.
3. **No Revision / Release-Vintage Tracking on `observations`:** `observations` lacks `release_type` (`first_published` vs `revised`), `raw_payload_id`, `source_url`, `retrieved_at`, and unique constraint on `(source, series_code, period, release_type)` to enforce idempotency.
4. **Cross-Source Comparison Is Hardcoded to NBA:** `determinations.provider_mismatch` is computed only when `game` exists in `market_links`, comparing resolver input to `games.home_score`/`away_score`. There is no generic primary-vs-secondary cross-check state (`cross_check_status`, `secondary_source`, `secondary_value`, `mismatch_reason`) before approval.
5. **PostgreSQL Schema Parity Gap (`app/pg.py`):** While `app/pg.py` includes `raw_payloads` (`lines 157-160`), `POSTGRES_SCHEMA` **omits** `data_sources`, `sync_jobs`, `sync_runs`, `teams`, `games`, `standings`, `external_ids`, `observations`, `market_links`, `connectors`, `connector_runs`, `connector_proposals`, `determinations`, `disputes`, `settlement_adjustments`, `market_audit`, `admin_audit`, and `translation_reviews`! Any production Postgres rollout would fail unless `pg.py` is brought into full parity with SQLite + migrations 1–18.

---

## 4. Admin & Operator Tooling Gaps

Inspecting `frontend/src/components/AdminOpsView.tsx` and `/api/admin/*` reveals:

1. **Manual Evidence Friction & Link-Rot Risk:** Resolvers paste a URL and type >=10 chars of free text (`AdminOpsView.tsx:1432-1455`). Admins cannot fetch/snapshot a URL from the UI, upload an official PDF bulletin (or view SHA-256 digests), or preview linked `raw_payloads`.
2. **Orphaned Connector Proposals:** `AdminOpsView.tsx:3090-3100` renders `connector_proposals`, but resolvers cannot inspect the underlying raw payload or promote a proposal into `determinations`.
3. **Generic vs Source-Specific Source UI:** "Add data source" (`AdminOpsView.tsx:2904-2982`) hardcodes UI field logic to `sportscore` vs `dummy` instead of dynamically rendering fields from `sources.REGISTRY[key].schema`.
4. **No Publication-Calendar Dashboard:** There is no view showing upcoming `expected_publication_at` releases (NISR 10th of month, BNR MPC dates, RPL matchweek fixtures), overdue publications (`now > expected_publication_at` with no observation), or markets approaching `latest_determination_at`.
5. **No Two-Person Checklist Enforcement for Non-NBA:** Non-NBA determinations only enforce `proposer_id != approver_id` and non-trader conflict checks; there is no structured checklist confirming unit/geography (`Urban` vs `Rural` vs `Overall`), period, first-release vs revised, or attached raw artifact before approval.

---

## 5. Configuration, Scheduling, Monitoring & Test Gaps

1. **Unused Config Keys in `app/config.py`:** `Settings.readiness()` (`app/config.py:126-133`) checks `SPORTSCORE_API_KEY`, `API_SPORTS_KEY`, `BALLDONTLIE_API_KEY`, `OPEN_METEO_API_KEY`, `ALPHAVANTAGE_API_KEY`, `FINNHUB_API_KEY`, none of which are wired into `sources/` or `connectors.py` (`sportscore.py` is keyless).
2. **Single-Process Lifecycle Loop Coupling (`app/main.py:978-1003`):** `lifecycle_worker()` runs every 1s inside FastAPI's ASGI lifespan, mixing state transitions, connector HTTP polling, SportScore HTTP polling, push outbox dispatch, and SQLite backups in one sequential loop. Multi-worker deployments (`uvicorn --workers N`) would run N competing loops (partially mitigated for SportScore by `sync_jobs.lease_owner`, **not** mitigated for `connectors.process_due` or `lifecycle.process_due`).
3. **HTTP Timeout & Concurrency Risks:** `sportscore._get()` sleeps synchronously (`time.sleep`) on `429`/`5xx` inside `process_data_source_jobs`, stalling the worker thread up to minutes; HTTP calls do not enforce `connectors.fetch_safe` host validation; `LAST_REQUEST_ATTEMPTS` is a mutable module global.
4. **Observability & Alerting Gaps:** `/api/health` (`main.py:1594`) reports DB ledger integrity, cache, and SMS capabilities—**not** data-source health, stale publications, or overdue determinations. `/api/admin/metrics` (`main.py:5131`) tracks open disputes and suggestions, not `sync_runs` error rates or source staleness. No admin notification/push fires when a scheduled release (e.g., NISR on the 10th) fails to arrive or when cross-check mismatch occurs.
5. **Test Coverage Gaps:** Existing backend tests (`tests/test_integrations.py`, `tests/test_api.py`, `tests/test_round3_stdlib.py`) monkeypatch `sportscore` functions or test `evidence.store_raw_payload` in isolation. Note also the local test environment lacks `fastapi`/`httpx`/`pytest`/`uvicorn` installed, meaning full-stack API tests require the full venv/CI environment while stdlib tests (`test_round*_stdlib.py`) run everywhere.

---

## 6. Summary of Codebase Readiness for Phase 3

- **Keep untouched:** Core exchange matching, collateral invariant, append-only `ledger` / `market_audit` / `admin_audit`, two-admin `determinations` + `settlement_adjustments`, and tri-lingual `translation_reviews`.
- **Reuse & extend:** `data_sources`, `sync_jobs`, `sync_runs`, `raw_payloads` + `app/evidence.py`, `observations`, `external_ids`, `market_links`, `connectors.fetch_safe` / Fernet secret encryption, and `app/sources/sportscore.py` (generalized to `sport="football"` for RPL cross-checking).
- **Fix before automating any new source:** Wire `evidence.store_raw_payload` into every ingestion/proposal path, decouple worker polling from FastAPI lifespan, add primary-vs-secondary cross-check blocking and operator proposal promotion, fix dispute-window auto-expiry when open disputes exist, and bring `app/pg.py` to schema parity.

## Status after Slice 1 (verified 2026-12-29)

This document is a historical snapshot. The statements above describe the
pre-Slice-1 state and are not rewritten here.

- The PostgreSQL schema-parity gap described in Section 3.5 is superseded:
  current SQLite and PostgreSQL 16 schemas have 61 tables with exact
  column-set parity. PostgreSQL request handling remains unimplemented.
- The lifecycle coupling described in Section 5.2 is superseded by the
  standalone/embedded `app/worker.py` implementation.
- Dispute freeze, pause-order cancellation, evidence SHA-256 verification,
  connector-proposal promotion, and worker once-cycle behavior were verified.
- Redis is not a Slice 1 dependency; app health and the standalone worker
  both passed with Redis unset.
- `DB_BACKEND=postgres` now fails fast with a clear startup error.
- SQLite is the production target for now. PostgreSQL remains schema-parity
  only and is not supported for request serving.

# Part 5 — Minimal Integration Architecture & Verification Plan

This design extends Esekoko's existing `app/sources/` and `data_sources` schema (`audit.md §2.2`) rather than inventing a third ingestion stack, while cleanly separating **Market Data Feeds** (`app/sources/`) from **Payments / SMS / Identity Webhooks** (`app/connectors.py`).

---

## 1. Subsystem Consolidation & `SourceAdapter` Contract

### 1.1 Boundary Between `app/connectors.py` and `app/sources/`
- **Keep in `app/connectors.py`:** Payment (`payment_momo`, `payment_airtel`, `payment_fake`), SMS (`sms_real`, `sms_fake`), identity (`identity_manual`), and reusable security utilities (`encrypt_config`, `decrypt_config`, `redact_config`, `safe_url`, `fetch_safe`).
- **Move/Consolidate Market Oracle Logic into `app/sources/`:** Deprecate configuring new market feeds as standalone `generic_http_json` connectors. If legacy `generic_http_json` remains enabled for simple JSON webhooks, add a bridge helper that writes `raw_payloads` + `observations` and allows promoting `connector_proposals` through the same resolution pipeline.

### 1.2 Common `SourceAdapter` Interface (`app/sources/base.py`)
Every market adapter (`sportscore`, `rpl_official`, `nisr_cpi`, `api_football`, `bnr_fx`, `dummy`) implements one small protocol:

```python
class SourceAdapter(Protocol):
    source_key: str
    config_schema: list[dict]   # drives dynamic UI form in AdminOpsView

    def fetch(self, ctx: FetchContext) -> list[RawFetchResult]: ...
    def parse(self, raw: RawFetchResult) -> list[ParsedRecord]: ...
    def validate(self, records: list[ParsedRecord]) -> list[ValidationIssue]: ...
    def normalize(self, records: list[ParsedRecord], store: EntityStore) -> NormalizedBatch: ...
    def health(self, conn) -> dict: ...
```

- **Unified Evidence Wrapper (`store_raw_evidence`):** Executed centrally by the sync runner (`app/sources/runner.py`), **never left optional per adapter**:
  1. Every outbound HTTP request uses **`connectors.fetch_safe()`** (SSRF IP blocking, TLS verification, redirect limit <=5, no cross-host auth leak, explicit `User-Agent: EsekokoMarkets/1.0 (+contact)`), respecting `robots.txt` rules and per-source rate limits.
  2. Raw response bytes (`HTML`, `JSON`, `PDF`) are immediately saved via **`app/evidence.store_raw_payload()`** (`SHA-256`, `retrieved_at`, `source_url`, `http_meta_json`) and, for large/binary documents (e.g., NISR 1.6 MB PDFs), written to `DATA_DIR/evidence/{source_key}/{YYYY-MM}/{raw_payload_id}.{ext}` so DB rows stay lean while disk artifacts remain checksum-verified.
  3. Module-global mutable retry state (`sportscore.LAST_REQUEST_ATTEMPTS`) is replaced with a per-call `FetchTelemetry` object returned inside `RawFetchResult`.

### 1.3 Generalizing `app/sources/sportscore.py`
- Parameterize `sport` (`"basketball"` or `"football"`) and `league_slug` (`"national-basketball-association"` or `"rwandan-national-league"`) inside `SportScoreConfig` / `sync_jobs`.
- **Keep NBA trading logic isolated:** `auto_publish_nba_market`, Q4 `2:00` quote gating (`engine.nba_game_quote_allowed`), and `nba.com` evidence rules stay scoped strictly to `league == "national-basketball-association"`. RPL matches get their own pre-match ruleset (`90m + stoppage`, pre-kickoff close, `rwandapremierleague.rw` primary).

---

## 2. Scheduling, Worker Decoupling, Quotas & Idempotency

### 2.1 Decoupling Polling from FastAPI's 1-Second Loop
Currently `lifecycle_worker()` (`app/main.py:978`) polls `connectors`, `data_sources`, state ticks, push outbox, and SQLite backups sequentially every `1s`.
- **Target Topology:**
  - **FastAPI Process (`app/main.py`):** Serves HTTP API + optional lightweight state ticks (`lifecycle.process_due`, gated by DB lease) — **no blocking external HTTP requests** inside the 1s tick loop.
  - **Background Sync Worker (`app/worker.py`):** Dedicated async/threaded loop (or runnable as `python -m app.worker` in multi-worker deployments; optional single-process background task in single-container dev). Uses existing `sync_jobs.lease_owner` + `lease_expires_at` (`120s` lease) and extends lease protection to `connectors` and `lifecycle.process_due`.
- **Retries, Backoff & Quotas:**
  - Use non-blocking exponential backoff (`5s, 15s, 45s`, honoring `Retry-After` headers) stored in `sync_jobs.backoff_until` rather than sleeping inside the worker loop (`time.sleep` removed from `sportscore._get()`).
  - Track `requests_used_today` / `request_day` (UTC) / `request_limit` per `data_sources` row (critical for API-Football 100/day free tier and SportScore IP budget). Never retry HTTP `403` (Cloudflare WAF on `bnr.rw` or invalid key) — mark `health='blocked'` and alert operators immediately.

### 2.2 Calendar-Driven Polling Cadence

| Source | Baseline Cadence | Active / Burst Window (`CAT`) | Stale / Overdue Alert Trigger |
|---|---|---|---|
| **NISR CPI (`statistics.gov.rw`)** | Manual capture (Slices 2–5); or 1x/day check for Advance Release Calendar links once gated. | **10th of month `08:30–18:00 CAT`** (every 30 min max, 1 request/poll). | `now > expected_publication_at + 4h` with no `observations` row for target `YYYY-MM`. |
| **RPL Official (`rwandapremierleague.rw`)** | **1x/day at `09:00 CAT`** fixture-drift scan (`/info/fixtures` + `/stats-table.php`). | **Matchday kickoff `+90m` to `+180m CAT`** (every 15 min until `finished`). | Rescheduled kickoff differs from `games.scheduled_at` / `markets.closes_at`, OR match stays non-final `> 3h` post-kickoff. |
| **SportScore / API-Football (RPL Cross-Check)** | Daily standings/fixtures sync (`<= 5 req/day`). | Matchday full-time window (`+105m` to `+180m`, max 1 req/15m per active match). | Daily quota `>= 80%` OR disagreement with `rwandapremierleague.rw` OR `count: 0` on a date where primary has fixtures. |
| **BNR FX (`fxrates.bnr.rw`, Slice 4)** | Once per Kigali business day after official fixing window (API key required). | Configured daily API window (1 request + 1 retry). | Missing fixing by `18:00 CAT` on a Kigali business day. |
| **BNR MPC / CBR (Slice 5)** | **Manual only** around scheduled quarterly MPC dates (`2027-02-23`, `2027-05-25`). | **Pre-MPC halt `08:00 CAT` on MPC day** via `pause_market` (after Slice 1 order-cancel fix). | Market still `open` after `08:00 CAT` on MPC meeting day (`critical` alert). |

### 2.3 Idempotency & Revision Tracking
- **Observations:** Upsert keyed on `(source, series_code, period, release_type)`.
  - First retrieval of `2026-12` `RWA.CPI.URBAN.YOY` inserts `release_type = 'first_published'`.
  - If a subsequent poll sees a changed numeric value for an already-stored `(source, series_code, period, 'first_published')`, it **never overwrites `first_published`**; instead it logs a `revised` observation row (`release_type = 'revised'`) and emits an `observation_revised` admin alert.
- **Fixtures & Games:** Upsert via `external_ids(source, entity_type, provider_id, entity_id)` so SportScore (`"Bugesera"`) and RPL Official (`"BUGESERA FC"`) map deterministically to the same canonical `teams.id` and `games.id`. Never create duplicate teams or markets when aliases differ.

---

## 3. Proposal Promotion & Cross-Check Mismatch Blocking

```
Primary Source ─┐
                ├─▶ normalize & store_raw_evidence() ─▶ observations / games
Secondary/Check ┘                 │
                                  ▼
                     Cross-Check Evaluator
                     ├── mismatch / missing primary / sanity fail ─▶ cross_check_status='mismatch'
                     │                                                (BLOCK auto-proposal + alert)
                     └── primary OK + secondary agrees ──────────▶ draft/proposed determination
                                                                    (awaits 2nd Admin Approve + 24h Dispute)
```

1. **Cross-Check Evaluator (`app/sources/crosscheck.py`):**
   - For **RPL matches**, compares `rwandapremierleague.rw` (`home_score`, `away_score`, `status`) against `SportScore` (and `API-Football` if configured). Disagreement sets `cross_check_status = 'mismatch'` and `provider_mismatch = 1`.
   - For **NISR CPI**, compares HTML summary table `Urban YoY %` against English PDF extracted headline (when PDF text extraction is active) and verifies `index_this_month / index_12m_ago - 1` matches published `YoY %` within `±0.15 pp` rounding tolerance.
   - For **all adapters**, runs sanity bounds checks (e.g., CPI `-20% .. +100%`, FX single-day delta `<= 10%`, football score `0..25`, `period` matches market target period).
2. **Human Promotion Endpoint (`POST /api/admin/observations/{id}/propose-determination`):**
   - Pre-fills `propose_determination` with `raw_payload_id`, `evidence_sha256`, `source_url`, `retrieved_at`, `cross_check_status`, and computed `yes`/`no` from `market_links(threshold_value, comparison)`—still requiring an independent second admin to approve.

---

## 4. Proposed Database Schema & PostgreSQL Parity Plan

> **Planning Only:** No migrations are executed in this phase. All changes below are drafted for Slice 1–3 review and must be added identically to `app/migrations.py` (SQLite) and `app/pg.py` (`POSTGRES_SCHEMA`).

### 4.1 Proposed Additive SQLite Migrations (Migrations 19–21)

```sql
-- Migration 19: Evidence linkage & cross-check tracking on determinations & observations
ALTER TABLE determinations ADD COLUMN raw_payload_id INTEGER;
ALTER TABLE determinations ADD COLUMN evidence_sha256 TEXT;
ALTER TABLE determinations ADD COLUMN evidence_artifact_path TEXT;
ALTER TABLE determinations ADD COLUMN retrieved_at TEXT;
ALTER TABLE determinations ADD COLUMN cross_check_status TEXT DEFAULT 'unverified';
ALTER TABLE determinations ADD COLUMN secondary_source TEXT;
ALTER TABLE determinations ADD COLUMN secondary_value TEXT;
ALTER TABLE determinations ADD COLUMN checklist_json TEXT;

ALTER TABLE observations ADD COLUMN release_type TEXT DEFAULT 'first_published';
ALTER TABLE observations ADD COLUMN raw_payload_id INTEGER;
ALTER TABLE observations ADD COLUMN source_url TEXT;
ALTER TABLE observations ADD COLUMN retrieved_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_observations_unique_vintage
    ON observations(source, series_code, period, release_type);

-- Migration 20: Contract binding & football fixture fields
ALTER TABLE market_links ADD COLUMN threshold_value REAL;
ALTER TABLE market_links ADD COLUMN unit TEXT;
ALTER TABLE market_links ADD COLUMN period TEXT;
ALTER TABLE market_links ADD COLUMN release_type TEXT DEFAULT 'first_published';

ALTER TABLE games ADD COLUMN season TEXT;
ALTER TABLE games ADD COLUMN matchweek INTEGER;
ALTER TABLE games ADD COLUMN postponed_from TEXT;
ALTER TABLE games ADD COLUMN regulation_only INTEGER DEFAULT 1;

ALTER TABLE raw_payloads ADD COLUMN artifact_path TEXT;
ALTER TABLE raw_payloads ADD COLUMN http_status INTEGER;
ALTER TABLE raw_payloads ADD COLUMN content_type TEXT;

-- Migration 21: Real-money category gate & market pause order policy
ALTER TABLE markets ADD COLUMN real_money_eligible INTEGER DEFAULT 0;
ALTER TABLE connector_proposals ADD COLUMN raw_payload_id INTEGER;
ALTER TABLE connector_proposals ADD COLUMN promoted_determination_id INTEGER;
```

### 4.2 PostgreSQL Schema Parity (`app/pg.py`)
`app/pg.py` (`POSTGRES_SCHEMA`) must be updated in Slice 1 to add PostgreSQL equivalents (`SERIAL`/`BIGINT`, `DOUBLE PRECISION`, `TEXT`, `TIMESTAMPTZ` or ISO `TEXT`) for every missing operational table (`data_sources`, `sync_jobs`, `sync_runs`, `teams`, `games`, `standings`, `external_ids`, `observations`, `market_links`, `connectors`, `connector_runs`, `connector_proposals`, `determinations`, `disputes`, `settlement_adjustments`, `market_audit`, `admin_audit`, `translation_reviews`), plus a schema-parity CI test verifying `sqlite_master` table/column sets match `pg.py` `POSTGRES_SCHEMA`.

---

## 5. Testing, Dry-Run CLI & Observability Plan

### 5.1 Deterministic Fixture & Edge-Case Test Suite (`tests/test_sources_*.py`)
Capture sanitized real responses observed on `2026-12-28` under `tests/fixtures/sources/` and test **offline** without network calls:
- **NISR CPI Fixtures (`statistics.gov.rw`):**
  1. Valid November 2026 HTML table + PDF header (`Urban 21.5%`, `Rural 38.7%`, `Overall 31.7%` -> selects `21.5%` ONLY).
  2. Boundary threshold equality (`21.5% > 21.5%` -> **`NO`**; `21.6% > 21.5%` -> **`YES`**).
  3. Revised value arrives on subsequent poll -> keeps `'first_published'` immutable and creates `'revised'` alert row.
  4. Missing/404 future month page & malformed HTML missing Urban row -> validation failure, zero observation written.
- **RPL Fixtures (`rwandapremierleague.rw` + `SportScore`):**
  1. Normal completed match (`Musanze FC 1-1 Bugesera FC`) -> canonical team alias match via `external_ids`, `Draw` resolves `YES` in 3-way event (`NO` in 2-way `Draw = NO`).
  2. Rescheduled MW10/MW2 match present in `rwandapremierleague.rw/info/fixtures` and absent (`count: 0`) in SportScore -> triggers `fixture_drift` alert and updates `scheduled_at` / `closes_at`.
  3. Primary vs secondary score disagreement (`2-1` vs `1-1`) -> sets `cross_check_status = 'mismatch'`, `provider_mismatch = 1`, blocks auto-proposal.
  4. Postponement `> 72h` / `> 7d` -> flags market void-eligible.
  5. `23:55 CAT` (`21:55 UTC`) vs `00:05 CAT` (`22:05 UTC`) kickoff/cutoff boundary -> deterministic `CAT` (`UTC+2`) date assignment.
- **Lifecycle & Worker Regression Tests:**
  1. Open user `disputes` block `lifecycle.process_due` from auto-settling after `dispute_until` elapses.
  2. `pause_market` cancels open resting orders (unless explicitly opted out) — tested on BNR pre-MPC halt.
  3. Duplicate `sync_jobs` worker lease acquisition fails cleanly when lease is unexpired.

### 5.2 CLI Dry-Run & Verification Mode
Add `python -m app.sources.cli --source <key> --dry-run [--fixture <path>]` so engineers and operators can run `fetch -> parse -> validate -> normalize -> cross-check` against live URLs or saved fixtures, printing structured diffs and SHA-256 checksums **without mutating `markets`, `observations`, or `determinations`**.

### 5.3 Observability & Dependency Policy
- **Health & Metrics Extensions:**
  - Extend `/api/health` (summary status) and `/api/admin/metrics` with `sources[]`: `last_success_at`, `consecutive_failures`, `requests_used_today / request_limit`, `overdue_publications_count`, `open_mismatch_count`, and `frozen_disputes_count`.
  - Dispatch admin alerts (`push` / email / Admin Ops banner) on: `(a)` publication overdue `>4h`, `(b)` primary/secondary `mismatch`, `(c)` `fixture_drift` on open RPL market, `(d)` daily API quota `>= 80%`, `(e)` open market past `closes_at` or pre-MPC `08:00 CAT` halt time.
- **Minimal Dependency Policy:**
  - **Slices 1–5:** **Zero new Python runtime dependencies.** Standard library (`urllib` via `fetch_safe`, `html.parser`, `hashlib`, `json`, `zoneinfo`, `datetime`) + existing `httpx` / `cryptography` (`Fernet`) cover NISR HTML parsing, RPL HTML parsing, SportScore/API-Football JSON, BNR FX JSON/XML, and evidence hashing.
  - **Slice 6 (Optional):** Add lightweight pure-Python `pypdf` (~300 KB, MIT/BSD, zero C extensions) **only** if NISR CPI passes its 6-month manual Automation Gate and automated PDF text extraction is approved to cross-check the HTML table.

## Status after Slice 1 (verified 2026-12-29)

This document is a historical planning snapshot. Its proposed migrations and
worker topology are not rewritten here.

- Migrations 19–21 are implemented in the current repository, not planning-only
  additions.
- PostgreSQL schema parity was verified against a real PostgreSQL 16 instance:
  61 tables and exact column sets matched SQLite. This verifies the optional
  profile schema, not PostgreSQL request handling.
- `app/worker.py` provides standalone and embedded worker modes; standalone
  `--once` completed with Redis unset.
- Redis is not required by Slice 1; the app falls back to the in-memory cache.
- SQLite is the current request-serving default. PostgreSQL remains an
  optional schema-parity profile until the owner confirms a production database.
- `DB_BACKEND=postgres` now fails fast with a clear startup error.

### Owner database decision (2026-12-29)

SQLite is the production target for now. PostgreSQL is retained only for
schema-parity verification and migration tooling. PostgreSQL request serving
is not supported and `DB_BACKEND=postgres` fails fast with a clear startup
error until request handling is implemented.

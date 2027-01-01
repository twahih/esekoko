# Slice 2 Implementation Plan — NISR CPI Pilot (`CPI-URBAN-YOY`)

**Status:** Draft for Owner Approval (no code changes implemented yet)  
**Mode Guard:** **PLAY-MONEY ONLY (`real_money_eligible = 0`)** until written Rwandan legal sign-off.  
**Licence / Attribution Scope:** CC BY 4.0 UI attribution and automated licence checks are **out of scope for Slice 2** per owner decision (for future reference, `https://statistics.gov.rw/terms-use` and the Oct/Nov 2026 CPI PDFs were directly verified on 28 Dec 2026 to publish under CC BY 4.0 with `"National Institute of Statistics of Rwanda"` attribution).

---

## 1. Market Template (`CPI-URBAN-YOY`)

| Field | Specification |
|---|---|
| **Market Family & Code** | `CPI-URBAN-YOY` (play-money pilot; **Months 1–2 Urban YoY % only** — Rural, Overall, and Urban Food CPI excluded/drafted) |
| **Question Template (EN)** | - **Binary Anchor:** *"Will NISR Urban CPI year-on-year inflation for `[Month YYYY]` exceed `[X.X]%`?"*<br>- **Multi-Bucket Event (recommended extension, see §2):** *"What will NISR Urban CPI year-on-year inflation be for `[Month YYYY]`?"* across exhaustive mutually exclusive brackets |
| **Exact Metric & Geography** | Official **Urban Consumer Price Index (Urban CPI)** annual percentage change (`All items`, `February 2014 = 100` base or active published NISR base). **Strictly refuse** `Rural CPI` (`38.7%` in Nov 2026) and `Rwanda CPI / Overall` (`31.7%` in Nov 2026). |
| **Secondary Cross-Check Metric** | **Urban CPI monthly change (`MoM %`)** (`RWA.CPI.URBAN.MOM`) parsed alongside `YoY %` to sanity-check narrative text, `TABLE 1`, and index ratios. |
| **Resolving Source & Exact Document** | 1. Canonical non-`www` NISR CPI release page: `https://statistics.gov.rw/statistical-publications/price-indices-cpi-ppi/consumer-price-index-cpi-{month}-{year}` (reject `www.statistics.gov.rw`, which fails TLS hostname verification).<br>2. Accompanying official **English CPI PDF** discovered from the release page's PDF links (filenames vary across months, e.g., `NOVEMBER 2026 CPI Report English.pdf`, `CONSUMER PRICE INDEX (CPI) - OCTOBER 2026.pdf`, `CPI Report English_December 2025.pdf`).<br>3. Precedence: **English PDF Section 1.1 / `TABLE 1` (`Urban CPI Annual change`)** prevails if the web summary rounds differently; HTML page and PDF must agree to `0.0 pp` before an operator/parser proposal can proceed without manual mismatch review. |
| **Fallback Sources (Manual)** | 1. NISR official English PDF uploaded directly by operator (covers months where the HTML page has no embedded `<table>`, verified live for `december-2025` through `july-2026`).<br>2. NISR `nso-rwanda.opendataforafrica.org` NSDP e-GDDS page (manual browser capture only).<br>3. BNR MPC / statistical bulletin citing NISR Urban CPI.<br>*(Never use `socioeconomic.statistics.gov.rw/cpi-data`, DevInfo, SDMX, World Bank, or IMF for settlement.)* |
| **Resolution Time & Timezone (`CAT`)** | All cutoffs use **`CAT` (`UTC+2`, `Africa/Kigali`)**. Empirical NISR release verification (all 12 months of 2026 PDF `Last-Modified` headers): NISR published on the **10th of every month** between **`09:36 CAT`** (10 Jul 2026) and **`11:47 CAT`** (10 Mar 2026), **including weekends** (Sat 10 Jan 2026 `10:04 CAT`, Sun 10 May 2026 `10:23 CAT`, Sat 10 Oct 2026 `10:41 CAT`). |
| **Close / Expected Pub / Void Horizon (`Dec 2026 CPI`)** | Because NISR's 2027 Advance Release Calendar is not yet published at a dedicated URL as of 28 Dec 2026 (`/release-calendar` & `/advance-release-calendar` returned `404`), apply the owner's fallback rule (*close at `23:59 CAT` on the last working day before the earliest historical release day*):<br>- Earliest historical release day = **Sunday, 10 Jan 2027** (Jan 9 is Saturday).<br>- **`closes_at`:** **`2027-01-08 23:59:00 CAT`** (`2027-01-08T21:59:00Z`, Friday).<br>- **`expected_publication_at`:** **`2027-01-10 10:00:00 CAT`** (`2027-01-10T08:00:00Z`).<br>- **`latest_determination_at` (+15 days):** **`2027-01-25 23:59:00 CAT`** (`expected_publication_at + 15d`, matching `market-specs.md` §1.1; note `closes_at + 15d` would be `2027-01-23 23:59:00 CAT` — confirm anchor in §6 if needed). |
| **First-Release vs Revision Rule** | **First official published figure counts (`release_type = 'first_published'`).** Later seasonal re-benchmarking or back-revisions write a separate `revised` row in `observations` + `admin_audit` warning and **never** reopen or alter a settled market. |
| **Rounding & Precision** | Use NISR's published **1-decimal percentage** verbatim (e.g., `21.5%`) — **do not** recompute YoY from the 1-decimal index table (`october-2026` live check showed `231.0 / 193.4 - 1 = 19.44%` vs published `19.5%` because NISR computes YoY from unrounded indices). Threshold inequalities use `Decimal` exact comparison (e.g. `21.5% > 21.5%` -> `NO`). |
| **Late-Publication & Void Rules** | If `now > expected_publication_at` and no observation exists, `GET /api/admin/publication-calendar` flags `overdue_publication = true` and the market stays `closed` (never prematurely resolved `NO`). If nothing official is published by `latest_determination_at`, `lifecycle.process_due` sets `void_due = 1` and admins propose/approve **`VOID`** (`50 RWF` per contract). |
| **Dispute Path** | 24-hour user dispute window (`dispute_until`) after 2nd-admin approval (`POST /api/markets/{id}/disputes` requires trader participation + cited NISR evidence). Open disputes freeze auto-settlement (`lifecycle.py:127-141`) until an independent admin dismisses or upholds. |
| **Required Evidence Packet** | `raw_payload_id`, `evidence_sha256`, `evidence_artifact_path` (archived HTML and/or English PDF under `evidence_archive/`), canonical `source_url`, `retrieved_at` (`UTC` + `CAT`), `http_meta_json` (`Last-Modified`, `ETag`, `Content-Type`), `cross_check_status`, `checklist_json`. |

---

## 2. Market Design, Engine Enforcement Analysis & Dec 2026 Calibration

### 2.1 What `app/engine.py`, `app/lifecycle.py` & `app/main.py` Can and Cannot Enforce

| Capability / Constraint | Current Engine Behavior (Verified in Code) | Operational Consequence |
|---|---|---|
| **Order Book & Collateral (`app/engine.py:194-286`)** | Every market runs an independent integer-RWF binary book (`1..99` RWF, `PAYOUT = 100 RWF`). `YES + NO` pairs held by the same user in the *same* market net immediately to `100 RWF` (`_take`, `engine.py:137-161`). | Cross-market holdings (e.g., holding `YES` in all 3 mutually exclusive buckets, or `YES` + `NO` across ladder rungs) **cannot** net collateral against each other. |
| **Event Grouping (`events.mutually_exclusive`)** | Markets can share an `event_id` with `mutually_exclusive IN (0, 1)` (`db.py:25-33`). | Used for `1`-winner events (`mutually_exclusive=1`) or related non-exclusive markets (`mutually_exclusive=0`). |
| **Mutually Exclusive Proposal & Settlement (`main.py:4297-4319, 4449-4454`; `lifecycle.py:55-73`)** | When `mutually_exclusive=1`: (1) proposing a determination closes all open/paused siblings and cancels their resting orders; (2) only one active determination is allowed across the event; (3) settling one sibling `yes` automatically settles all `closed` siblings `no`; (4) conflict-of-interest & dispute standing apply across the whole event (`market_scope`, `main.py:983-986`). | **Gap 1 — No `VOID` propagation:** `lifecycle.settle()` (`lifecycle.py:55`) only cascades when `outcome == "yes"`. If one bucket settles `void`, siblings stay `closed` and must be voided individually.<br>**Gap 2 — No exhaustiveness guard:** Nothing stops all siblings from settling `no` if buckets leave a gap. |
| **Sum-to-100 / Cross-Book Arbitrage (`∑ P(YES_i) = 100`)** | **NOT ENFORCED.** `reserved()`, `place_order()`, `quote_buy()`, and `worst_case_loss()` inspect one `market_id` at a time. | Traders or bots can bid `∑ Bid_YES > 100` or ask `∑ Ask_YES < 100` across a mutually exclusive set without engine rejection. |
| **Nested Monotonicity (`P(>23%) <= P(>21.5%)`)** | **NOT ENFORCED.** | On a threshold ladder (`mutually_exclusive=0`), a higher threshold can trade at a higher price than a lower threshold. |
| **Liquidity Maker Bot (`engine.py:521-568`)** | `refresh_liquidity()` quotes per market around its own static `fair_price`. | Bots on sibling markets have zero cross-market price coordination and can quote `∑ Ask_YES < 100` (guaranteed bot loss) or `∑ Bid_YES > 100`. |
| **Atomic Combos (`engine.place_combo`, `engine.py:288-354`)** | Executes 2–8 distinct-market legs atomically in a SQLite `SAVEPOINT`. | Guarantees all-or-nothing execution across legs, but still locks full independent collateral per leg. |
| **Observation Rule Evaluation (`crosscheck.py:88-115`)** | `evaluate_observation_market()` reads a single `(comparison, threshold_value)` (`>`, `>=`, `<`, `<=`, `==`, `!=`) from `market_links`. | Supports threshold ladders natively; **cannot** evaluate two-sided range buckets (`22.1% <= x <= 23.5%`) without extending `market_links` + `crosscheck.py`. |

### 2.2 Comparison: (a) Threshold Ladder vs (b) Mutually Exclusive Buckets

| Dimension | (a) Threshold Ladder (`mutually_exclusive = 0`) | (b) Mutually Exclusive Buckets (`mutually_exclusive = 1`) |
|---|---|---|
| **Structure Example** | Separate independent binary markets: `> 21.5%`, `> 22.5%`, `> 23.5%` | Exhaustive partition under 1 event: `<= 22.0%`, `22.1% – 23.5%`, `>= 23.6%` |
| **Engine Fit Today** | Works with `crosscheck.evaluate_observation_market()` (`gt`) with **zero schema changes**. | Leverages `mutually_exclusive=1` sibling auto-close & 1-click sibling `no` settlement, **but requires** 2-sided range support in `market_links` + `crosscheck.py`. |
| **Resolution Ops** | Every rung requires its own proposal (though bulk-approvable via `/api/admin/determinations/approve-bulk`). | One `yes` determination settles all sibling buckets `no` automatically (`void` still per-sibling). |
| **Mispricing Risks Across Set** | 1. **Monotonicity inversion:** `P(>23.5%) > P(>21.5%)`.<br>2. **Overpriced synthetic ranges:** Buying a middle band (`>21.5%` YES + `>23.5%` NO) locks double collateral and pays two spreads/fees.<br>3. **Liquidity fragmentation** across N books. | 1. **Sum-to-100 violations:** `∑ Ask_YES < 100` (free riskless payout) or `∑ Bid_YES > 100`.<br>2. **Uncoordinated maker bots** creating cross-bucket Dutch books.<br>3. **Boundary gaps** if intervals are not mathematically exhaustive (`<= a`, `(a, b]`, `> b`). |
| **RPL Home / Draw / Away (Slice 3)** | Not applicable (match outcomes are inherently categorical, not cumulative). | **Mandatory (`mutually_exclusive = 1`):** `[Home] Win`, `Draw`, `[Away] Win`. Carries the exact same **sum-to-100 drift**, **uncoordinated maker-bot**, **un-netted `YES`-basket collateral**, and **non-cascading `VOID`** risks — Slice 3 must disable independent liquidity bots on 3-way events (or build a coordinated 3-way pricer) and add `VOID` cascade or bulk-void helper. |

### 2.3 Recommendation & Calibrated December 2026 CPI Edges

- **Calibration Data (Owner-Verified NISR Urban YoY %, Nov 2025 – Nov 2026):**  
  `7.2` (Nov-25) -> `8.0` (+0.8) -> `8.9` (+0.9) -> `9.2` (+0.3) -> `9.2` (0.0) -> `13.0` (+3.8 Apr jump) -> `12.9` (-0.1) -> `13.6` (+0.7) -> `14.5` (+0.9) -> `15.7` (+1.2) -> `17.2` (+1.5) -> `19.5` (+2.3) -> `21.5` (+2.0 Nov-26).
  - **Base-Effect Math Check:** Dec-25 Urban index was `193.7` (flat `0.0%` MoM from Nov-25's `193.7`). Therefore, if Dec-26 MoM is `+0.0%` (`0` monthly change), Dec-26 YoY stays `21.5%`; `+0.5%` MoM yields `~22.1%` YoY; `+1.5%` MoM yields `~23.4%` YoY; `+2.0%` MoM yields `~24.0%` YoY. Recent annual-rate acceleration has been `+1.5` to `+2.3` pp/month (`19.5% -> 21.5%` in Nov).

- **Recommendation:**
  - **For December 2026 CPI Pilot Launch:** Use **Option (b) Mutually Exclusive 3-Bucket Event (`mutually_exclusive = 1`)** if the small `upper_threshold_value` range extension (§3) is approved, **plus** keep the single binary anchor market (`> 21.5%`) only if needed for existing seed/localization test continuity (or replace/align cleanly — see §6). Why Option (b) wins over a nested ladder for Slice 2:
    1. Users intuitively pick one bracket (`22.0% or below` / `22.1% to 23.5%` / `Above 23.5%`) and `lifecycle.settle` resolves the whole event cleanly in one `yes` approval.
    2. It exercises the exact same `mutually_exclusive = 1` mechanics needed by **RPL Home/Draw/Away in Slice 3** before sports launches.
    3. Limiting the event to **3 buckets** keeps liquidity concentrated instead of fragmenting across 5–6 books, and disabling/restricting uncoordinated per-market liquidity bots prevents Dutch-book arbitrage.
  - **Proposed December 2026 CPI Bucket Edges (Exhaustive Half-Open Definition):**
    - **Bucket 1 (`<= 22.0%`):** *"22.0% or below"* — mathematical rule `x <= 22.0` (`(-inf, 22.0]`). Captures disinflation or a near-flat monthly print (`<= +0.4%` MoM).
    - **Bucket 2 (`22.1% – 23.5%`):** *"Above 22.0% up to 23.5%"* — mathematical rule `22.0 < x <= 23.5` (`(22.0, 23.5]`). Centered on a `+0.5%` to `+1.6%` MoM continuation (`~+0.6` to `+2.0 pp` YoY move).
    - **Bucket 3 (`> 23.5%`):** *"Above 23.5%"* — mathematical rule `x > 23.5` (`(23.5, +inf)`). Captures sustained `+1.7%+` MoM acceleration (`+2.1+ pp` YoY jump, comparable to Oct `+2.3` / Apr `+3.8`).
    - *(Alternative if Option (a) Threshold Ladder is preferred instead: `> 21.5%`, `> 22.5%`, `> 23.5%` with `mutually_exclusive = 0`.)*
  - **Required Safeguards for Multi-Market Sets (CPI Buckets & Slice 3 RPL 3-Way):**
    - Do **not** run independent per-bucket `market_makers` bots in Slice 2 (or add a server validation that warns if bot `fair_price` sums != `100`).
    - Use half-open mathematical intervals (`(-inf, 22.0]`, `(22.0, 23.5]`, `(23.5, +inf)`) so even unexpected 2-decimal precision cannot leave a gap or overlap.
    - Add a helper/check for voiding all open/closed siblings together when an event voids.

---

## 3. Data Model & Schema Changes (Described Only — Not Executed)

Existing Migration 19–21 tables (`raw_payloads`, `observations`, `market_links`, `determinations`, `data_sources`, `sync_jobs`, `sync_runs`) already cover almost all Slice 2 requirements. Only **one minimal additive migration (Migration 22, mirrored in `app/pg.py`)** is proposed:

1. **If Option (b) Mutually Exclusive Range Buckets are approved — `market_links` range bounds (Migration 22):**
   ```sql
   ALTER TABLE market_links ADD COLUMN upper_threshold_value REAL;
   ```
   - Supports `comparison = 'between_oc'` (`threshold_value < x <= upper_threshold_value`) and `'between_cc'` (`threshold_value <= x <= upper_threshold_value`) alongside existing `gt`/`gte`/`lt`/`lte`/`eq`.
   - Mirror `upper_threshold_value DOUBLE PRECISION` in `app/pg.py` (`POSTGRES_SCHEMA` `market_links` table) so the 61-table SQLite/PostgreSQL schema-parity invariant stays 100% green.
2. **No new tables required** for `nisr_cpi`, manual `observations`, or CPI checklist (`determinations.checklist_json` already exists; CPI-specific keys validated at API level in `app/main.py`).
3. **Dependency addition (`requirements.txt`):** Add pure-Python `pypdf` (zero C extensions) so `app/sources/nisr_cpi.py` can extract Section 1.1 and `TABLE 1` from real NISR English PDFs (confirmed FlateDecode-compressed on real Oct & Nov 2026 PDFs). Update `docs/data/architecture.md` §5.3 note accordingly upon approval.

---

## 4. Parser Design (`app/sources/nisr_cpi.py`) & Verification Tests

### 4.1 Execution & Network Rules (Strict Operator-Triggered Only)
- **Trigger Mode:** CLI (`python -m app.sources.cli --source nisr_cpi ...`) and Admin Ops UI / API trigger (`POST /api/admin/sources/nisr_cpi/run`). **Zero scheduled polling** (`sync_jobs` scheduled cadence disabled / `auto_propose_enabled = 0`) and **zero auto-settlement**.
- **URL & Host Hygiene:**
  - Accepts either: (a) a canonical `https://statistics.gov.rw/statistical-publications/price-indices-cpi-ppi/consumer-price-index-cpi-{month}-{year}` URL (or `period = YYYY-MM`), OR (b) uploaded raw HTML and/or English PDF bytes.
  - **Hard-reject** `www.statistics.gov.rw` (bad TLS cert) and any host outside `statistics.gov.rw`.
  - Use `connectors.fetch_safe()` with explicit `User-Agent: EsekokoMarkets/1.0 (+https://esekoko.rw)` and check `https://statistics.gov.rw/robots.txt` rules before fetching.
  - **Fetch at most once per trigger:** At most 1 `GET` for the CPI HTML page and 1 `GET` for the discovered English PDF link (no retry loops or background polling). Store every fetched or uploaded response immediately via `evidence.store_raw_payload(..., save_artifact=True)` (`SHA-256` + `http_meta_json`).

### 4.2 Parsing, Refusal & Cross-Check Rules
1. **HTML Extraction (stdlib `html.parser`):**
   - Extract headline Urban YoY % from `<title>` / narrative text (`"Consumer Price Index (CPI), main gauge of inflation increased/decreased by X.X percent year on year in {Month} {YYYY}"`).
   - Extract English PDF URL dynamically from `<a href="...pdf">` links (filtering for `English` / `CPI Report` and rejecting `Kinyarwanda`/`IGIPIMO` and `French`/`INDICE` PDFs).
   - If an embedded `<table>` exists (Aug–Nov 2026 have 1 table; Dec 2025–Jul 2026 have **0 tables** — handle missing table gracefully when PDF is supplied!), parse `Urban CPI` column (`Row = {YY}-{Mon}` and `{YY-1}-{Mon}`) and explicitly **ignore/refuse** `Rural CPI` and `Rwanda CPI` as resolving figures.
2. **English PDF Extraction (`pypdf`):**
   - Parse Page 4 (`1. Summary` -> `1.1. Urban Index`: `"Urban CPI increased/decreased by X.X percent on annual basis ... and ... monthly basis"`) AND `TABLE 1` (`Urban CPI Annual change` and `Urban CPI Monthly change` rows for target month column).
   - Explicitly **reject** `1.2. Rural Index` and `1.3. Overall Rwanda Index` if matched without `Urban CPI` anchor, and verify publication month/year header matches target `YYYY-MM`.
3. **Cross-Checks & Blocking:**
   - **HTML vs PDF Parity:** If both HTML headline YoY % and PDF Urban YoY % are present, they **must match to `0.0 pp`**. Any discrepancy sets `cross_check_status = 'mismatch'`, `provider_mismatch = 1`, records the mismatch detail, and **blocks automatic/parser proposal** (`HTTP 409` unless an authorized admin submits an explicit manual mismatch override citing the authoritative English PDF).
   - **Index-Level Sanity Check:** When HTML index table is present (`idx_t` and `idx_{t-12}`), verify `(idx_t / idx_{t-12} - 1) * 100` is within **`±0.15 pp`** of published YoY % (calibrated on Oct 2026: `231.0/193.4 - 1 = 19.44%` vs `19.5%`, diff `0.06 pp`), and check `(idx_t / idx_{t-1} - 1) * 100` against Urban MoM % within `±0.15 pp`.
   - **Sanity Bounds:** Refuse non-numeric, `None`, or out-of-range (`< -20.0%` or `> 100.0%`) values.
4. **Observation & Determination Flow:**
   - Write `RWA.CPI.URBAN.YOY` (and `RWA.CPI.URBAN.MOM` as cross-check series) via `runner.record_observation()` (`first_published` immutable; revisions create `revised` + `admin_audit` warning).
   - Evaluate linked open/closed `CPI-URBAN-YOY` markets via `crosscheck.evaluate_observation_market()` and create `proposed` determination(s) linked to the English PDF `raw_payload_id` (falling back to HTML `raw_payload_id` only if PDF unavailable) — **still requiring 2nd independent admin confirmation + 24h dispute window**.

### 4.3 Parser & Failure-Mode Tests (`tests/test_nisr_cpi.py` + `tests/fixtures/sources/`)
- **Real Saved Fixtures (from Oct 2026 & Nov 2026 NISR pages & PDFs, plus Dec 2025 PDF-only fixture):**
  1. `october-2026` HTML + English PDF -> parses `Urban YoY = 19.5%`, `Urban MoM = 3.3%`; index ratio `231.0/193.4 - 1 = 19.44%` passes `±0.15 pp` sanity check without overriding `19.5%`.
  2. `november-2026` HTML + English PDF -> parses `Urban YoY = 21.5%`, `Urban MoM = 1.9%`; refuses `Rural (38.7%)` and `Rwanda Overall (31.7%)`.
  3. `december-2025` HTML (0 tables) + English PDF -> parses `Urban YoY = 8.0%`, `Urban MoM = 0.0%` cleanly without failing on missing HTML table.
- **Failure Modes:**
  4. Layout change / missing `Urban CPI` row or unrecognized PDF section -> raises validation error, writes 0 observations.
  5. HTML vs PDF mismatch (e.g., `21.6%` HTML vs `21.5%` PDF) -> sets `cross_check_status='mismatch'`, blocks proposal.
  6. Wrong host (`www.statistics.gov.rw`) or `robots.txt` disallowed path -> rejected before HTTP call.
  7. Late / `404` publication -> clean non-mutating failure + `overdue_publication` alert on calendar.
  8. Exact boundary equality (`21.5% > 21.5% -> NO`; `22.0%` in `(22.0, 23.5] -> NO`, `22.1% -> YES`).
  9. Second run with altered figure -> preserves `first_published` immutable and logs `revised` observation + `admin_audit`.
  10. Fetch-at-most-once guard & `--dry-run` CLI test.

---

## 5. Operator Workflow & Admin UI / API Changes (Including Manual Gaps)

### 5.1 Two Supported Operator Paths (Parser-Assisted & Pure Manual)
1. **Path A — Operator-Triggered Parser (`nisr_cpi`):**
   - Admin selects target market / period (`2026-12`) in `AdminOpsView.tsx` and either triggers a one-shot fetch of canonical `statistics.gov.rw/...` OR uploads the downloaded HTML/English PDF.
   - Backend stores `raw_payload` (`SHA-256`), parses Urban YoY % + MoM %, cross-checks HTML vs PDF, inserts `observations`, pre-fills CPI checklist evidence, and optionally submits a `proposed` determination.
2. **Path B — Pure Manual Fallback (No Parser Required):**
   - **New Manual Observation-Entry Endpoint & UI (`POST /api/admin/observations`):** Allows an admin (`resolver`) to record an official `observations` row manually when not using the parser (`source='nisr_cpi'`, `series_code='RWA.CPI.URBAN.YOY'`, `period='YYYY-MM'`, `value`, `unit='pct_yoy'`, `source_url`, mandatory `raw_payload_id` from `POST /api/admin/evidence/capture`, optional `mom_value` cross-check), then promote it via `POST /api/admin/observations/{id}/promote`.
   - **Mandatory `raw_payload_id` on CPI Determinations:** In `app/main.py` (`_create_determination_proposal`), require `raw_payload_id IS NOT NULL` (valid verified `raw_payloads` row with matching `SHA-256`) whenever a market is linked to `RWA.CPI.*` or `category == 'Economy'` CPI markets (reject bare URLs with `HTTP 400`).
   - **CPI-Specific Verification Checklist (API + `AdminOpsView.tsx`):** When proposing a CPI determination, require structured `checklist` keys (stored in `checklist_json` and validated server-side):
     - `urban_index_confirmed`: Confirmed `Urban CPI` (not Rural or Overall Rwanda)
     - `base_year_confirmed`: Confirmed base period (`February 2014 = 100` or active NISR base)
     - `html_pdf_parity_confirmed`: Confirmed HTML summary/table matches official English PDF headline
     - `threshold_inequality_confirmed`: Confirmed strict `> X.X%` / exact bracket boundary math
     - `first_release_confirmed`: Confirmed first official published figure (not later revision)
3. **Step 2 — Independent 2nd-Admin Approval & Dispute Window:**
   - Second independent non-trading admin previews/downloads the archived PDF/HTML via `GET /api/admin/evidence/{raw_payload_id}`, verifies the 5 CPI checklist items and `cross_check_status`, and approves (`closed -> determined`, `dispute_until = +24h`). Open disputes freeze settlement.

---

## 6. Seeding Fixes & Safe Open-Market Migration (`app/seed.py`, `frontend/src/engine.ts`, `esekoko-brand/locales/market-rules.json`)

1. **December 2026 CPI Market (`app/seed.py`, `engine.ts`, `market-rules.json`):**
   - Update `closes_at` from `"2027-01-09"` (`00:00 CAT`) to **`"2027-01-08T23:59:00"` (`CAT`)**.
   - Set **`expected_publication_at = _parse_kigali_iso("2027-01-10T10:00:00")`** (`CAT`).
   - Set **`latest_determination_at` (+15 days)** = `expected_publication_at + 15 * 86400` (`2027-01-25 10:00 CAT` or `2027-01-25T23:59:00` CAT) and update `VOID` text in `app/seed.py`, `esekoko-brand/locales/market-rules.json` (`en`/`rw`/`fr`), and `frontend/src/engine.ts` (`voidClauseEn`/`Rw`/`Fr`) from `60 days` to **`15 days`**.
   - Bind the seeded December 2026 CPI market(s) in `market_links` (`entity_type='observation'`, `series_code='RWA.CPI.URBAN.YOY'`, `period='2026-12'`, `unit='pct_yoy'`, `release_type='first_published'`).
   - Note: Keep existing `test_content_localization.py` and `test_translations.py` passing (update assertions if rule strings change, or preserve the anchor market title `"Will urban inflation for December 2026 be above 21.5%?"` alongside/within the Dec 2026 pilot design).
2. **Draft Status Adjustments:**
   - Move **Urban Food CPI** (`"Will annual urban food inflation for January 2027 be below 35%?"`) to `status='draft'` in `seed.py` (and exclude/mark draft in `engine.ts` mock seed if appropriate).
   - Move the **3 RPL Season Champion markets** (`APR FC`, `Rayon Sports`, `Another club`) to `status='draft'` (pending FERWAFA guest-club eligibility ruling).
   - Keep **BNR CBR** (`"Will BNR raise its policy rate at its first 2027 decision?"`) as `status='draft'` (fixing any `2027-02-23T08:00:00` `test_slice1_stdlib.py` assertions to match `draft` status cleanly).
3. **Existing Database Open-Market Safety Rule (Never Edit Open Markets With Trades):**
   - Before touching any pre-existing `open` market in a persisted database (e.g., during startup/migration/admin cleanup script):
     - Query `SELECT COUNT(*) FROM orders WHERE market_id=? AND status='open'` and `SELECT COUNT(*) FROM positions WHERE market_id=? AND (yes>0 OR no>0)`.
     - If **zero** orders and **zero** positions exist, transitioning to `draft` / updating close dates is safe and audited.
     - If **any** open orders or non-zero positions exist, **never** mutate rows directly — use `lifecycle._close()` (cancels open resting orders) + `propose_determination('void')` / `approve` -> `VOID` settlement (`50 RWF` returned to holders) so the append-only ledger and collateral invariants stay 100% intact.

---

## 7. Risks, Effort, Dependencies & "Done When" Checklist

- **Effort Estimate:** **M (3–4 dev days)** (slightly fuller M due to real PDF `pypdf` cross-check, manual observation UI, and multi-bucket `market_links` range support).
- **Dependencies:**
  - Owner approval of this `slice2-plan.md` (specifically: Option (b) 3-bucket edges vs Option (a) ladder, and `+15d` anchor `2027-01-25 23:59 CAT` vs `2027-01-23`).
  - Adding `pypdf` to `requirements.txt` (pure-Python, MIT/BSD, zero native C extensions).
  - Existing Slice 1 infrastructure (`evidence.py`, `runner.py`, `crosscheck.py`, `lifecycle.py`, `AdminOpsView.tsx`).
- **Key Risks & Mitigations:**
  - *NISR PDF/HTML format drift* -> Parser fails loudly without guessing; operator falls back seamlessly to Path B (manual `POST /api/admin/observations` + uploaded PDF `raw_payload_id`).
  - *Cross-bucket Dutch-book mispricing* -> Keep liquidity bots disabled on multi-bucket CPI events until a coordinated event-level quoter exists; use gap-free half-open intervals.
  - *Weekend/early release surprises* -> Closing `2027-01-08 23:59 CAT` (Friday before Sun Jan 10) protects against any Friday/Saturday early release.
- **Done When:**
  - [ ] `app/sources/nisr_cpi.py` parses real Oct & Nov 2026 HTML + PDF fixtures and Dec 2025 PDF-only fixture, enforces non-`www` `statistics.gov.rw` + `robots.txt` + max-1-fetch/trigger, refuses Rural/Overall, and blocks proposals on HTML-vs-PDF mismatch.
  - [ ] Manual observation endpoint (`POST /api/admin/observations`) + UI, mandatory `raw_payload_id`, and 5-item CPI checklist enforced end-to-end.
  - [ ] Seed fixes applied cleanly (`2027-01-08 23:59 CAT` close, `2027-01-10 10:00 CAT` expected publication, `+15d` void text in `en`/`rw`/`fr`, Urban Food CPI & RPL Champion & BNR CBR in `draft`), with open-order/position safety verified.
  - [ ] Play-money-only (`real_money_eligible = 0`) and zero CC BY 4.0 UI/licence checks preserved in Slice 2.
  - [ ] Full `pytest`, `compileall`, frontend `lint`, `build`, `npm test`, and SQLite/PostgreSQL schema parity (if Migration 22 added) pass cleanly.

---

## 8. CPI Automation Gate (After 6 Clean Manual-Confirmed Cycles)

Scheduled polling / unattended fetching (`auto_propose_enabled = 1` in Slice 6) remains **locked** until **all** criteria below pass across **6 consecutive monthly NISR CPI releases**:
1. **Track Record:** `>= 6` consecutive monthly CPI releases captured, resolved, and settled with **0** operator evidence errors, **0** Rural/Overall mix-ups, and **0** upheld user disputes.
2. **Parser & Cross-Check Reliability:** `100%` pass rate across all 6 real monthly HTML + English PDF documents (`0.0 pp` HTML/PDF delta on every cycle) plus full fixture regression suite.
3. **Calendar & Latency Stability:** Observed publication timing, holiday/weekend shifts, and overdue-alert paths verified across half a year of releases.
4. **Circuit Breakers & Sign-Off:** Auto-disable on any HTML/PDF mismatch, missing Urban row, HTTP error, or unexpected base-year text verified in staging; **Owner sign-off** recorded (and 2nd-admin human approval + 24h dispute window remain permanently mandatory even after automation).

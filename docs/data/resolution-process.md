# Part 4 — Source-Evidence Capture, Two-Person Resolution & Automation Gates

All resolution workflows uphold one non-negotiable invariant: **no automated external feed ever settles a market directly.** External data pipelines may ingest, cross-check, archive raw evidence, and **propose** an outcome, while final settlement always passes through two-admin separation (`proposer_id != approver_id`, non-trader conflict check) and an explicit user dispute window.

---

## 1. End-to-End Source-Evidence Capture Standard

Every determination (`determinations` row) across NISR CPI, Rwanda Premier League (RPL), and BNR must attach immutable primary evidence **before** a resolver can submit `POST /api/admin/markets/{id}/propose-determination`.

### 1.1 Mandatory Evidence Packet Fields

| Field | Format & Storage | Purpose |
|---|---|---|
| `raw_payload_id` | Foreign key to `raw_payloads.id` (populated via `app/evidence.py:store_raw_payload`) | Links human/automated proposal to immutable raw bytes in DB/disk archive. |
| `sha256` | 64-char hex digest (`raw_payloads.sha256`) | Proves archived document/HTML/JSON has not been edited post-capture. |
| `evidence_artifact_path` | Relative path under `DATA_DIR/evidence/{source_key}/{YYYY-MM}/{raw_payload_id}.{ext}` (e.g., `.pdf`, `.html`, `.json`) | Preserves binary files (NISR English PDF, RPL HTML snapshot, BNR communiqué PDF) on disk so link rot or WAF blocks never erase audit trails. |
| `source_url` | Exact canonical HTTPS URL (e.g. `https://statistics.gov.rw/...`, `https://rwandapremierleague.rw/info/fixtures`) | Verifiable provenance; rejects `www.statistics.gov.rw` (bad cert) and unofficial mirrors (`AllRatesToday`). |
| `retrieved_at` | ISO-8601 UTC timestamp + derived `CAT` (`UTC+2`) display | Distinguishes *when the evidence was captured* from `proposed_at` and proves pre-close vs post-release ordering. |
| `http_meta_json` | JSON (`status_code`, `content_type`, `content_length`, `last_modified`, `etag`) | Captures NISR PDF `Last-Modified` / SportScore `Cache-Control` freshness headers. |
| `extracted_summary` | Structured JSON + human `evidence_copy` | Stores exact parsed metric (`Urban YoY: 21.5%`, `Home: 1; Away: 1`, `CBR: 9.50%`), unit, base year, and secondary cross-check value. |

### 1.2 Capture Mechanics by Operator Mode
1. **Manual Snapshot / Upload (Day-1 Standard for NISR PDF, BNR Browser Capture, FERWAFA PDF):**
   - Resolver clicks **"Capture URL Snapshot"** (for open public HTTPS pages like `statistics.gov.rw` or `rwandapremierleague.rw`) **or uploads the downloaded official PDF/HTML file** (`bnr.rw` behind Cloudflare WAF, FERWAFA PDF communiqué).
   - Backend validates MIME/size, strips any unnecessary personal metadata, computes `SHA-256`, saves bytes to `DATA_DIR/evidence/...` + `raw_payloads`, and returns `raw_payload_id` + preview link.
   - **Rule:** Pasting a bare URL without a `raw_payload_id` or artifact SHA-256 is rejected for non-NBA production markets once Slice 1 lands.
2. **Assisted / Automated Fetch (Post-Gate):**
   - Scheduled source sync automatically calls `evidence.store_raw_payload()` on every `200 OK` response and binds `observations.raw_payload_id`. Promoting an observation into a determination proposal copies `raw_payload_id` automatically.

---

## 2. Two-Person Resolution Workflow (`Proposer -> Independent Approver`)

Existing enforcement in `app/main.py` (`propose_determination` & `approve_determination`) checks `proposer_id != approver_id` and blocks admins with positions/trades (`has_position` / `has_traded`). Phase 3 adds **family-specific structured checklists** and **mandatory manual-run counts (`N`)** before any automation is turned on.

### 2.1 Workflow Steps
1. **Gate 0 — Market Closed:** Verify `status == 'closed'` and `now >= closes_at` (`CAT`), with all open resting orders already cancelled.
2. **Step 1 — Evidence & Cross-Check (Resolver 1 / Proposer):**
   - Retrieve primary official release after publication (`retrieved_at >= expected_publication_at`, or exact match final whistle).
   - Capture raw artifact (`raw_payload_id` + `SHA-256`), record secondary source check (`SportScore` / `API-Football` for RPL; HTML table + FR/RW PDF check for NISR; live FX / MPC statement table check for BNR).
   - Complete the **Family Checklist** (enforced in API + Admin UI):
     - **NISR CPI:** Confirmed metric = `Urban CPI` (NOT Rural/Overall); Base = `February 2014 = 100` (or active published base); Value matches English PDF headline verbatim; Inequality `> X.X%` evaluated strictly (`== X.X%` -> `NO`).
     - **RPL Match:** Confirmed `90m + stoppage` full-time score; checked for postponement (`>7 days` void rule) or administrative forfeit (resolved on league's officially published result; `VOID` if no ruling by deadline); cross-checked against secondary feed.
     - **RPL Season Champion:** Confirmed final MW30 table + FERWAFA official trophy ruling & expiry of pending disciplinary appeals.
     - **BNR (Draft):** Confirmed CBR (`% p.a.`, 2 decimals, NOT inflation/reserve ratio) or FX `Average` column (`RWF per 1 USD`), plus non-business-day policy if applicable.
   - Submit `propose_determination` (`outcome`: `yes` / `no` / `void`).
3. **Step 2 — Independent Verification (Resolver 2 / Approver):**
   - Approver opens proposal in **Resolution Queue**, downloads/previews the attached archived PDF/HTML directly from `/api/admin/evidence/{raw_payload_id}` (does **not** blindly trust Resolver 1's typed summary), re-verifies threshold math, verifies `cross_check_status != 'mismatch'` (or signs explicit override note referencing primary FERWAFA/NISR authority), and approves.
   - Market moves `closed -> determined`, setting `dispute_until = now + 24h` (`dispute_window_hours`).
4. **Step 3 — Dispute Window & Settlement:**
   - If zero disputes open when `dispute_until` elapses, `lifecycle.process_due` settles (`100 RWF` winners / `50 RWF` void).
   - If **any** user dispute is open, settlement is **frozen** (requires Slice 1 fix to `app/lifecycle.py:115-126`).

### 2.2 Minimum Manual Confirmations (`N`) Before Automation Consideration

| Market Family | Minimum Manual Cycles (`N`) | Scope Required | Rationale |
|---|---|---|---|
| **NISR CPI** | **`N = 6` consecutive monthly releases** | 6 monthly publications + any NISR calendar shift or revision test | Captures year-end holiday schedules, base/format changes, and confirms HTML vs PDF consistency. |
| **RPL Single Match** | **`N = 20` settled matches** (minimum 2 full matchweeks + >=2 rescheduled matches) | Normal FT matches + MW rescheduling + `SportScore` cross-check logs | Exercises rescheduled fixtures (like Dec 30–31 MW10/MW2) and team-name mapping edge cases. |
| **RPL Season Champion** | **Always Manual** | End-of-season only (1 event/year) | Disciplinary appeals & guest-club eligibility require human FERWAFA ruling review; automation adds zero value. |
| **BNR Exchange Rate (FX)** | **`N = 10` Kigali business-day captures** (using approved BNR API in shadow/proposal mode) | Includes >=1 weekend/public-holiday edge case | Confirms API authentication stability, zero rate-format drift, and holiday fallback behavior. |
| **BNR Policy Rate (CBR)** | **Always Manual** (4 MPC meetings/year) | Every quarterly MPC + any emergency meeting | Low frequency (4/yr), high sensitivity, Cloudflare-protected `bnr.rw`, nuance in communiqué text. |

---

## 3. Source-Disagreement, Ambiguity & Correction Workflow

### 3.1 Source Disagreement Matrix

| Scenario | Trigger / Detection | Immediate System Action | Escalation & Resolution Rule |
|---|---|---|---|
| **RPL Primary vs SportScore Score Mismatch** | `rwandapremierleague.rw` score != `SportScore` / `API-Football` score | Mark `cross_check_status = 'mismatch'`, `provider_mismatch = 1`; **block auto-proposal** and highlight red banner in Admin UI. | Resolver 2 checks official **FERWAFA** communiqué / match report. Official FERWAFA -> official RPL site always overrides third-party APIs; require **two-admin written mismatch override** referencing attached FERWAFA/RPL proof. |
| **RPL Fixture Schedule Drift** | `rwandapremierleague.rw/info/fixtures` lists rescheduled kickoff absent in SportScore (observed Dec 30–31) | Alert admins (`fixture_drift`); automatically sync `closes_at` if kickoff moved **before** original close; pause/void if postponed beyond policy window (`7 days`). | Official RPL `/info/fixtures` schedule is authoritative over SportScore (`count: 0` case). |
| **NISR HTML Table vs English PDF Discrepancy** | Embedded table on `statistics.gov.rw` differs from headline PDF (e.g. rounding or typo) | Cross-check script flags delta (`> 0.0` difference); block auto-proposal. | Per `market-specs.md`: **Official English CPI PDF headline table prevails** (cross-checked with French/Kinyarwanda PDFs). If ambiguity remains, escalate to Product Owner + extend determination inside `+15d` window until NISR clarifies. |
| **Delayed Official Publication** | `now > expected_publication_at` and no observation captured | Emit `publication_overdue` alert; market stays `closed` (never prematurely settled `NO`). | Poll/check daily until `latest_determination_at` (`+15d` NISR, `+14d` MPC). If still unpublished at `latest_determination_at`, propose **`VOID`** (`void_due=1`). |
| **Unforeseen Ambiguity / Corrupted Source** | Abandoned match rule edge, cancelled season, conflicting BNR numbers | Two resolvers hold determination (`hold_for_review`), mark audit entry. | Product/Ops Lead issues rule clarification referencing closest primary precedent; if outcome cannot be objectively determined cleanly, resolve **`VOID` (`50 RWF`)** rather than guessing. |

### 3.2 Dispute & Post-Settlement Correction Workflow
1. **In-Window User Dispute (`market_status == 'determined'`, `now < dispute_until`):**
   - Trader submits `POST /api/markets/{id}/disputes` citing reason + official URL.
   - **Required Code Fix (Slice 1):** Modify `lifecycle.process_due` (`app/lifecycle.py:115-126`) so any `disputes` row with `status = 'open'` **freezes** settlement indefinitely until an admin adjudicates via `POST /api/admin/disputes/{id}/decide` (`uphold` or `dismiss`). (Remove auto-`"expired"` -> auto-settle path.)
   - **If `uphold`:** Market reverts `disputed -> closed`, prior `determination` is marked overridden, ledger has not paid out yet, and a fresh two-admin proposal is submitted with corrected evidence.
   - **If `dismiss`:** Requires independent admin review of trader's cited URL; once 0 open disputes remain and `dispute_until <= now`, settlement executes.
2. **Post-Publication Revision (After Settlement):**
   - Under `market-specs.md`, **first official published release stands**; later benchmark revisions (e.g., annual CPI re-basing or post-window league points deduction) do **not** reopen settled markets.
3. **Genuine Operator Error Discovered Post-Settlement:**
   - Only if an admin settled the wrong side against already-published primary evidence (operational bug, not external revision), use existing two-admin **`settlement_adjustments`** workflow (`admin` submits adjustment with `raw_payload_id` proof -> second independent admin approves -> auditable compensating ledger credit/debit). Never silently rewrite historical `ledger` rows (append-only triggers already enforce this).

---

## 4. Concrete Database & Admin UI Gaps to Close

Audit (`audit.md §3–4`) identified exact missing links that must be closed in Slice 1 before launching non-NBA markets:

### 4.1 Database Gaps (`determinations`, `observations`, `connector_proposals`, `market_links`)
1. **`determinations`:** Add `raw_payload_id INTEGER`, `evidence_sha256 TEXT`, `evidence_artifact_path TEXT`, `retrieved_at TEXT`, `cross_check_status TEXT` (`unverified|matched|mismatch|single_source`), `secondary_source TEXT`, `secondary_value TEXT`, `checklist_json TEXT`.
2. **`observations`:** Populate via `app/sources/` and add `release_type TEXT DEFAULT 'first_published'` (`first_published|revised`), `raw_payload_id INTEGER`, `source_url TEXT`, `retrieved_at TEXT`, plus unique index on `(source, series_code, period, release_type)`.
3. **`market_links`:** Support `entity_type IN ('game','observation','release_event')`, adding `threshold_value REAL`, `unit TEXT`, `period TEXT`, `release_type TEXT DEFAULT 'first_published'` so NISR/BNR markets bind programmatically to `observations`.
4. **`connector_proposals`:** Add `raw_payload_id INTEGER` and `promoted_determination_id INTEGER` (or migrate HTTP market polling exclusively to `data_sources`/`observations`).
5. **`app/pg.py` Parity:** Bring `POSTGRES_SCHEMA` in `app/pg.py` into 100% parity with SQLite (`data_sources`, `sync_jobs`, `sync_runs`, `observations`, `external_ids`, `market_links`, `teams`, `games`, `standings`, `determinations`, `disputes`, `settlement_adjustments`, `market_audit`, `admin_audit`).

### 4.2 Admin UI Gaps (`frontend/src/components/AdminOpsView.tsx`)
1. **Evidence Capture & Upload Widget:** On Resolve / Propose modal (`AdminOpsView.tsx:1432`), replace bare URL + 10-char textarea with **"Snapshot URL"** button, **"Upload Official PDF/HTML"** button, SHA-256 display, and inline raw artifact previewer for Approvers.
2. **Family-Specific Checklist Gate:** Render mandatory checkboxes (Urban vs Rural, 90m+stoppage, CBR vs inflation, etc.) that block submission unless verified.
3. **Proposal Queue & `observations` Promotion:** Replace read-only `connector_proposals` list (`line 3090`) with an actionable **"Promote Observation / Proposal to Determination"** panel showing primary value, secondary cross-check value, mismatch badge, and attached raw payload.
4. **Publication Calendar & Stale-Data Board:** New Admin Ops tab listing markets ordered by `expected_publication_at` and `latest_determination_at`, highlighting **Overdue Publications**, **Rescheduled RPL Fixtures**, and **Dispute-Frozen Markets**.
5. **Dynamic Source Config Form:** Render `sources.REGISTRY[key].schema` fields dynamically (`AdminOpsView.tsx:2904`) instead of hardcoding `sportscore` / `dummy`.

---

## 5. Measurable Automation Gate Criteria (Per Source)

> **Automation Definition:** Moving a source from *Manual / Operator Snapshot* to *Scheduled Adapter Fetching & Auto-Proposing (`closed -> proposed determination`)* ONLY. `approve_determination` (2nd admin) and the 24h dispute window **remain permanently human-gated**.

| Source / Adapter | Required Manual Track Record | Deterministic Test & Parse Gate | Cross-Source & Latency Threshold | Regulatory & Owner Sign-Off | Auto-Disable / Circuit Breaker |
|---|---|---|---|---|---|
| **NISR CPI (`statistics.gov.rw`)** | `>= 6` consecutive monthly releases archived & settled with **0** operator evidence errors and **0** upheld disputes. | `100%` pass on recorded HTML + PDF fixtures (normal, delayed 404, Dec/Jan rollover, revised release, `Urban` vs `Rural`/`Overall` disambiguation). | HTML table Urban YoY matches parsed English PDF headline to `0.0` delta; page `Last-Modified` within target month. | Attribution notice `"Source: National Institute of Statistics of Rwanda (CC BY 4.0)"` live in UI; Owner sign-off. | Any HTML/PDF mismatch, `0.0%` missing parse, HTTP error >3 retries, or unexpected base-year text pauses adapter & falls back to manual. |
| **RPL Results (`rwandapremierleague.rw` + `SportScore`)** | `>= 20` matches settled manually across `>= 2` matchweeks (including `>= 2` rescheduled matches) with **0** score/void errors. | `100%` pass on recorded RPL HTML + SportScore JSON fixtures (rescheduled MW, 0-0 draw, postponed match, team-slug alias mismatch). | Primary (`rwandapremierleague.rw`) and secondary (`SportScore` or `API-Football`) agree `100%` on FT score & status `'finished'`; **any discrepancy blocks auto-proposal**. | Commercial reuse confirmation or strict non-commercial play-money scope documented; `"Powered by SportScore"` attribution intact; Owner sign-off. | Any team mapping miss (`external_ids` gap), primary/secondary score delta, or >2 consecutive 5xx suspends auto-proposal to manual review. |
| **BNR Exchange Rate API (`fxrates.bnr.rw`)** | Official corporate BNR API key granted + `>= 10` Kigali business-day shadow runs matching `bnr.rw` browser captures with **0** deltas. | `100%` pass on recorded API fixtures (standard business day, weekend/holiday carry-forward, `Average` vs `Buying`/`Selling` selection, auth expiry). | API `Average` USD/RWF matches browser table `100%` across shadow window; stale-date check fails if `rate_date != expected_business_day`. | Formal BNR Financial Markets Dept API approval + legal clearance if `ISOKO_MODE=real`. | Cloudflare `403`, auth `401`, missing currency code, or >10% single-day FX jump triggers halt & manual review. |
| **BNR MPC / CBR & RPL Season Champion** | **Not Eligible for Unattended Automation** | N/A (manual URL/PDF snapshot + checklist only) | Two-admin cross-check + browser capture mandatory. | Owner sign-off per quarterly MPC / end-of-season. | Always manual. |

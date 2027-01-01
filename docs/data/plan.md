# Part 6 — Sequenced Phase 3 Implementation Roadmap & Launch Checklists

Execution is organized into **6 isolated slices**. Nothing in **Slices 2–6** ships to users before **Slice 1** closes the evidence, dispute-freeze, pause-order, and Postgres parity gaps.

---

## 1. Roadmap Overview

| Slice | Name | Target Effort | Dependencies | Unlocks |
|---|---|---|---|---|
| **1** | Foundation, Evidence Linkage & Safety Fixes | **L** (5–7 dev days) | None | Safe non-NBA resolution, dispute freeze, BNR pre-MPC halt, Postgres parity |
| **2** | NISR CPI Pilot (Manual-First + Calendar + Evidence) | **M** (3–4 dev days) | Slice 1 + Owner CPI decisions | First publication-based Rwanda market family (`Urban CPI YoY %`) |
| **3** | Rwanda Premier League Fixtures, Results & Cross-Check | **L** (5–6 dev days) | Slice 1 + Owner RPL decisions | Recurring pre-match RPL markets + Season Champion + drift detection |
| **4** | BNR Official Exchange Rate Feed (Feature-Flagged) | **M** (3–4 dev days) | Slice 1 + Approved BNR API key | Shadow & manual/API `USD/RWF Average` FX markets |
| **5** | BNR Policy Rate / CBR Markets (Draft -> Conditional Live) | **S** (2 dev days) | Slice 1 + Browser verify + Legal OK | Quarterly BNR CBR markets (fixing `seed.py` Feb 23 MPC date) |
| **6** | Selective Source Automation Enablement | **S–M** per source | Passing Part 4 Automation Gate | Assisted/scheduled proposals (2nd-admin approval stays mandatory) |

---

## 2. Detailed Slice Specifications

### Slice 1 — Foundation, Evidence Linkage & Safety Fixes (`Effort: L`)
- **Goal:** Make the resolution, evidence, dispute, and worker foundations trustworthy before introducing any new Rwanda market family.
- **Scope:**
  1. **Lifecycle Safety Fixes:** Fix `lifecycle.process_due` (`app/lifecycle.py:115-126`) so open `disputes` freeze settlement until resolved; update manual `pause_market` (`app/main.py:3868`) to cancel resting open orders by default (matching NBA pause safety).
  2. **Evidence & Proposal Plumbing:** Wire `app/evidence.store_raw_payload()` into a new admin snapshot/upload endpoint (`POST /api/admin/evidence/capture`) and `propose_determination`; add Migrations 19–21 (`determinations`, `observations`, `market_links`, `games`, `raw_payloads`, `markets.real_money_eligible`); add observation-promotion endpoint.
  3. **Source Framework & Worker Decoupling:** Introduce `app/sources/base.py` (`SourceAdapter`), `app/sources/runner.py` (centralized `connectors.fetch_safe` + `store_raw_evidence`), `app/sources/crosscheck.py`, and out-of-band `app/worker.py` (removing blocking HTTP polling from `lifecycle_worker` 1s loop).
  4. **PostgreSQL Parity (`app/pg.py`):** Add all missing SQLite tables & Migration 19–21 columns to `POSTGRES_SCHEMA` + automated parity test.
  5. **Admin Ops UI (`AdminOpsView.tsx`):** URL snapshot / PDF upload widget, SHA-256 preview, family verification checklist, dynamic `REGISTRY` source config form, Publication Calendar & Stale/Mismatch dashboard, and `observations` / `connector_proposals` promotion queue.
- **Non-Goals:** No new market creation, no scraping adapters activated yet, no real-money MoMo/tax changes.
- **Touched Modules:** `app/lifecycle.py`, `app/evidence.py`, `app/migrations.py`, `app/pg.py`, `app/main.py`, `app/sources/{__init__,base,registry,runner,crosscheck,cli}.py`, `app/worker.py`, `frontend/src/components/AdminOpsView.tsx`.
- **Tests:** Stdlib + API regression tests for dispute settlement freeze, pause order cancellation, `store_raw_payload` + determination SHA-256 enforcement, two-admin + non-trader checks, cross-check mismatch blocker, and SQLite/Postgres schema parity check.
- **Risks:** UI regression in `AdminOpsView.tsx`; migration lock on busy SQLite DB (mitigated via additive `ALTER TABLE` + backup before migrate).
- **Done When:** Admins can snapshot/upload a PDF, attach `raw_payload_id` + `SHA-256`, promote an observation cleanly, an open dispute halts settlement past `dispute_until`, `pg.py` matches SQLite 100%, and all regression tests pass.

---

### Slice 2 — NISR CPI Pilot (`Effort: M`)
- **Goal:** Launch the first publication-based market family (`CPI-URBAN-YOY`, starting with December 2026 CPI, play-money only) backed by an operator-triggered NISR parser, manual fallback workflow, strict Urban-only evidence, and 6-cycle manual-confirmed discipline.
- **Scope:**
  1. Register `nisr_cpi` adapter in `app/sources/nisr_cpi.py` (**operator-triggered only** via CLI or admin action; **no scheduled polling, no auto-resolution**): fetches at most once per trigger (respecting `robots.txt`, canonical non-`www` `https://statistics.gov.rw` host, descriptive `User-Agent`) or accepts uploaded HTML/PDF files, archives raw bytes via `raw_payloads` (`SHA-256`), parses Urban YoY % and Urban MoM % (HTML + English PDF via `pypdf`), cross-checks HTML vs PDF (blocking proposal on mismatch), refuses Rural/Overall as resolving figures, creates `observations`, and proposes a determination (2nd admin still confirms).
  2. Close manual workflow gaps: add manual observation-entry endpoint & UI (`POST /api/admin/observations`) for when the parser is not used, enforce mandatory `raw_payload_id` on CPI determinations, and enforce a CPI-specific checklist (Urban not Rural/Overall, base year, HTML vs PDF parity, strict inequality/bucket rule, first-release rule).
  3. Bind CPI markets via `market_links` (`period='YYYY-MM'`, `threshold_value` / bucket bounds, `comparison`, `unit='pct_yoy'`).
  4. Configure December 2026 CPI schedule & seed fixes: `closes_at = 2027-01-08 23:59 CAT` (last working day before earliest historical 10th-of-month release day since 2027 calendar is unpublished), `expected_publication_at = 2027-01-10 10:00 CAT`, `+15d` void horizon (`en`/`rw`/`fr` rules); move Urban Food CPI and 3 RPL Season Champion markets to `draft`; keep BNR CBR as `draft` (checking orders/positions and using lifecycle cancel/void before modifying any open market).
- **Non-Goals:** No scheduled polling or unattended settlement; no CC BY 4.0 attribution UI or licence checks in Slice 2 (verified directly on `statistics.gov.rw/terms-use` for later launch gates); no `socioeconomic.statistics.gov.rw`, DevInfo, or SDMX polling; no PPI/GDP markets yet.
- **Touched Modules:** `app/sources/nisr_cpi.py`, `app/sources/registry.py`, `app/sources/crosscheck.py`, `app/main.py`, `app/migrations.py` / `app/pg.py` (if multi-bucket range column added), `app/seed.py`, `frontend/src/engine.ts`, `esekoko-brand/locales/market-rules.json`, `frontend/src/components/AdminOpsView.tsx`, `tests/fixtures/sources/nisr_*`, `tests/test_nisr_cpi.py`.
- **Tests:** Saved real Oct & Nov 2026 NISR HTML + English PDF fixtures, Dec 2025 PDF-only edge case, `Urban` vs `Rural`/`Overall` refusal, HTML-vs-PDF mismatch block, layout change / missing table failure modes, exact boundary equality (`21.5% > 21.5%` -> `NO`), `first_published` vs `revised` vintage handling, 404 / late-publication alert, `--dry-run` CLI test, manual observation + mandatory `raw_payload_id` + CPI checklist tests.
- **Risks:** NISR Drupal HTML or PDF layout change on future publication (mitigated by pure manual observation-entry fallback + parser validation errors instead of bad guesses).
- **Done When:** An operator can trigger `nisr_cpi` (fetch or upload) OR record a manual observation, attach mandatory `raw_payload_id` (`SHA-256`), pass the CPI-specific checklist, get 2nd-admin confirmation on a December 2026 CPI market, seed fixes pass safely, and all fixture/API tests pass.

---

### Slice 3 — Rwanda Premier League Fixtures, Results & Cross-Check (`Effort: L`)
- **Goal:** Launch recurring pre-match RPL 3-way markets (`Home` / `Draw` / `Away`) and prepare Season Champion once FERWAFA confirms guest-club eligibility cleanly without fabricated fallback data.
- **Scope:**
  1. Implement `app/sources/rpl_official.py` (polite daily/matchday parser for `https://rwandapremierleague.rw/info/fixtures` & `/stats-table.php`, `robots.txt` compliant, archiving raw HTML).
  2. Generalize `app/sources/sportscore.py` to accept `sport="football"` & `competition="rwandan-national-league"` as **`SECONDARY / CROSS-CHECK`** only; remove mutable module global; keep NBA rules strictly isolated from football.
  3. Optional fallback `app/sources/api_football.py` behind feature flag (tested once free-tier `API_SPORTS_KEY` is supplied and Rwanda 2026-27 coverage verified).
  4. Canonical team alias registry in `external_ids` (`"BUGESERA FC"` <-> `"Bugesera"`, `"APR FC"`, `"Rayon Sports"`, `"Al Hilal SC"`, `"Al Merrikh SC"`, etc.).
  5. **Fixture-Drift & Reschedule Handling:** Sync official rescheduled kickoffs (`closes_at`), alert admins when SportScore omits matches (`count: 0`), enforce pre-match close at kickoff (`CAT`), and surface `"Powered by SportScore"` attribution where SportScore data is shown.
- **Non-Goals:** No live in-play odds/trading for RPL; no automated Season Champion settlement; no auto-publish liquidity bots on unverified matches.
- **Touched Modules:** `app/sources/rpl_official.py`, `app/sources/sportscore.py`, `app/sources/api_football.py` (flagged), `app/sources/registry.py`, `app/main.py` (RPL event ruleset & mismatch guard), `tests/fixtures/sources/rpl_*`, `tests/test_rpl_sources.py`.
- **Tests:** Live-captured Dec 28 score match (`Musanze 1-1 Bugesera`), Dec 30–31 SportScore `count: 0` vs RPL `RESCHEDULED MW10/MW2` drift detection, score-mismatch auto-proposal block, `90m + stoppage` vs postponement `>7d` void rules, canonical `external_ids` alias mapping.
- **Risks:** Commercial license ambiguity with RPL/FERWAFA; HTML layout tweaks on `rwandapremierleague.rw`; guest clubs (`Al Hilal SC`, `Al Merrikh SC`) trophy-eligibility ambiguity.
- **Done When:** Full matchweek fixtures + scores ingest cleanly in `--dry-run` & DB, rescheduled matches update `closes_at` with audit trail, mismatches block auto-proposal, and 20-match manual run readiness is live.

---

### Slice 4 — BNR Official Exchange Rate Feed (`Effort: M`, Feature-Flagged)
- **Goal:** Prepare and test official BNR `USD/RWF Average` FX ingestion behind a feature flag once corporate API access is granted.
- **Scope:**
  1. Submit formal BNR Exchange Rate API application (Company Registration Certificate + Legal Rep ID via BNR E-Correspondence Portal).
  2. Implement `app/sources/bnr_fx.py` behind `FEATURE_BNR_FX=0` (`settings`), storing Fernet-encrypted API credentials, reading **`Average`** rate (`RWF per 1 USD`), and handling Kigali holiday/weekend calendar fallback per owner spec.
  3. Provide manual `bnr.rw` browser-table upload path as fallback; **explicitly forbid** automated requests to Cloudflare-protected `bnr.rw` and unofficial `AllRatesToday` mirrors.
- **Non-Goals:** No automated scraping around Cloudflare `403`; no live markets until >=10 shadow business days agree 100% with manual browser verification.
- **Touched Modules:** `app/config.py`, `app/sources/bnr_fx.py`, `app/sources/registry.py`, `tests/fixtures/sources/bnr_fx_*`, `tests/test_bnr_fx.py`.
- **Tests:** Recorded BNR FX API payload parsing (`Average` vs `Buying`/`Selling`), weekend/holiday rule test, `401`/`403` immediate block + alert, >10% outlier circuit breaker.
- **Risks:** BNR API approval lead time or unlisted commercial redistribution fee.
- **Done When:** Feature flag cleanly toggles adapter, shadow runs verify exact parity with official BNR daily table for 10 business days, and unofficial mirrors remain blocked.

---

### Slice 5 — BNR Policy Rate / CBR Markets (`Effort: S`, Draft -> Conditional Live)
- **Goal:** Align BNR CBR market templates, calendar dates, and pre-MPC trading halts once verified in browser and cleared legally.
- **Scope:**
  1. Fix `app/seed.py` BNR Q1 2027 close date from `2027-02-10` to **`2027-02-23 08:00 CAT`** (and align baseline wording with `9.50%` Nov 25, 2026 CBR — never `19.5%` inflation).
  2. Enforce manual MPC press-release PDF/screenshot upload + structured CBR checklist (`% p.a.`, 2 decimals, excluding reserve ratio) and scheduled `08:00 CAT` trading halt via `pause_market` (with Slice 1 order cancellation).
- **Non-Goals:** No unattended scraping of `bnr.rw`.
- **Touched Modules:** `app/seed.py`, `app/main.py` (pre-MPC calendar halt check), `tests/test_bnr_cbr.py`.
- **Tests:** Pre-MPC `08:00 CAT` halt cancels open resting orders; CBR checklist rejects mislabeled `19.5%` inflation or reserve ratio values.
- **Risks:** Emergency inter-meeting CBR change (mitigated by absolute threshold wording `> 9.50%`) and non-sports regulatory status under Law N° 58/2011.
- **Done When:** Browser verification of `bnr.rw` MPC communiqué archive is documented, legal sign-off is logged, and `seed.py` + pre-MPC halt tests pass.

---

### Slice 6 — Selective Source Automation Enablement (`Effort: S–M per source`)
- **Goal:** Enable scheduled fetching & auto-**proposals** (still requiring 2nd-admin approval + dispute window) one source at a time after passing Part 4's Automation Gate.
- **Scope:** Flip per-source `auto_propose_enabled=1` (enabling scheduled polling/fetching) only for sources that passed `N` zero-error manual-confirmed cycles (`N=6` NISR months; `N=20` RPL matches; `N=10` BNR FX business days). Keep BNR CBR & RPL Season Champion manual permanently.
- **Done When:** Gate sign-off record signed by Owner + Tech Lead, dry-run & live metrics green, and circuit-breaker auto-disable verified in staging.

---

## 3. Per-Family Launch-Gate Checklists

Every market family must clear **all 4 pillars** before opening its first live public market (even in play-money mode, and strictly before any `ISOKO_MODE=real` switch).

### 3.1 NISR CPI (`CPI-URBAN-YOY`) Launch Checklist
- [ ] **Legal & Licensing (Deferred Beyond Slice 2):** `statistics.gov.rw/terms-use` and Nov/Oct 2026 PDFs directly verified to grant CC BY 4.0 with *"National Institute of Statistics of Rwanda"* attribution; attribution UI / licence checks are out of scope for Slice 2 and required before real-money or commercial launch; confirm no PII in archived evidence (Law N° 058/2021); legal memo filed before `ISOKO_MODE=real` (Law N° 58/2011 Cat D excludes macro).
- [x] **Rules & Definitions (Approved):** Owner signed off on `Urban YoY %` launch-only scope (months 1–2), calibrated Dec 2026 design, `23:59 CAT` last-working-day-before-earliest-release cutoff (`2027-01-08 23:59 CAT` for Dec 2026), `+15d` void horizon, and *"first official published figure stands"* (`real_money_eligible = 0` until legal sign-off); tri-lingual (`rw`/`en`/`fr`) rules aligned in `market-rules.json`.
- [ ] **Evidence & 2-Admin Ops:** Slice 1 evidence upload (`raw_payload_id` + `SHA-256`) + mandatory CPI `raw_payload_id` tested end-to-end; >=2 independent non-trading Resolver Admins onboarded; CPI-specific Urban checklist enforced; `socioeconomic.statistics.gov.rw/cpi-data` rejected/disabled.
- [ ] **Monitoring & Rollback:** 10th-of-month overdue publication alert verified; open-dispute settlement freeze verified; instant `pause_market` (cancelling resting orders) tested.

### 3.2 Rwanda Premier League (`RPL-MATCH` & `RPL-SEASON-CHAMPION`) Launch Checklist
- [ ] **Legal & Licensing:** RPL/FERWAFA commercial usage rights reviewed (for `real` mode) or scoped cleanly under play-money; `"Powered by SportScore"` attribution intact wherever SportScore metadata appears; NLGC Category D sportsbook licensing gate wired before `ISOKO_MODE=real`.
- [ ] **Rules & Definitions:** Owner signed off on 3-way (`Home` / `Draw` / `Away`) match template, `7d` postponement tolerance, forfeit resolved on league's officially published result (`VOID` if no ruling by `latest_determination_at`), `90m + stoppage` cutoff; **hold live Season Champion markets until FERWAFA confirms guest-club (`Al Hilal SC`, `Al Merrikh SC`) eligibility**.
- [ ] **Evidence & 2-Admin Ops:** `rwandapremierleague.rw` primary + `SportScore` cross-check mismatch blocker tested; canonical `external_ids` team table seeded; fixture-drift rescheduling alert verified against Dec 30–31 test case.
- [ ] **Monitoring & Rollback:** Pre-kickoff `closes_at` auto-sync verified; post-kickoff non-final >3h alert active; manual fallback checklist ready if `rwandapremierleague.rw` or SportScore goes down mid-matchweek.

### 3.3 BNR (`BNR-FX-USD-RWF` & `BNR-MPC-CBR`) Launch Checklist `[PLAY-MONEY ONLY UNTIL LEGAL SIGN-OFF]`
- [ ] **Legal & Licensing:** Formal Rwandan legal counsel opinion pending with owner on BNR FX/CBR event markets under Law N° 58/2011 (NLGC) + BNR/CMA perimeter; for FX API, formal BNR Financial Markets Dept API application pending with owner (Company Reg Cert + Legal Rep ID). All BNR/CPI markets remain `real_money_eligible = 0`.
- [ ] **Rules & Definitions:** Human browser verification completed on `bnr.rw` (MPC communiqué exact timestamp & layout confirmed); `seed.py` Q1 2027 close date updated from `2027-02-10` to `2027-02-23 08:00 CAT`; CBR standardized to `>9.50% / =9.50% / <9.50%`; FX `Average` rate & prior business-day fallback signed off; unofficial `AllRatesToday` mirrors banned.
- [ ] **Evidence & 2-Admin Ops:** Cloudflare-aware manual browser PDF/table capture tested for MPC; >=10 business-day API-vs-browser shadow parity verified for FX; CBR checklist blocks `19.5%` inflation / reserve-ratio confusion.
- [ ] **Monitoring & Rollback:** Pre-MPC `08:00 CAT` trading halt (`pause_market` cancelling resting orders) tested; missing daily FX fixing alert configured; feature flags (`FEATURE_BNR_FX`, `FEATURE_BNR_CBR`) default `0` for instant kill-switch rollback.

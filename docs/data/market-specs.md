# Part 3 — Market Definition Templates & Rules

All timestamps and calendar cutoffs use **Central Africa Time (`CAT`, `UTC+2`, `Africa/Kigali`)** unless explicitly stated otherwise. Binary contracts pay **`100 RWF`** on the winning side (`YES` or `NO`) and **`50 RWF` per contract (`VOID`)** if voided.

> Items marked **`[OWNER DECISION REQUIRED]`** must be signed off by the product owner/legal lead before publishing markets in that family.

---

## 1. NISR Consumer Price Index (CPI) — First Publication-Based Pilot Family

### 1.1 Concrete Contract Template (`CPI-URBAN-YOY`)

| Field | Specification |
|---|---|
| **Question Template (EN)** | *Will NISR Urban CPI year-on-year inflation for `[Month YYYY]` exceed `[X.X]%`?* |
| **Exact Metric & Geography** | Official **Urban Consumer Price Index (Urban CPI)** annual percentage change (`All items`, `February 2014 = 100` base or prevailing NISR headline base). **Do NOT mix** with Rural CPI (`38.7%` in Nov 2026) or Overall Rwanda CPI (`31.7%` in Nov 2026). |
| **Measurement Options** | **Recommended launch variant:** Headline **Urban YoY %** (monetary policy anchor, 1 decimal place as published). Optional follow-ups: *Urban Food & Non-Alcoholic Beverages YoY %*, *Urban MoM %*, or *Index Level (`e.g., > 240.0`)*. |
| **Condition & Inequality** | Strictly greater than (`> X.X%`) — e.g., if threshold is `21.5%`, `21.5%` resolves **`NO`**; `21.6%` resolves **`YES`**. |
| **Primary Resolution Source** | NISR official CPI release page (`https://statistics.gov.rw/statistical-publications/price-indices-cpi-ppi/consumer-price-index-cpi-{month}-{year}`) and the accompanying official English CPI PDF (`{MONTH} {YYYY} CPI Report English.pdf`). If the web summary rounds differently from the headline PDF summary, the **English PDF headline text/table** prevails (cross-checked against FR/RW PDFs). |
| **Fallback Source & Precedence** | 1. NISR official press release / `statistics.gov.rw` homepage data table.<br>2. NISR `nso-rwanda.opendataforafrica.org` NSDP e-GDDS page (manual browser verify).<br>3. BNR MPC / Statistical release quoting NISR CPI.<br>*(World Bank / IMF / `socioeconomic.statistics.gov.rw/cpi-data` are NEVER valid settlement fallbacks.)* |
| **Open / Close / Expected Publication (`CAT`)** | - **Opens:** 1st day of `[Month+1]` (or immediately after prior month's CPI release) at `09:00 CAT`.<br>- **Closes (`closes_at`):** **9th of `[Month+1]` at `23:59 CAT`** (night before NISR's scheduled **10th of the month** release; or 1 calendar day prior if NISR Advance Release Calendar shifts the 10th off a weekend/holiday).<br>- **Expected Publication:** **10th of `[Month+1]` at `10:00 CAT`** (observed Dec 10 release timestamp: `07:55:56 UTC` = `09:55:56 CAT`). |
| **First-Release vs Revision Policy** | **First official published figure counts.** Subsequent seasonal re-benchmarking or statistical revisions published in later months do **not** alter settlement once the 24h dispute window closes. |
| **Rounding & Precision** | Use NISR's published percentage verbatim (typically **1 decimal place**, e.g. `21.5%`). If a market settles on a raw index level and only unrounded PDF sub-tables exist, match published table precision (`1 decimal`) with standard half-up rounding only if stated. |
| **Delay & Void (`latest_determination_at`)** | If NISR delays publication beyond the 10th, wait up to **+15 calendar days** (`25th of [Month+1] 23:59 CAT`, replacing the overly long generic `+60d` default in `seed.py`). If NISR publishes nothing official by `latest_determination_at`, settle **`VOID`** (`50 RWF` per contract). |
| **Dispute Path** | 24-hour user dispute window (`dispute_until`) after two-admin approval; trader must cite an official NISR PDF/URL showing a different value or arithmetic error. Open disputes halt auto-settlement until admin adjudication. |
| **Required Evidence Artifacts** | Archived raw English CPI PDF (`SHA-256`), archived HTML release page (`SHA-256`), exact URL, retrieval timestamp (`UTC` & `CAT`), and extracted headline figure + index table snippet. |

### 1.2 Recorded Owner Decisions — NISR CPI
- **CONFIRMED (`2026-12-28`):** Launch **Urban CPI YoY % exclusively** for Months 1–2 (defer *Food & Non-Alcoholic Beverages YoY %* and Rural/Overall CPI until after initial pilot cycles).
- **CONFIRMED:** `closes_at = 23:59 CAT` on the evening before scheduled publication (9th of month), `+15d` void horizon (`latest_determination_at`), and **play-money only (`real_money_eligible = 0`)** until formal legal sign-off.

---

## 2. Rwanda Premier League (RPL) — First Recurring Sports Family

### 2.1 Variant A: Single Match Outcome (`RPL-MATCH`)

| Field | Specification |
|---|---|
| **Question Template (EN)** | **3-Way Mutually Exclusive Event (Approved):** *"Matchweek `[N]`: `[Home]` vs `[Away]`"* with mutually exclusive binary markets: `[Home] Win`, `Draw`, `[Away] Win`. |
| **Regulation Time Definition** | **90 minutes plus referee stoppage time ONLY.** Extra time and penalty shootouts (if any cup/playoff tie) are **excluded** unless the market title explicitly specifies *"to advance / lift trophy"*. |
| **Primary Resolution Source** | Official Rwanda Premier League portal (`https://rwandapremierleague.rw/info/fixtures` and `/stats-table.php`), cross-checked with FERWAFA (`ferwafa.rw`) official match communiqués in case of administrative rulings. |
| **Fallback & Precedence** | **Precedence:** (1) FERWAFA official disciplinary/match communiqué -> (2) `rwandapremierleague.rw` official match/table -> (3) Dual match consensus (`SportScore` `rwandan-national-league` + `API-Football` once verified). Automated feeds may **propose** an outcome after full-time, **never override** official RPL/FERWAFA. |
| **Open / Close (`CAT`)** | - **Opens:** 7 days prior (or upon confirmed schedule post-draw).<br>- **Closes:** At official scheduled kickoff (`CAT`, e.g., `15:00 CAT`), **pre-match only** initially (live in-play betting disabled until verified low-latency official feed exists). If kickoff is moved earlier/later before start, sync `closes_at` and audit log. |
| **Postponement & Rescheduling (`7 Days` Approved)** | Matches in Rwanda Premier League are frequently rescheduled across matchweeks (live verified: MW10 & MW2 moved to Dec 30–31). If postponed **before kickoff** and rescheduled within **`7 days`**, the market stays open/paused and follows the new kickoff; if rescheduled beyond `7 days` or indefinitely postponed, market settles **`VOID`**. |
| **Abandonment / Walkover / Forfeit (Officially Published Result)** | - **Abandoned mid-match:** Resolved on the **league's officially published result**; if no official ruling is issued by `latest_determination_at`, settle **`VOID`**.<br>- **Walkover / Administrative Forfeit (e.g., 3-0 awarded):** Resolved on the **league's (FERWAFA / RPL) officially published result** (`VOID` only if no official ruling is issued by `latest_determination_at`). |
| **Dispute & Revision Policy** | Score at final whistle stands; post-match disciplinary points deductions announced >24h after approval do **not** reverse settled single-match markets (only match-day/within-window official corrections apply). |
| **Required Evidence Artifacts** | Timestamped snapshot + `SHA-256` of `rwandapremierleague.rw` result/table page, SportScore/secondary JSON cross-check snapshot (`SHA-256`), and FERWAFA communiqué if forfeit/postponement occurred. |

### 2.2 Variant B: Season Champion (`RPL-SEASON-CHAMPION`) `[HELD PENDING FERWAFA CONFIRMATION]`

> **Hold Gate:** **Do NOT open live Season Champion markets** until FERWAFA officially confirms whether guest clubs competing in the 2026–27 table (`Al Hilal SC`, `Al Merrikh SC`) are eligible to be officially crowned Rwanda Premier League champion.

| Field | Specification |
|---|---|
| **Question Template (EN)** | Mutually exclusive event *"Who will win the `2026-27` Rwanda Premier League?"* (`APR FC`, `Rayon Sports`, `Other` / verified eligible clubs). |
| **Primary Source & Resolution** | Official FERWAFA / RPL final season standings and champion declaration after all 30 matchweeks and any pending FERWAFA disciplinary appeals within **14 days** of the final matchday (`latest_determination_at = final matchday + 30d`). |
| **Season Truncation / Cancellation** | If the league is halted mid-season and FERWAFA officially awards a champion, settle on that champion; if declared null and void, settle **`VOID`**. |

### 2.3 Recorded Owner Decisions — Rwanda Premier League
- **CONFIRMED (`2026-12-28`):** Single matches launch as **3-way mutually exclusive events** (`[Home] Win`, `Draw`, `[Away] Win`).
- **CONFIRMED:** Postponement tolerance = **`7 days`** (beyond 7 days -> `VOID`).
- **CONFIRMED:** Walkovers / administrative forfeits resolve on the **league's officially published result** (`VOID` if no ruling by `latest_determination_at`).
- **CONFIRMED HOLD:** **Do NOT open Season Champion markets** until FERWAFA confirms guest-club (`Al Hilal SC`, `Al Merrikh SC`) championship eligibility.

---

## 3. National Bank of Rwanda (BNR) — `[PLAY-MONEY ONLY UNTIL LEGAL SIGN-OFF]`

> **Activation & Mode Guard:** All BNR (and CPI) markets remain strictly **play-money only (`real_money_eligible = 0`)** until formal Rwandan legal sign-off (`[PENDING WITH OWNER]`), BNR Exchange Rate API approval (`[PENDING WITH OWNER]`), and direct browser verification of `bnr.rw`.

### 3.1 Verified Baseline & Discrepancy Context
- **CBR Discrepancy Resolved:** **8.75%** (Aug 26, 2026 MPC) -> **9.50%** (Nov 25, 2026 MPC). The **19.5%** figure seen in excerpts was **October 2026 headline Urban inflation**, NOT the Central Bank Rate.
- **Confirmed 2027 Early MPC Dates:** **23 February 2027** (`seed.py` corrected from `2027-02-10` to `2027-02-23 08:00 CAT`) and **25 May 2027**.

### 3.2 Draft Template A: MPC Central Bank Rate Decision (`BNR-MPC-CBR`)

| Field | Draft Specification |
|---|---|
| **Question Template (EN)** | **Approved Threshold Structure (`>9.50% / =9.50% / <9.50%`):** Mutually exclusive 3-outcome event *"What will BNR set the Central Bank Rate (CBR) to at its `[February 2027]` MPC decision?"* (`Above 9.50% (>9.50%)`, `Unchanged at 9.50% (=9.50%)`, `Below 9.50% (<9.50%)`). |
| **Exact Metric & Units** | **Central Bank Rate (CBR)** expressed in percent per annum to **2 decimal places** (e.g., `9.50%`, `25 bps = 0.25%`). Strictly exclude reserve requirement ratio (`7%`), repo rate, or interbank rate. |
| **Resolving Document** | Official BNR **Monetary Policy Committee (MPC) Press Release / Communiqué** published on `bnr.rw` (backed by Monetary Policy & Financial Stability Statement). |
| **Trading Halt & Close (`CAT`)** | **Close/Halt at `08:00 CAT` on the MPC meeting day** (`2027-02-23 08:00 CAT`), remaining closed until press release publication. |
| **Unscheduled / Emergency Meeting Policy** | Absolute level thresholds (`>9.50% / =9.50% / <9.50%`) remain unambiguous even if an inter-meeting CBR adjustment occurs. |
| **Revision & Void Policy** | Initial MPC communiqué stands; if the Q1 2027 MPC meeting is postponed beyond **+14 days** (`2027-03-09`) with no rate decision published by `latest_determination_at`, settle **`VOID`**. |

### 3.3 Draft Template B: Official Daily Exchange Rate (`BNR-FX-USD-RWF`)

| Field | Draft Specification |
|---|---|
| **Question Template (EN)** | *"Will BNR's official `USD/RWF` Average rate exceed `RWF [1,500.00]` on `[31 March 2027]`?"* |
| **Exact Column Definition** | BNR's official Exchange Rate Table **`Average` rate** (`RWF per 1 USD`), NOT `Buying` or `Selling`. |
| **Primary & Fallback Source** | **Primary:** Official BNR Exchange Rate API (`fxrates.bnr.rw`) once corporate credentials are approved, or direct authenticated browser capture of `bnr.rw` official Exchange Rate Table. **Never** use `AllRatesToday` npm package or commercial FX aggregators for settlement. |
| **Holiday / Non-Business-Day Rule (Approved)** | BNR publishes FX fixings on Kigali business days only. If target date falls on a weekend or Rwandan public holiday, resolve using the **prior published business-day `Average` rate**. |
| **Open / Close (`CAT`)** | Close at **`08:00 CAT` on `[Target Date]`** (or prior business day `17:00 CAT`) before BNR's daily rate publication. |

### 3.4 Recorded Decisions & Pending Owner Actions — BNR & Legal
- **CONFIRMED (`2026-12-28`):** CBR outcome thresholds standardized to **`>9.50% / =9.50% / <9.50%`**.
- **CONFIRMED:** FX non-business-day rule = **prior business day `Average` rate**.
- **CONFIRMED POLICY:** **All CPI and BNR markets remain play-money only (`real_money_eligible = 0`) until formal legal sign-off.**
- **PENDING WITH OWNER:** Submit corporate BNR Exchange Rate API application (Company Reg Cert + Legal Rep ID), complete browser verification of `bnr.rw` MPC press-release timing, and obtain formal Rwandan legal sign-off.


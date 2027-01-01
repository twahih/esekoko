# Part 2 — Live-Tested Source Feasibility & Legal/Regulatory Assessment

**Retrieval Window:** 28 December 2026, `21:03–21:08 UTC` (`23:03–23:08 CAT`, `Africa/Kigali`)  
**Method:** Direct read-only HTTP `GET` checks (`urllib.request`) from the workspace environment (`robots.txt` inspected first where accessible), supplemented by live web search (`search_web`) for Cloudflare/WAF-protected endpoints (`bnr.rw`), pricing/terms, and primary Rwandan statutes. **Zero** non-public endpoints were queried, **zero** authentication bypasses were attempted, and **zero** unverified claims are presented as facts.

---

## 1. Verdict Summary Matrix

| Family | Candidate Source | Verdict | Machine Access Tested (28 Dec 2026) | Key Reason |
|---|---|---|---|---|
| **NISR CPI** | `statistics.gov.rw` CPI page + HTML table + official PDFs | **`PRIMARY`** | `HTTP 200` (`robots.txt` + Nov 2026 HTML table + PDF `Last-Modified: 10 Dec 2026 07:55:56 GMT`) | Authoritative primary release, CC BY 4.0 license, clean HTML table + tri-lingual PDFs published on the 10th. |
| **NISR CPI** | `socioeconomic.statistics.gov.rw/cpi-data` | **`REJECT`** | `HTTP 200` JSON (`[]` without params; stops at `2025-12` `211.80`) | **11+ months stale** as of Dec 2026 and lacks Urban/Rural/Overall distinction (stores Overall CPI unlabeled). |
| **NISR CPI** | `devinfo.statistics.gov.rw` (DevInfo Data Query Service) | **`REJECT`** | `TimeoutError` on Home & `.asmx` | Server unreachable / timed out during live test. |
| **NISR CPI** | `sdmx.statistics.gov.rw` | **`REJECT`** | `502 Tunnel / unreachable` | Subdomain unreachable during live test. |
| **NISR CPI** | `microdata.statistics.gov.rw` (NADA catalog API) | **`REJECT`** (for CPI) | `HTTP 200` HTML; `/api/catalog/search` & `/api/v1/...` `404` | Hosts survey microdata/DDI metadata, not monthly CPI releases. |
| **NISR CPI** | `nso-rwanda.opendataforafrica.org` (e-GDDS NSDP) | **`REJECT`** (for automation) | `HTTP 403` (Cloudflare JS challenge) | Blocked to automated HTTP clients; usable only for manual browser cross-check. |
| **NISR CPI** | `data.gov.rw` | **`REJECT`** (for monthly CPI) | `HTTP 200` Next.js SSR HTML; `/api/3/action/package_list` `404` | Hosts Producer Price Index / older analytical datasets rather than monthly CPI settlement bulletins. |
| **BNR** | `bnr.rw` MPC Press Releases & Monetary Policy Statement | **`PRIMARY`** (manual / operator capture) | `HTTP 403` (Cloudflare/WAF to script; verified via search) | Only authoritative source for CBR decisions & MPC wording; WAF blocks unattended scraping. |
| **BNR FX** | Official BNR Exchange Rate API (`fxrates.bnr.rw` / e-correspondence) | **`PRIMARY`** (once approved) | `HTTP 403` (Cloudflare challenge on public root; application required) | Official BNR feed requires institutional application (Company Reg Cert + Legal Rep ID to Financial Markets Dept). |
| **BNR FX** | `bnr.rw` Daily Exchange Rate Table (Buying / Average / Selling) | **`FALLBACK`** (manual capture) | `HTTP 403` to script; verified via search | Human browser fallback until official Exchange Rate API credentials are granted. |
| **BNR FX** | `national-bank-of-rwanda-exchange-rate` (npm v1.3.33) / GitHub scrapers | **`REJECT`** (settlement) / **`CROSS-CHECK`** only | `HTTP 200` npm metadata verified | Unofficial third-party mirror/wrapper (`AllRatesToday`); must never settle financial/FX markets. |
| **RPL** | `rwandapremierleague.rw` (`/info/fixtures`, `/stats-table.php`) | **`PRIMARY`** | `HTTP 200` (`robots.txt` `Allow: /` + live Dec 28 score & Dec 30–Jan 10 fixtures) | Official competition site; includes rescheduled MW10/MW2/MW4 fixtures absent from SportScore. |
| **RPL** | SportScore (`sportscore.com`, `rwandan-national-league`) | **`CROSS-CHECK` / `SECONDARY`** | `HTTP 200` (`standings` + Dec 26–28 fixtures/detail; Dec 30–31 returned `count: 0`) | Matches Dec 26–28 scores & standings, **but missed Dec 30–31 rescheduled fixtures** and has no SLA/commercial licence. |
| **RPL** | API-Football / API-Sports (`v3.football.api-sports.io`) | **`FALLBACK` / `CROSS-CHECK`** | `HTTP 403` `"Missing application key"` (endpoint live) | Covers Rwanda National Soccer League; $0 (100 req/day) / ~$19 Pro; 10–60s lower-tier latency; no raw reselling. |
| **RPL** | GOAL API, Stadiro, Football Soccer API (RapidAPI) | **`REJECT`** (unverified / opaque) | GOAL `HTTP 200` landing; Stadiro loading shell `noindex` | No verifiable settlement-grade Rwanda test without paid accounts; Stadiro is not an open B2B API doc portal. |
| **Macro** | World Bank Indicators API v2 (`FP.CPI.TOTL.ZG` / `FP.CPI.TOTL`) | **`CROSS-CHECK`** | `HTTP 200` JSON (`2025: 5.913%`, updated `2026-12-16`) | Annual lag (`2025` latest as of Dec 2026); CC BY 4.0. Useful context, cannot settle monthly CPI. |
| **Macro** | IMF DataMapper & SDMX 3.0 (`api.imf.org/external/sdmx/3.0`) | **`REJECT`** | DataMapper `403`; SDMX `CPI` `RWA...M` returned `200` with `0` series | Unpopulated or key-gated for Rwanda monthly CPI; historical context only. |

---

## 2. Detailed Source Testing & Evidence

### 2.1 NISR Consumer Price Index (CPI)

#### A. `statistics.gov.rw` CPI Publication Pages & PDFs (`PRIMARY`)
- **`robots.txt` Check (`2026-12-28T21:04:17Z`):** `HTTP 200 OK` (`https://statistics.gov.rw/robots.txt`). Standard Drupal 10 `robots.txt` allowing public pages and publications (`Disallow` covers `/core/`, `/profiles/`, composer READMEs, admin paths).
- **Terms & Licence (`2026-12-28T21:06:53Z`):** `https://statistics.gov.rw/terms-use` explicitly states NISR releases data and analysis under **Creative Commons Attribution 4.0 International (CC BY 4.0)** under Law N° 53bis/2013, permitting commercial adaptation/redistribution provided integrity is preserved and **“National Institute of Statistics of Rwanda”** is attributed. (Logos/third-party trademarks remain excluded.)
- **Live Publication Sample (`2026-12-28T21:04:17Z`):**
  - **HTML Page (`HTTP 200`):** `https://statistics.gov.rw/statistical-publications/price-indices-cpi-ppi/consumer-price-index-cpi-november-2026`
  - **Official PDFs Linked on Page:**
    - English (`1,634,120 bytes`, `Last-Modified: Thu, 10 Dec 2026 07:55:56 GMT` -> `09:55:56 CAT`): `https://statistics.gov.rw/sites/default/files/documents/2026-12/NOVEMBER%202026%20CPI%20Report%20English.pdf`
    - Kinyarwanda & French PDFs also published in the same directory.
  - **Embedded HTML Data Table Observed Live (`February 2014 = 100`):**

| Period | Urban CPI | Rural CPI | Rwanda CPI (Overall) |
|---|---|---|---|
| `25-Nov` | `193.7` | `225.1` | `212.9` |
| `25-Dec` | `193.7` | `223.0` | `211.8` |
| `26-Jan` | `196.3` | `223.3` | `213.1` |
| `26-Aug` | `217.8` | `256.6` | `241.4` |
| `26-Sep` | `223.7` | `273.2` | `253.3` |
| `26-Oct` | `231.0` | `296.5` | `269.7` |
| `26-Nov` | `235.4` | `312.1` | `280.4` |

  - **Published November 2026 Headline Rates:**
    - **Urban CPI (Monetary Policy Headline):** **+21.5% YoY** (up from **+19.5%** in October 2026), **+1.9% MoM**, **13.7%** annual average. *(Math check: `235.4 / 193.7 - 1 = 21.528%` -> `21.5%` rounded to 1 decimal.)*
    - **Rural CPI:** **+38.7% YoY**, **+5.3% MoM**.
    - **Overall Rwanda CPI:** **+31.7% YoY**, **+4.0% MoM**.
    - Sub-index noted in body text: `Food and non-alcoholic beverages` `+35% YoY` / `+4.3% MoM`.
- **Cadence & Latency:** Scheduled on the **10th of each month** per NISR's Advance Release Calendar (verified by `Last-Modified: Thu, 10 Dec 2026 07:55:56 GMT` = `09:55 CAT`).

#### B. NISR Secondary Portals & `data.gov.rw` (Tested `2026-12-28T21:04–21:07Z`)
- **`socioeconomic.statistics.gov.rw/cpi-data` (`REJECT`):** Returns `HTTP 200` `application/json`, `[]` without query params; with `?start_quarter=2025-01&end_quarter=2026-12` returns 12 rows ending at `2025-12` (`value: "211.80"`, which matches **Overall Rwanda CPI**, unlabeled). 11+ months stale -> unsafe for trading/settlement.
- **`devinfo.statistics.gov.rw` (`REJECT`):** Linked from `statistics.gov.rw/data-portals-e-gddssdds`, both `Home.aspx` and `DataQueryService.asmx` timed out.
- **`sdmx.statistics.gov.rw` (`REJECT`):** Failed with `502 Tunnel connection failed`.
- **`microdata.statistics.gov.rw` (`REJECT` for CPI):** Legacy NADA microdata catalog (`HTTP 200` HTML); REST catalog endpoints (`/index.php/api/catalog/search`, `/index.php/api/v1/...`, `/index.php/api/tables`) returned `HTTP 404`.
- **`nso-rwanda.opendataforafrica.org` / e-GDDS (`REJECT` for automation):** Protected by Cloudflare managed JS challenge (`HTTP 403`).
- **`data.gov.rw` (`REJECT` for monthly CPI):** Next.js SSR application (`HTTP 200` HTML on `/` and `/datasets`); CKAN `/api/3/action/package_list` returned `HTTP 404`. Hosts Producer Price Index (PPI) and analytical datasets rather than the monthly CPI release.
- **Note on `www.statistics.gov.rw`:** Using `www.` fails TLS hostname verification (`certificate is not valid for 'www.statistics.gov.rw'`); always use canonical `https://statistics.gov.rw/`.

---

### 2.2 National Bank of Rwanda (BNR) & CBR Discrepancy Resolution

#### A. Resolution of the `19.5%` vs `8.75%` Central Bank Rate Discrepancy
- **Verified Finding:** **19.5% was NOT the Central Bank Rate.** It was **Rwanda's October 2026 Urban YoY headline inflation rate** (`19.5%`), displayed on BNR's homepage key-indicators widget next to the CBR.
- **Verified 2026 CBR Trajectory (from BNR MPC announcements):**
  - **26 August 2026 MPC:** BNR raised the **Central Bank Rate (CBR)** by `+50 bps` from `8.25%` to **`8.75%`**.
  - **25 November 2026 MPC:** BNR raised the **Central Bank Rate (CBR)** by `+75 bps` from `8.75%` to **`9.50%`** (citing October 2026 inflation reaching `19.5%`) and lifted the bank reserve requirement ratio from `5%` to `7%`.
- **Verified 2027 MPC Calendar Dates (BNR calendar):**
  - **23 February 2027** (MPC meeting; Financial Stability Committee Feb 21, 2027). *(MPC press releases are typically issued the following day / post-meeting briefing — verify exact release timestamp directly in browser.)*
  - **25 May 2027** (MPC meeting; Financial Stability Committee May 23, 2027).
- **Seed Bug Identified:** `app/seed.py:28` closes the Q1 2027 BNR rate market on `2027-02-10`, two weeks before the `2027-02-23` MPC meeting.

#### B. BNR Access & Exchange Rate API (`2026-12-28T21:03–21:06Z`)
- **`https://www.bnr.rw/` & `https://fxrates.bnr.rw/`:** Both returned `HTTP 403` (Cloudflare `"Just a moment..."` JS/bot challenge) to automated Python HTTP fetchers, including `robots.txt`.
- **Official BNR Exchange Rate API:** Documented by BNR under Financial Markets Department; requires formal electronic application via **BNR E-Correspondence Portal** attaching **Company Registration Certificate** and **Legal Representative ID**. Pricing/SLA/terms beyond application docs could not be fetched directly due to Cloudflare `403`.
- **Daily Exchange Rate Table:** Publishes **Buying**, **Average**, and **Selling** rates (USD, EUR, GBP, KES, UGX, etc. per 1 foreign unit in RWF). Any BNR FX market MUST specify **Average** (or exact column) and public-holiday/weekend fallback.
- **Unofficial Mirrors (`national-bank-of-rwanda-exchange-rate` npm `v1.3.33`, `AllRates-Today`):** Package metadata verified on `registry.npmjs.org` (`2026-12-28T21:05:17Z`, 28 KB unpacked). Reproduces rates back to 2012, but is third-party / unofficial -> **REJECT** for market settlement (`CROSS-CHECK` at most).

---

### 2.3 Rwanda Premier League (RPL) & Football Data APIs

#### A. `rwandapremierleague.rw` (`PRIMARY`)
- **`robots.txt` (`2026-12-28T21:04:17Z`):** `HTTP 200 OK` (`text/plain`): `Allow: /` with explicit disallows for `/admins/`, `/includes/`, `/uploads/temp/`, `/proxy.php`, `/conn*.php`, `/*?*sort=`, `/*?*page=`. Points to `sitemap.xml` and `news-sitemap.xml`.
- **Live Data Sample (`2026-12-28T21:04–21:05Z`):**
  - `/stats-table.php` (`HTTP 200`): `Matchweek 15` standings (`1. RAYON SPORTS 15P 10W 3D 2L 23-9 (+14) 33 PTS`; `2. APR FC 13P 10W 2D 1L 30-13 (+17) 32 PTS`; plus `Al Merrikh SC` 15P 24 pts, `Al Hilal SC`, etc.) and live header ticker `MUSANZE FC 1-1 BUGESERA FC • Today`.
  - `/info/fixtures` (`HTTP 200`): Clearly surfaces **rescheduled fixtures** across matchweeks:
    - `WEDNESDAY 30 DECEMBER — RESCHEDULED MW 10: Al Hilal SC 15:00 AMAGAJU FC`
    - `THURSDAY 31 DECEMBER — RESCHEDULED MW 2: BUGESERA FC 15:00 APR FC`
    - `TUESDAY 5 JANUARY — RESCHEDULED MW 4: Al Hilal SC 18:00 APR FC`
    - Plus `MATCHWEEK 16` games Jan 8–10, 2027 (and CSV/PDF fixture export UI).
- **Legal/Terms Check:** `/info/fixtures` contained no explicit API docs or commercial licensing terms footer; FERWAFA (`ferwafa.rw`) governs competition disciplinary rulings/forfeits. Commercial rights for automated reuse remain unverified until confirmed with RPL/FERWAFA.

#### B. SportScore (`sportscore.com`, `CROSS-CHECK` / `SECONDARY` Draft Feed)
- **`robots.txt` (`2026-12-28T21:04:00Z`):** `HTTP 200 OK`. Noticeably includes `OAI-SearchBot` (`Disallow: /api/`) and `ChatGPT-User` (`Allow: /api/v1/`).
- **Rwanda Premier League Coverage Verified Live (`2026-12-28T21:04–21:05Z`):**
  - `standings/?sport=football&slug=rwanda-premier-league` (`HTTP 200`, `Cache-Control: max-age=300`): Auto-resolves to `"competition": "Rwandan National League"`, `"competition_slug": "rwandan-national-league"`, group `"2026/2027"`, matching official RPL top-2 standings identically (`Rayon Sports FC` 15P 33 pts; `APR FC` 13P 32 pts).
  - `fixtures/?sport=football&date=2026-12-26&competition=rwandan-national-league` -> **4 matches** (`Mukura Victory Sports 1-2 APR FC`, `finished`).
  - `fixtures/?sport=football&date=2026-12-27&competition=rwandan-national-league` -> **4 matches** (`Amagaju 1-4 Rayon Sports FC`, `finished`).
  - `fixtures/?sport=football&date=2026-12-28&competition=rwandan-national-league` -> **1 match** (`Musanze FC 1-1 Bugesera`, `finished`, `status_text: "Finished"`) — **matches `rwandapremierleague.rw` same day!**
  - `match/?sport=football&slug=bugesera-vs-musanze-fc` -> `HTTP 200` (`Cache-Control: max-age=30`).
- **Critical Discrepancy / Limitation Observed:**
  - `fixtures` for **`2026-12-30`** and **`2026-12-31`** returned **`count: 0, matches: []`** on 28 December 2026, missing both official rescheduled fixtures (`Al Hilal SC vs Amagaju FC` on Dec 30 and `Bugesera FC vs APR FC` on Dec 31)!
  - **Team Naming & Licence Risk:** SportScore uses `"Bugesera"` vs `"BUGESERA FC"`, `"Rwandan National League"` vs `"Rwanda Premier League"`, requires visible `"Powered by SportScore"` attribution, and carries **no contractual SLA or commercial settlement/betting license** (~10k req/24h per IP unauthenticated edge cache). Thus SportScore is ideal as a **cross-check & match-draft feed**, NOT a standalone primary schedule or settlement oracle.

#### C. Other Football APIs Evaluated
- **API-Football / API-Sports (`v3.football.api-sports.io`):** Live endpoint check returned `HTTP 403` (`"Missing application key"`). Covers Rwanda National Soccer League; pricing verified via docs/search: **Free `$0`** (`100 req/day`, `10 req/min`), **Pro `~$19/mo`** (`7,500 req/day`, `300 req/min`), **Ultra `~$26/mo`**, **Mega `~$36/mo`**. ToS permits app display/caching, prohibits raw API reselling, and warns lower-tier leagues carry `10–60s` latency and "as-is" data guarantees. **Could not verify** live 2026-27 Rwanda rescheduled-fixture accuracy without registering an API key -> **`FALLBACK` / `CROSS-CHECK`** pending free-tier key test.
- **GOAL API (`goal-api.com`):** Landing page `HTTP 200` Next.js site; lists Rwanda Premier League + Free tier + paid from `~$19/mo`. **Could not verify** live Rwanda payloads, rate headers, or settlement terms without account registration -> **`REJECT`** until free-key test.
- **Stadiro (`stadiro.com`):** Returned `HTTP 200` client loading screen (`meta name="robots" content="noindex,nofollow"`). Appears as a live-score consumer portal rather than a verifiable self-serve API -> **`REJECT`**.
- **Football Soccer API (RapidAPI):** Third-party RapidAPI micro-APIs vary by maintainer, lack official Rwanda coverage guarantees or SLAs -> **`REJECT`**.

---

### 2.4 Wider Macro Background APIs (World Bank & IMF)

- **World Bank API v2 (`CROSS-CHECK` only):**
  - Live tested (`2026-12-28T21:06:40Z`): `https://api.worldbank.org/v2/country/RWA/indicator/FP.CPI.TOTL.ZG?format=json&per_page=5` -> `HTTP 200`, `lastupdated: "2026-12-16"`, latest datapoint **`2025`: `5.913%`** (`2024`: `1.770%`, `2023`: `19.790%`).
  - Free, keyless, CC BY 4.0, **annual-only (12–23 month lag)** -> useful only for historical sanity context.
- **IMF DataMapper & SDMX 3.0 (`REJECT` for monthly CPI):**
  - `imf.org/external/datamapper/api/v1/PCPIPCH/RWA` returned `HTTP 403`.
  - `api.imf.org/external/sdmx/3.0/data/dataflow/IMF.STA/CPI/+/RWA...M` returned `HTTP 200` with **`Series count: 0`** (unpopulated / key-gated via APIM subscription). Also `dataservices.imf.org` timed out (`502`). Not usable for monthly settlement.

---

## 3. Legal, Regulatory & Play-Money Dependency Assessment

### 3.1 Primary Rwandan Legal & Regulatory Findings

| Instrument / Authority | Verified Provisions & Implications for Esekoko |
|---|---|
| **Law N° 58/2011 of 31/12/2011** (Governing Gaming Activities) + **PM Order N° 028/03 of June 2024** + **Oct 2024 National Gambling Policy** | **Regulator:** **RDB / National Lottery & Gambling Commission (NLGC)**. **Art. 1** defines "gaming" as playing for *money, property, checks, credit, or any representative of value*. **Categories A–E** license National Lottery, Casinos, Gaming Machines, **Sportsbooks/Sports Betting (Cat D)**, and Internet Gaming (Cat E). **Art. 27** forbids offering/promoting unlicensed betting or interactive prediction platforms in Rwanda. **2024 Policy** shifted to needs-based competitive licensing + centralized monitoring; **Law N° 014/2025** imposes **40% GGR tax** and **25% player winnings withholding tax**. **Implication:** *(1)* Pure **play-money** (no deposit, no cash-out, no transferable value) generally sits outside Art. 1 commercial gaming, **but** any hybrid prize/cash conversion triggers licensing. *(2)* Even with a **Sportsbook licence**, **non-sports event markets (NISR CPI, BNR policy rates, FX)** fall outside Category D sports betting and may trigger **CMA / BNR** financial-instrument/derivatives scrutiny -> **Formal Rwandan legal counsel opinion required before switching `ISOKO_MODE=real`.** |
| **Law N° 058/2021** (Protection of Personal Data & Privacy) | **Regulator:** **NCSA Data Protection & Privacy Office**. Requires controller/processor registration, lawful basis even for public personal data, strict data-localization / cross-border transfer authorization, and **48-hour breach notification**. **Scraping compliance:** Never collect or store user/athlete/official PII when archiving public statistics or match results; retain only impersonal institutional statistics/scores. |
| **Law N° 055/2024** (Intellectual Property, repealing Law N° 31/2009) & Site ToS / `robots.txt` | Protects original database compilations and site content. **NISR (`statistics.gov.rw`)** explicitly grants **CC BY 4.0** (commercial reuse OK with attribution). **RPL** (`allow: /`) and **SportScore** (`"Powered by SportScore"` attribution) do **not** publish commercial betting/exchange settlement licenses. Never scrape `bnr.rw` through Cloudflare (`HTTP 403`) — apply formally for BNR's Exchange Rate API. |

### 3.2 Play-Money vs Real-Money Code & UI Dependency Inventory

If real-money operations or sportsbook-only segmentation are required later, these exact touchpoints in the repository control the boundary:

| Layer | File & Symbol / Gate | Current Behavior | Impact / Requirement |
|---|---|---|---|
| **Backend Mode & Startup Gate** | `app/config.py:12,57-88` (`ISOKO_MODE`, `Settings.validate()`) | Defaults to `"play"`. `"real"` blocks startup unless `LICENCE_REFERENCE`, live `momo` in `RWF`, `ID_PEPPER >= 32`, `CONNECTOR_SECRET_KEY >= 32`, `COOKIE_SECURE=1`, `CSRF_REQUIRED=1` are set; forces `kyc_auto_approve=0`, `signup_bonus=0`. | Must add **per-category / per-market `real_money_eligible` gate** if sportsbook license excludes macro/BNR markets. |
| **Database Mode Lock** | `app/db.py:419,447-451` (`meta.mode`) | Refuses to open a `"play"` database in `"real"` mode so play balances can never become real cash. | Keep invariant untouched; add migration for legal-jurisdiction/mode metadata if needed. |
| **Trading Engine & Fees** | `app/engine.py:20` (`PAYOUT = 100`), `app/config.py:23` (`FEE_PER_CONTRACT`), `app/main.py:4345-4355` | Integer RWF collateral math (`0` or `1` RWF fee); `publish_nba_markets` & `auto_publish_nba_market` restrict liquidity maker bot to `mode == "play"`. | Real-money requires GGR / 25% withholding-tax ledger accounting before launch (NOT present today). |
| **Payment Rails** | `app/payments.py`, `app/connectors.py:37-69`, `app/config.py:35-53` | Only `payment_fake` is `"verified"`; MTN MoMo/Airtel/Bank/Card lack live OpCo production verification and async webhook reconciliation. | Blocked in `real` mode until verified against live provider credentials & tax rules. |
| **Frontend Feature Flags** | `frontend/src/api/config/featureFlags.ts:27,51`, `apiConfig.ts:29,100` | Type-locked `realMoneyEnabled: false` and `playMoneyOnly: true`. | Prevents accidental UI real-money exposure regardless of env vars. |
| **Frontend Copy & Modals** | `frontend/src/i18n.ts:507,619,815,1123` (`deposit.playMoney`, `legal.termsBody`), `DepositModal.tsx:271`, `LegalView.tsx` | Explicitly labels balances `"Play money"` / `"Amafaranga yo kwitoza"` / `"Argent fictif"` and draft play-money terms with zero cash redemption. | Protects free-to-play status today; must be rewritten with NLGC licence number, tax disclosures, and category restrictions before real-money launch. |

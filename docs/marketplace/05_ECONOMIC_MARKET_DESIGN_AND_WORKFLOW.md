# 05 — Flexible Economic Market Design & Scheduling Workflow

## 1. Current Limitations Addressed

Previously, creating Economic markets in Control Centre had two brittle paths:
1. Triggering `create-market` from an already-ingested past observation in `Sources → Imported data` (blocking future markets for unpublished CPI months, MPC meetings, or FX periods).
2. Typing everything from scratch into raw `CreateMarketView`, where operators had to manually format `series_code`, `period`, NISR/BNR settlement clauses, and easily conflated the **reporting period** with the **publication date** and **trading close time**.

---

## 2. Supported Economic Indicators & Schedules

| Indicator Key | `series_code` | Official Source | Cadence & Period Format | Typical Release Lag & Close Rule |
|---|---|---|---|---|
| **NISR Urban CPI (YoY %)** | `RWA.CPI.URBAN.YOY` | `NISR Consumer Price Index (Urban YoY)` (`statistics.gov.rw`) | Monthly (`YYYY-MM`, e.g. `2027-01`) | Published ~10th of the following month (`YYYY-(MM+1)-10`). Market closes **before** the official release time (e.g. release day `08:00 Africa/Kigali`). |
| **NISR Urban CPI (MoM %)** | `RWA.CPI.URBAN.MOM` | `NISR Consumer Price Index (Urban MoM)` (`statistics.gov.rw`) | Monthly (`YYYY-MM`) | Same NISR monthly release schedule as Urban CPI YoY. |
| **BNR Central Bank Rate (CBR)** | `RWA.MACRO.BNR.CBR` | `BNR Monetary Policy Committee (bnr.rw)` | Quarterly / MPC Meeting (`YYYY-Q1`, `YYYY-MM`, or `YYYY-MM-DD`) | Announced after MPC meeting (`14:00 Africa/Kigali`). Market **halts before the communiqué release** (`mpc_halt_timestamp`). Precision: 2 decimals (`% p.a.`, e.g., `6.50%` or `Hike / Hold / Cut`). |
| **BNR Official Average USD/RWF** | `RWA.FX.USD.RWF.AVG` | `BNR Official Exchange Rate (Average USD/RWF)` (`bnr.rw`) | Daily business day (`YYYY-MM-DD`) or Monthly end/avg (`YYYY-MM`) | Daily rate fixed by BNR; weekends/public holidays carry forward `prior_business_day`. Must exclude Buying/Selling & unofficial mirror sites. |
| **World Bank Annual CPI** *(Reference / Optional Long-Horizon)* | `RWA.WB.CPI.YOY` | `World Bank WDI (FP.CPI.TOTL.ZG)` | Annual (`YYYY`) | Annual series (`~mid-following year`). Marked clearly as slow-cadence / reference-only unless explicitly scheduled for year-end publication. |

---

## 3. Clean Separation of Dates (Core Domain Improvement)

Operators explicitly inspect and adjust three distinct timestamps per scheduled Economic event:
1. **Reporting Period (`period`)**: The economic period being measured (e.g., `"2027-01"` for January 2027 CPI, or `"2027-02-15"` for Q1 MPC meeting).
2. **Market Closes At (`closes_at`)**: Cutoff timestamp when trading halts **prior** to official publication (default: 1 hour before `expected_publication_at` — strictly `< expected_publication_at`).
3. **Expected Official Publication (`expected_publication_at`)**: Scheduled NISR/BNR release date & time, displayed prominently on the public **Timeline and Payout** stepper (`latest_determination_at = expected_publication_at + 48h`).

Smart defaults calculate all three automatically from the selected `period` (or custom MPC meeting date), while still letting operators adjust `closes_at` and `expected_publication_at` freely and rejecting invalid ordering (`closes_at >= expected_publication_at` warns/blocks unless explicitly overridden, and `closes_at <= open_at` is blocked).

---

## 4. Flexible Contract Modes (Single Threshold vs Bucket Group vs MPC Decision)

Operators can author an Economic Event using three clean structures:
1. **Single Threshold Contract**:
   - Example: *"Will Rwanda Urban CPI YoY for 2027-01 exceed 5.5%?"*
   - Link: `(series_code='RWA.CPI.URBAN.YOY', period='2027-01', comparison='gt', threshold_value=5.5)`.
2. **Mutually Exclusive Bucket Event Group (Kalshi Style)**:
   - Example: Event *"Rwanda Urban CPI YoY — 2027-01"* containing mutually exclusive child contracts:
     - `Below 5.0%` (`comparison='lt'`, `threshold_value=5.0`)
     - `5.0% – 6.0%` (`comparison='between'`, `threshold_value=5.0`, `upper_threshold_value=6.0`)
     - `Above 6.0%` (`comparison='gt'`, `threshold_value=6.0`)
   - Auto-validates monotonic bounds with no unaddressed ambiguity in rules (`first-published official reading governs settlement`).
3. **Threshold Ladder (Cumulative Over/Under)** or **BNR MPC Hike / Hold / Cut Presets**:
   - Given current baseline rate (if present in `observations`, shown as *reference context only — never fabricated if missing*), automatically proposes `< baseline` (Cut), `= baseline` (Hold), `> baseline` (Hike) or numeric rate thresholds (`6.25%`, `6.50%`, `6.75%`).

---

## 5. Honest Data & Duplicate Prevention

- **Latest Verified Context**: When querying Control Centre Economic capabilities (`GET /api/admin/v2/economics/capabilities`), backend surfaces the latest *actually stored* observation per series (with period & timestamp) if one exists, or `"No ingested baseline yet"` if none exists—zero placeholder/fabricated prints.
- **Deduplication**: Backend generates canonical event key `econ:{series_code}:{period}` (or attaches to an existing matching Event Group) and checks `market_links` so duplicate threshold/bucket definitions for the same `(series_code, period, comparison, threshold_value, upper_threshold_value)` are blocked cleanly with clickable references to existing markets.
- **Rule-Match Readiness**: Because every scheduled contract writes complete `market_links` (`entity_type='observation'`, `series_code`, `period`, `comparison`, `threshold_value`, `upper_threshold_value`, `release_type`), when the real release is later ingested via `Sources → NISR CPI / BNR FX / BNR CBR`, the existing `rule_match_status` resolver automatically pairs it as **`matched`** ready for two-admin resolution review.

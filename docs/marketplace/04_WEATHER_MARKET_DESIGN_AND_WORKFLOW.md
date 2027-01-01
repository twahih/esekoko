# 04 — Flexible Weather Market Design & Scheduling Workflow

## 1. Current Limitations Addressed

Currently (`app/sources/open_meteo.py` + `SourcesWorkspace.tsx`):
- Only Kigali (`-1.9441, 30.0619`) is supported, hardcoded to `forecast_days=7` (`precipitation_sum` aggregate).
- Operators cannot schedule weather contracts for arbitrary dates across the year (Today, Tomorrow, This Week, Next Month, Specific Future Date, or Custom Range).
- Operators cannot preview live Open-Meteo forecasts during creation, nor create draft/open threshold groups without first manually ingesting a dummy observation.

---

## 2. Supported Locations, Variables & Units

Grounded strictly in verified Open-Meteo Rwanda coordinates and documented `series_code` conventions:

| Location Key | Display Name | Latitude | Longitude | Supported Variables |
|---|---|---|---|---|
| `kigali` | Kigali (Kanombe / Kigali Station) | `-1.9441` | `30.0619` | Rain (`mm`), Max Temp (`°C`), Min Temp (`°C`), Max Wind (`km/h`) |
| `huye` | Huye (Southern Province) | `-2.5967` | `29.7394` | Rain (`mm`), Max Temp (`°C`), Min Temp (`°C`), Max Wind (`km/h`) |
| `musanze` | Musanze (Northern Province) | `-1.4998` | `29.6350` | Rain (`mm`), Max Temp (`°C`), Min Temp (`°C`), Max Wind (`km/h`) |
| `rubavu` | Rubavu (Western Province) | `-1.6761` | `29.2600` | Rain (`mm`), Max Temp (`°C`), Min Temp (`°C`), Max Wind (`km/h`) |
| `nyagatare` | Nyagatare (Eastern Province) | `-1.2981` | `30.3267` | Rain (`mm`), Max Temp (`°C`), Min Temp (`°C`), Max Wind (`km/h`) |
| `rusizi` | Rusizi (Southwest) | `-2.4846` | `28.9075` | Rain (`mm`), Max Temp (`°C`), Min Temp (`°C`), Max Wind (`km/h`) |

**Series Code Convention**:
- Kigali preserves exact backward compatibility with existing linked observations/contracts:
  - `RWA.WEATHER.KIGALI.RAIN.MM` (total `precipitation_sum` over window)
  - `RWA.WEATHER.KIGALI.TMAX.C` (peak or daily `temperature_2m_max`)
  - `RWA.WEATHER.KIGALI.TMIN.C` (minimum `temperature_2m_min`)
  - `RWA.WEATHER.KIGALI.WIND.KMH` (peak `wind_speed_10m_max`)
- Other stations map deterministically: `RWA.WEATHER.<LOC_UPPER>.<METRIC>.<UNIT>` (e.g. `RWA.WEATHER.MUSANZE.RAIN.MM`).

---

## 3. Date Horizon Policy (Strict Truthfulness — No Fabricated Forecasts)

Open-Meteo's `/v1/forecast` API only publishes NWP model forecasts up to **16 days ahead** (`today` to `today + 15/16 days` in `Africa/Kigali`). Beyond that horizon, Open-Meteo `/v1/forecast` returns HTTP 400 or null/absent future days, while `archive-api.open-meteo.com/v1/archive` serves settled historical ERA5/station observations once dates have passed.

Therefore, every Weather scheduling request explicitly computes `window_kind`:
1. **`forecast_window` (`end_date <= today + 16d` and `end_date >= today`)**:
   - Control Centre can optionally fetch **live Open-Meteo daily forecast** for that exact date window (`start_date`..`end_date`, `timezone=Africa/Kigali`) as an informational baseline preview while authoring thresholds (clearly labeled *"Live Open-Meteo Forecast Reference — non-binding until post-window observation settles"*).
2. **`scheduled_outlook` (`end_date > today + 16d`, up to 366 days ahead within the year)**:
   - Markets **can be scheduled and created legitimately today** for next month, next season, or any custom window in the year!
   - Backend sets `metadata.data_horizon = 'scheduled_post_16d'`, `forecast_available = False` — **never synthesizing fake forecast mm/°C readings**. Trading prices form purely from participant orderflow until the date enters the 16-day forecast window and settles via `archive-api.open-meteo.com` / Meteo Rwanda after close.
3. **`historical_observation` (`end_date < today`)**:
   - Allowed only for creating already-ended/backtest or late-settlement records against `archive-api.open-meteo.com`, clearly flagged as closed/settling (`can_open = False` unless explicitly overridden).

---

## 4. Scheduling Presets & Period Semantics

Operators can choose any of 6 intuitive date-selection presets in Control Centre:
1. **Today**: `[today_kigali, today_kigali]` → closes `today 23:59 Africa/Kigali` (or `closes_at` override).
2. **Tomorrow**: `[today + 1d, today + 1d]`.
3. **Specific Future Date**: `[YYYY-MM-DD, YYYY-MM-DD]`.
4. **Next 7 Days / Rolling Week**: `[start, start + 6d]` (7-day cumulative rain or peak temp).
5. **Calendar Month**: `[YYYY-MM-01, month_end]` (e.g., `2027-01` monthly rainfall accumulation).
6. **Custom Date Range**: `[start_date, end_date]` (validated `1 <= span <= 366` days).

**Period Identifier**:
- Single day: `YYYY-MM-DD` (e.g., `2027-01-15`)
- Calendar month (full month `01` to last day): `YYYY-MM` (e.g., `2027-02`)
- Custom/weekly span: `YYYY-MM-DD..YYYY-MM-DD`

**Schedule Timestamps Separation**:
- `open_at`: when trading starts (default: now or `max(now, window_start - 30d)`).
- `closes_at`: when trading halts (default: end of target date/window in `Africa/Kigali` `23:59:59`, or before event occurrence; configurable).
- `expected_publication_at`: `window_end + 6 hours` (time for Open-Meteo archive & Meteo Rwanda daily consolidation).
- `latest_determination_at`: `expected_publication_at + 48 hours`.

---

## 5. Threshold / Bucket Creation & Duplicate Prevention

- Supports both:
  - **Cumulative Threshold Ladder** (e.g., `>= 10 mm`, `>= 25 mm`, `>= 50 mm` under one Event Group `"Kigali Rainfall — Feb 2027"`), or
  - **Mutually Exclusive Range Buckets** (e.g., `< 15 mm`, `15–30 mm`, `> 30 mm`), or
  - **Single Binary Threshold**.
- **Duplicate Prevention**: Before inserting, backend checks existing active/draft `market_links` for matching `(series_code, period, comparison, threshold_value, COALESCE(upper_threshold_value, -999999))`. Duplicates return explicit structured conflict/skip feedback (`already_exists` with existing `market_id` & `event_id`) rather than silently spawning clone markets.
- **Draft vs Publish**: Always creates **`draft`** by default; `open` only allowed if operator explicitly requests publish AND schedule is valid (`closes_at > now`, non-historical, rules/translations complete).

---

## 6. Verification & Settlement Rules

- Every generated market receives deterministic trilingual (`en` / `rw` / `fr`) rules specifying:
  - Exact station name & lat/lon coordinates (`Africa/Kigali` timezone).
  - Exact Open-Meteo variable & aggregation (`SUM(precipitation_sum)`, `MAX(temperature_2m_max)`, `MIN(temperature_2m_min)`, `MAX(wind_speed_10m_max)`).
  - Verification source (`Open-Meteo ERA5 / Archive & Meteo Rwanda`).
  - Handling of post-window archive confirmation and missing-day delays.
- Resolving the observation (`open_meteo.py` upgraded to accept explicit `station_key`, `variable`, `start_date`, `end_date`, selecting `/v1/forecast` or `archive-api.open-meteo.com/v1/archive`) continues to map cleanly through `market_links.series_code` + `market_links.period` into existing two-admin settlement workflows.

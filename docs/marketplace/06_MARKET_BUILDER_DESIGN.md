# 06 — Control Centre Unified Market Builder Design

## 1. Design Objectives

Replace the fragmented manual `CreateMarketView` and source-specific modals with one cohesive, structured **Market Builder** (`Markets → Create market`, plus contextual launchers from `Events`, `Templates`, and `Data Sources → Imported data`) that handles every eSokoko market type reliably while guaranteeing what operators configure matches what traders see on the Public Marketplace.

---

## 2. Four Seamless Entry Points

1. **Entry A — From Existing Event / Fixture** (`?mode=fixture&kind=fixture&id=<game_id>` or `?mode=event&event_id=<id>`):
   - Preloads NBA / RPL fixture or existing Event Group metadata (`home`, `away`, kickoff, competition, `external_ref`).
   - Allows selecting/adding templates (`nba_moneyline_2way`, `football_3way_90m`, or custom secondary contract under the same Event) without spawning duplicate unlinked markets.
2. **Entry B — Weather & Economic Scheduler** (`?category=Weather+%26+farming` or `Economy` / `Finance`):
   - **Weather**: Station selector (Kigali, Huye, Musanze, Rubavu, Nyagatare, Rusizi), Variable (`Rain mm`, `Max Temp °C`, `Min Temp °C`, `Wind km/h`), Date Preset (`Today`, `Tomorrow`, `Specific Date`, `Next 7 Days`, `Calendar Month`, `Custom Range`), automatic `<= 16-day Live Forecast` preview (when within horizon) vs honest `> 16-day Scheduled Outlook` indicator, and threshold/bucket ladder builder.
   - **Economics**: Indicator selector (`NISR Urban CPI YoY`, `NISR Urban CPI MoM`, `BNR CBR MPC`, `BNR USD/RWF Avg FX`), Period / Meeting date input, separated `Reporting Period` / `Closes At` / `Expected Publication` / `Latest Determination`, and Bucket / Threshold / Hike-Hold-Cut generator.
3. **Entry C — From Reusable Template** (`Markets → Templates → Use template`):
   - Opens Market Builder pre-configured to the template's `outcome_mode`, resolution source, default open/close offsets, and rule pattern.
4. **Entry D — Custom Manual Event + Market(s)** (`Manual Binary` or `Custom Multi-Outcome Event`):
   - Operator creates either a clean standalone YES/NO market OR a new Kalshi-style Multi-Outcome Event Group + N child markets (`outcome rows` with localized `short_label_en/rw/fr`) in one atomic transaction.

---

## 3. Builder Layout & Live Public Preview

- **Two-Column Desktop Workspace** (responsive single-column on smaller viewports):
  - **Left Column (7/12): Structured Authoring Steps**:
    1. *Entry Mode & Category Header*: Clean selector pills switching between `Weather Scheduler`, `Economic Scheduler`, `Sports / Fixture`, `Multi-Outcome Event`, and `Custom Binary`.
    2. *Data Source, Horizon / Period & Timestamps*: Category-tailored controls with smart prefill (`closes_at`, `open_at`, `expected_publication_at`, `latest_determination_at`, plus policy defaults).
    3. *Contract Outcomes & Wording (`EN / RW / FR`)*: Displays each generated or edited contract row with editable **`Short label`** (for event card display), **`Title`**, **`Rules`**, and a helper action (`Fill blank RW/FR from EN` / structured translation patterns) without burying operators in redundant inputs.
    4. *Validation & Safeguards Panel*: Live pre-flight checks blocking incomplete wording, invalid date windows (`closes_at <= open_at`, `closes_at >= expected_publication_at` warnings), overlapping/gap buckets, missing official sources, or duplicate `(series_code, period, comparison, threshold)` conflicts.
  - **Right Column (5/12, Sticky): Live Public Marketplace Preview + Readiness Checklist**:
    - Renders the **actual public `<MarketCard>` component** in real time using the form state (`event_multi`, `fixture_3way`, or `binary_single`) plus an expandable **Timeline & Rules Preview** showing exact outcome chips, bar percentages (`50%` placeholder quote prior to trading), Close date, Expected Publication milestone, and official source line.
    - Explicit submission controls:
      - **Save as Draft(s)** (default safe path — enters `draft` awaiting review/publish).
      - **Save & Publish Open** (available in `play` mode or when operator holds publish permission AND all readiness/validation checks pass, with clear confirmation state).

---

## 4. Integration with Existing Control Centre Surfaces

- `Events` (`UnifiedEventsView.tsx`): Adds **"Open in Market Builder"** alongside quick batch draft/auto-create for fixtures & groups.
- `Templates` (`UnifiedEventsView.tsx`): Clicking **"Use in Builder"** routes directly to `/control/markets/new?template=<template_key>`.
- `Imported Data` (`SourcesWorkspace.tsx`): Keeps quick modal AND adds **"Customize in Market Builder"** linking `observation_id`, `series_code`, `period`, and `source` cleanly into `/control/markets/new`.
- **Legacy Deep Links Preserved**: `/control/markets/new?title=...&category=...&suggestion_id=...` continues prefilling seamlessly.

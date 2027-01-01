# 02 — Public Marketplace Research & Kalshi Design Adaptation

## 1. Kalshi Information Architecture Analysis (Direct Research + Reference Captures)

Studying `https://kalshi.com/` and reference captures (`El Gaish vs Ceramica Cleopatra` event detail, `Sports / Soccer` hub, and `Timeline & payout` inspector) highlights five structural patterns that make a binary-contract exchange legible at scale:

### 1.1 Event-First Discovery ("One Event = One Card")
- **Sports Matches**: A 3-way football game (*El Gaish vs Ceramica Cleopatra*) never spawns three identical match cards. One compact Event Card displays:
  - Competition badge & kickoff timestamp / live clock (`LIVE · 2ND · 65'`).
  - Up to 3 scannable outcome rows (`El Gaish`, `Ceramica Cleopatra`, `Tie`), each showing a crisp hairline probability bar, implied decimal multiplier (`1.70x`), and direct one-click `%` contract trigger (`18%`, `26%`, `57%`) that loads the sticky trade slip immediately.
  - Event volume & secondary comment/position count on the footer line.
- **Threshold / Bucket Groups (Weather & Economics)**: A multi-threshold rainfall event (*Kigali Rainfall — Dec 2026*) or CPI range group (*Rwanda Urban CPI YoY — Dec 2026*) renders **one Event Card** listing concise bracket/threshold labels (`>= 19mm`, `>= 24mm`, `>= 29mm`, or `<= 22.0%`, `22.1–23.5%`, `> 23.5%`) with compact `Yes` / `No` triggers per row.
- **Standalone Binary Questions**: Pure single-question contracts render one focused card with big probability (`Yes 62%` / `No 39%`), sparkline, close date, and concise rules teaser.

### 1.2 Hierarchical Navigation & Honest Category Counts
- Top strip: Primary categories (`Trending`, `Economy`, `Sports`, `Weather & farming`, `Finance`, `Companies`, `Tech & business`).
- Sports left rail & sub-chips: Filter by sport → league (`Rwanda Premier League`, `NBA`, etc.), with **event counts** (`12` RPL matches, not `36` contract legs!) and sub-tabs (`Games`, `Leagues`, `Futures`) driven exclusively by real active records.
- Live/Upcoming horizontal ticker above Sports showing compact fixture tiles without duplicating full market cards.

### 1.3 Unified Event Detail Experience
When a trader clicks an Event Card (or any outcome row on it):
- **Event Header**: Category/league badge, matchup/indicator title, live score/countdown/location/station badge, total event volume, and watchlist toggle.
- **Single-Axis Multi-Line Probability Chart**: Plots all outcomes (`El Gaish` 16%, `Ceramica` 26%, `Tie` 58% — or CPI buckets / Weather thresholds) on a unified `0–100%` chart with `LIVE / 1D / 1W / 1M / ALL` timeframe controls and right-edge series end-labels.
- **Outcome Ladder (All Markets in Event)**: Sorted contract rows with change deltas (`▲24` / `▼9`), `Yes XX RWF` / `No XX RWF` action buttons that focus the right sticky Trade Slip onto that exact `market_id` without leaving the page. Optional secondary collapsible sections (e.g. `Spread & Total` when additional fixture markets exist).
- **Important Information Callout**: Plain-English settlement rule note directly beneath the ladder (e.g., *"Settled after 90 minutes plus stoppage time; extra time and penalties excluded"*).
- **Outcome-Aware Market Rules**: Accordion containing a clean contract selector (`Tie ⌄`, `El Gaish ⌄`) so traders inspect exact YES criteria, official source, and void/delay policies for whichever outcome they are buying.
- **Timeline & Payout Stepper**: Visual 3-milestone timeline (`Market open` → `Market closes` → `Projected payout / Expected publication`) plus explicit metadata footer (Series, Event ID, Market ID) and responsible-trading / insider-rule notice.
- **People Also Trading & Community Activity**: Cross-links to active related events and position-aware event discussions backed strictly by live backend endpoints.

---

## 2. Adapting to eSokoko (Brand & Product Principles)

We adopt Kalshi's **information hierarchy and contract clarity** while preserving **eSokoko's own visual identity**:
- **Palette & Tokens**: Keep eSokoko light/dark CSS variables (`--bg`, `--surface`, `--surface-2`, `--ink`, `--muted`, `--primary` emerald `#12A86F`/`#0A7B56`, `--yes`, `--no`), typography (`Schibsted Grotesk` + `tabular-nums` for prices, RWF amounts, and multipliers), and concise trilingual (`EN` / `RW` / `FR`) labels.
- **Zero Static Pill Clutter**: Avoid decorative rounded pills around labels; reserve pill fills strictly for interactive probability/outcome buttons (`Yes 58 RWF`, `No 43 RWF`), filter chips, and status indicators.
- **Clean Backend Mode**: Zero mock/hardcoded fallback futures, scores, or guides when `VITE_API_MODE=backend`. Empty categories/sub-tabs show honest empty states with Control Centre guidance rather than placeholder cards.
- **Responsive Mobile + Desktop**: Sticky order ticket on `lg+` screens; bottom slide-up trade drawer on mobile (`< lg`), single-column outcome ladders that never clip multipliers or RWF prices.

---

## 3. Concrete UI Mappings to Existing eSokoko Components

| Kalshi Pattern | eSokoko File(s) | Exact Overhaul |
|---|---|---|
| Event-first grouping everywhere | `frontend/src/utils/eventGrouping.ts` (new), `HomeView.tsx` | Single deterministic `groupMarketsToDisplayItems()` selector used across **Trending, Category Explorer, Sports, Weather, Economy, Finance, Search, and Watchlist**. |
| Duplicate highlight strip removal | `HomeView.tsx:2462-2562` | Remove redundant top `categoryAllMarkets` strip that duplicated Explorer cards on Weather/Finance/Companies. |
| Scannable Event Card | `frontend/src/components/MarketCard.tsx` | Support 3 clean layouts: `fixture_3way` / `fixture_moneyline`, `multi_outcome` (up to 4 visible outcome rows + "+N more" expansion or direct detail link), and `binary_single`. |
| Sports League Event Counts & Real Sub-Tabs | `HomeView.tsx`, `NbaHubView.tsx` | Count unique grouped events/fixtures (`RPL 12`, `NBA 14`). Gate `NBA_MARKET_GROUPS` & static tabs behind `!isBackendMode`. |
| Event Detail + Timeline Stepper | `frontend/src/components/MarketDetailView.tsx`, `NbaGameDetailView.tsx` | Multi-series probability SVG chart, interactive outcome ladder switching `activeMarketId`, outcome-scoped Market Rules dropdown, visual 3-step `Timeline & Payout` stepper, live Order Book & Recent Trades, and related active events. |

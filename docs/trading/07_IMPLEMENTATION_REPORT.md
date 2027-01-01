# eSokoko Trading Operations & Liquidity Overhaul — Implementation Report

## 1. Root Causes Identified & Resolved
1. **Hardcoded NBA 2-Contract Cap**: `app/main.py` (`auto_publish_nba_market`, `configure_nba_market_maker`) and `app/control_centre.py` fixture auto-creation previously hardcoded `spread=10, size=2, inventory_cap=2, max_loss=200`. Replaced everywhere with `liquidity.resolve_default_profile(con, category)` resolving to `standard_sports` (`spread=6, size=20, inventory_cap=200, max_loss=10,000 RWF`).
2. **Category-Bound Liquidity Configuration**: Market making only appeared NBA-specific because only NBA/fixture creators inserted rows into `market_makers`. Introduced exchange-wide reusable `liquidity_profiles` covering `sports`, `weather`, `economy`, and `all` (`general_binary`).
3. **Order Matching Clarification**: Confirmed peer-to-peer matching does **not** require market making. Opposite resting sides cross when `YES + NO >= 100 RWF`. Same-side resting orders (e.g., two YES bids) rest until an opposite order arrives.
4. **Honest Status & Mode Semantics**: Upgraded `engine.refresh_liquidity()` to honor the global exchange switch (`liquidity_bot_enabled`), per-market `enabled`, `paused`, `mode` (`disabled`, `manual`, `automated`, `hybrid`), `replenishment_enabled`, linked profile status, and `max_order_size`, recording `last_refreshed_at`, `last_status`, and `last_reason`.

## 2. Database & Schema Parity
- **SQLite (`app/migrations.py`)**: Migration 28 (`liquidity-profiles-and-trading-controls`) adds `liquidity_profiles`, extends `market_makers` (`profile_id`, `mode`, `enabled`, `paused`, `override_profile`, `max_order_size`, `replenishment_enabled`, `last_refreshed_at`, `last_status`, `last_reason`, `updated_at`, `updated_by`), extends `markets` (`max_order_size`, `halt_reason`), adds indexes, and seeds 5 default profiles (`standard_sports`, `major_sports`, `weather_markets`, `economic_markets`, `general_binary`).
- **PostgreSQL (`app/pg.py`)**: Updated `POSTGRES_SCHEMA` in parity with Migration 28.

## 3. Backend Services & APIs
- **`app/liquidity.py`**: Default profile catalog, idempotent seeding, category default resolver, bankroll safeguard (`ensure_maker_bankroll`), and `upsert_market_maker`.
- **`app/engine.py`**: Enforces per-market `max_order_size` and custom `halt_reason` on `place_order()`; records transparent LP status reasons across all exit paths.
- **`app/trading_ops.py`**:
  - `GET /api/admin/v2/trading/overview`
  - `GET /api/admin/v2/orders/{order_id}` (includes taker **and** maker ledger trace fix)
  - `POST /api/admin/v2/orders/{order_id}/cancel` (`cap:risk_write`, mandatory reason >= 5 chars, before/after audit snapshot)
  - `GET /api/admin/v2/trades/{trade_id}` (linked ledger trace)
  - `GET/POST /api/admin/v2/liquidity/profiles`, `PUT .../{id}` (with optional `propagate` skipping overridden markets), `POST .../{id}/duplicate`, `POST .../{id}/status`, `DELETE .../{id}` (409 when assigned), `POST .../assign` (`dry_run` preview + `override_existing` protection)
  - `GET /api/admin/v2/liquidity/markets`, `POST .../{market_id}`, `POST .../{market_id}/{pause|resume|refresh}`
  - `GET /api/admin/v2/trading/risk`, `POST /api/admin/v2/trading/markets/{market_id}/limits`
  - `GET /api/admin/v2/trading/audit`
- **`app/main.py`**: Enriched `GET /api/portfolio` (backward-compatible) with `reserved`, `realized_pnl`, `unrealized_pnl`, `order_history`, `trade_history`, and per-position `reserved_yes`/`reserved_no`/`available_yes_to_sell`/`available_no_to_sell`. Added `GET /api/positions/{market_id}`.

## 4. Bugs Caught & Fixed During Verification
1. **Missing `getBestBid` helper (`frontend/src/engine.ts`)**: Exported `getBestBid(state, marketId, side)` returning the highest open resting bid or `null`.
2. **Maker-side Ledger Trace (`app/trading_ops.py`)**: Because `engine.place_order` records ledger rows under `order:{taker_order_id}` for both sides of a cross, inspecting a resting maker order returned 0 ledger rows. Fixed `admin_order_detail` to query both `ref = 'order:{id}'` and `ref IN (SELECT 'order:' || taker_order FROM trades WHERE maker_order = ?)`.

## 5. Frontend Changes
- **Control Centre (`frontend/src/control/components/TradingWorkspace.tsx` + `trading/*.tsx`)**: 8-tab workspace (`Overview`, `Working orders` with Detail/Cancel modal, `Execution tape` with Detail/Ledger modal, `Market liquidity`, `Market making` with Reusable Profiles + Bulk Assign dry-run preview, `Exposure & surveillance`, `Risk & capacity` with per-market `max_order_size` limits, and `Audit log`).
- **Public Trading Ticket (`frontend/src/components/BetTicket.tsx`)**: Added live Order Book Context Strip (Best bid / Ask / Spread + matching mechanics hint), synchronous double-submit lock (`submitLockRef`), Limit `GTC`/`IOC`/`FOK` + `Post-only` toggle, Sell `Quick cash out` vs `Limit sell`, and inline `statusNotice` feedback.
- **Public Portfolio (`frontend/src/components/PortfolioView.tsx`)**: 5-tab workspace (`Overview`, `Positions`, `Orders`, `History`, `Settled`) with backend `/api/portfolio` integration, `available_to_sell` vs `reserved`, search/side-filter/sort, and Position Detail modal.
- **Currency Integrity**: Verified zero `¢` / `cent` / `cents` occurrences remain across `frontend/src/` and `app/`.

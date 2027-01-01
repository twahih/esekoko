# 01 — Current Trading System Audit

## Executive Summary

eSokoko's core matching engine (`app/engine.py`) is financially sound: integer RWF complete-set collateralization (`PAYOUT = 100 RWF`, `void = 50 RWF`, default `fee_per_contract = 1 RWF`), strict append-only double-entry `ledger` triggers, price-time priority, self-trade prevention, `GTC`/`IOC`/`FOK`, `post_only`, and atomic `SAVEPOINT` combos.

Every operational issue observed during the exchange pilot stems from **liquidity configuration, operational tooling, and UX gaps** — not broken matching math.

## Verified Root Causes

### 1. Why NBA market making only fills 2 contracts
- `app/main.py:1107-1108` (`auto_publish_nba_market`) hard-codes:
  `configure_nba_market_maker(con, market_id, 50, spread=10, size=2, inventory_cap=2, max_loss=200)`
- `app/main.py:6245-6248` (`configure_nba_market_maker`) defaults to `spread=10, size=2, inventory_cap=2, max_loss=200`.
- `app/control_centre.py:3592` (event fixture market creation) also hard-codes `(default_fair, 10, 2, 2, 200)` for newly opened fixture markets.
- `app/engine.py:555` computes `qty = min(config["size"], config["inventory_cap"] - exposure)`, capping both resting quote size and net side inventory at **2 contracts**.
- Headroom check confirmed from pilot data:
  - At `max_loss=200`, `yes_bid=45`, `no_bid=45`, `fee=1`: `200 - 2*(45+1) - 2*(45+1) = 16 RWF` remaining headroom.
  - On manually overridden market `#43` (`size=20, inv_cap=200, max_loss=10000, spread=6`): `10000 - 20*(47+1) - 20*(47+1) = 8,080 RWF` remaining headroom.

### 2. Why market making appears NBA-specific
- `market_makers` and `engine.refresh_liquidity()` are **already category-agnostic** — they accept any open `market_id`.
- Only `auto_publish_nba_market()` and fixture auto-creation in `control_centre.py` seed `market_makers` rows; Weather, Economics, and custom binary markets never receive default liquidity configurations.
- There are no reusable liquidity profiles, category defaults, bulk group assignment, per-market pause/resume toggles, or failure/skip reason tracking.
- `engine.nba_game_quote_allowed()` is called unconditionally for every market (returning `True` when no `market_links.entity_type='game'` row exists), which obscures the category-agnostic design.

### 3. Why limit orders appear dependent on market making
- `engine.place_order()` (`app/engine.py:194-285`) does **not** require market making. It matches any crossing resting orders on **opposite sides** where `yes_price + no_price >= 100`.
- In thin pilot markets without opposite-side human orders, a resting order stays open until matched.
- Direct pilot evidence: on Weather Market `#1`, order `#122` (`YES 99`, qty 20) and order `#121` (`YES 52`, qty 20) are **both on the YES side**, so they cannot cross each other.

### 4. Operational & UX Gaps
- **Schema (`market_makers`)**: missing `profile_id`, `mode`, `enabled`, `paused`, `override_profile`, `max_order_size`, `replenishment_enabled`, `last_refreshed_at`, `last_status`, `last_reason`, `updated_at`, `updated_by`.
- **Control Centre (`TradingWorkspace.tsx`)**: no Overview KPIs, no Order Detail drawer or audited admin Cancel, no Trade Detail drawer with Ledger trace, no all-category Market Liquidity book view, no Reusable Profiles / Group Bulk Ops, no Risk & Capacity utilization summary, and no Trading Audit History tab.
- **Public Trading Ticket (`BetTicket.tsx`)**: no `IOC`/`FOK`/`Post-Only` controls on Limit orders, no Limit Sell mode (only immediate IOC cashout), no live order-book context / opposite-side match explanation, no review step, no synchronous double-submit lock.
- **Public My Positions (`PortfolioView.tsx`)**: only 3 tabs (`positions`, `orders`, `ledger`); missing Overview, Order & Trade History, Settled Positions, Position Detail drawer, search/sort/pagination across orders & trades, and explicit reserved-funds breakdown.

# 06 — Public Trading Ticket & Portfolio Design

## Public Trading Ticket (`BetTicket.tsx`)
- **Action tabs**: `Buy` / `Sell` with clear contract context and category icon.
- **YES / NO toggle**: live best ask in `RWF`, implied probability, and multiplier.
- **Order type selector**:
  - `Quick Buy` (budget-based `IOC`/`FOK` sweep against resting opposite-side bids)
  - `Limit` (explicit `1–99 RWF` price, quantity, `GTC` / `IOC` / `FOK` time-in-force, `Post-Only` toggle)
- **Live Order Book Context Strip**: shows current best bid, best ask, spread, and explicit one-line explanation: *"Orders match opposite sides where YES + NO = 100 RWF."*
- **Sell Tab**: supports both **Quick Sell (Cash Out)** against resting bids and **Limit Sell** (resting opposite-side order to exit at target price).
- **Pre-submit Review & Double-Submit Lock**: synchronous ref guard prevents duplicate order creation; clear fee (`RWF`), estimated cost/proceeds, max payout (`100 RWF/contract`), and post-submit execution/resting feedback banner.

## Public My Positions Workspace (`PortfolioView.tsx`)
- **5 Sub-tabs**:
  1. **Overview**: equity summary (available cash, reserved collateral, marked positions value, realized P&L, unrealized P&L honestly showing `unavailable` when cost basis missing) + top active positions + open orders snapshot.
  2. **Open Positions**: search, side filter, sorting, payout/P&L/value columns, `Available to sell` vs `Held` qty, quick `Trade`, `Cash out`, and `Details` drawer trigger.
  3. **Open Orders**: `side`, `filled / qty`, `price (RWF)`, `TIF`, `post_only`, estimated reserved collateral, market status, and instant `Cancel order` action with confirmation feedback.
  4. **Order & Trade History**: unified searchable, filterable, paginated history loaded from backend `/api/portfolio` (with clean local fallback in demo mode).
  5. **Settled Positions**: resolved/voided markets with outcome, payout, adjustments, realized P&L, and determination proof summary.
- **Position Detail Modal/Drawer**: trade-by-trade execution trace, average entry calculation, ledger flow summary, and direct `Trade` / `Cash out` actions.

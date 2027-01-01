# 02 — Exchange Trading Operations Research

## Reference Patterns for Regulated Prediction-Market Exchanges

1. **Binary Complete-Set Matching (Kalshi / PredictIt style)**:
   - Every contract pays `100 RWF` if resolved YES/NO, or `50 RWF` on void.
   - A YES bid at `p` crosses a NO bid at `q` when `p + q >= 100`.
   - Showing **best bid, best ask (implied `100 - contra_bid`), spread, and resting depth** prevents trader confusion when two YES orders sit on the same side.

2. **Decoupled Liquidity Management**:
   - Mature venues separate:
     - **Trader-generated liquidity** (resting participant limit orders)
     - **Exchange / designated LP liquidity** (bounded, funded automated quotes)
     - **Risk & capacity limits** (per-market order size, participant position caps, worst-case loss limits, global halt)
   - Automated liquidity uses **reusable profiles** by category/tier (e.g., Major Sports, Standard Sports, Weather, Economics) with **explicit per-market override protection** so bulk updates never silently clobber manual desk overrides.

3. **Explicit Quoting Modes**:
   - `disabled`: no automated quoting; existing bot orders cancelled.
   - `manual`: admin configures exact quote parameters per market; no automatic profile overwrite.
   - `automated`: uses assigned profile parameters and replenishes on order flow / refresh.
   - `hybrid`: uses profile defaults with explicit per-market parameter overrides.

4. **Strict Auditability & Safety**:
   - Every admin action (order cancellation, profile edit, bulk assignment, pause/resume, risk limit change, trading halt) writes an append-only `admin_audit` record with actor, reason, and before/after JSON snapshots.
   - Real-money mode (`mode='real'`) continues to prohibit automated house bot funding/quoting until licensed LP accounts exist.

5. **Portfolio Transparency**:
   - Traders expect clear separation between **Available cash**, **Reserved collateral** (locked in open orders), **Position value** (with honest `unavailable` state when cost basis or mark price is absent), **Realized P&L**, **Open Orders**, **Execution History**, and **Settled Positions** with determination evidence.

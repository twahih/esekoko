# eSokoko Exchange Trading — Pilot Readiness Assessment

## 1. Readiness Verdict: **READY FOR CONTROLLED PLAY-MODE PILOT**
The trading operations layer, liquidity management workflows, matching integrity, public trading ticket, and portfolio workspace satisfy the functional and financial-integrity requirements for a controlled pilot.

## 2. Strengths Verified
- **Financial & Ledger Integrity**: Double-entry collateral/netting/fee postings remain intact with `PAYOUT = 100 RWF`, integer RWF pricing everywhere, and zero `¢` currency leakage. Both taker and maker ledger traces are now visible in Control Centre order and trade inspection modals.
- **Transparent, Honest Liquidity**: Automated liquidity defaults to **off** (`liquidity_bot_enabled='0'`) until explicitly enabled by an authorized operator, and is strictly blocked in `real` mode. Every market surfaces explicit operational status (`active`, `partial`, `paused`, `disabled`, `manual_only`, `market_closed`, `blocked_live`, `loss_limit_exhausted`, `inventory_cap_reached`, `insufficient_collateral`).
- **Governance & Auditability**: Admin order cancellations and liquidity/limit mutations enforce RBAC capabilities (`cap:trading_read`, `cap:liquidity_write`, `cap:risk_write`, `cap:audit_read`), require written reasons, and append before/after JSON snapshots to `admin_audit`.
- **SQLite & PostgreSQL Parity**: Migration 28 and `app/pg.py` remain aligned.

## 3. Recommended Pre-Live Pilot Checks
1. **Visual QA Pass in Live Browser**: Run an interactive desktop (1440px) and mobile (390px) walkthrough of the 8 Control Centre Trading tabs, `BetTicket`, and `PortfolioView` in a browser-enabled staging environment (Playwright/Chromium was unavailable in this build container).
2. **PostgreSQL Integration Run**: Execute `tests/test_pg_integration.py` against a live PostgreSQL staging database to confirm Migration 28 / `POSTGRES_SCHEMA` behavior under concurrent writes.
3. **Real-Money Mode Policy**: Keep `liquidity_bot_enabled='0'` in real-money deployments until legal/treasury sign-off authorizes house market making; peer-to-peer limit matching operates independently without it.
4. **Bundle Splitting (Non-Blocking)**: Consider lazy-loading Control Centre tabs if initial JS chunk size (~810 kB control / ~1 MB main) affects low-bandwidth mobile connections.

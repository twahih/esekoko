# 05 — Control Centre Trading Operations Design

## Navigation Tabs (`/control/trading?tab=...`)
1. **Overview** — Real DB operational snapshot: open markets, paused/halted markets, open orders, partial fills, 24h executions, LP coverage across categories, MM status distribution, and quick links to issues.
2. **Orders** — Filterable, paginated global working orders (`market_id`, `user_id`, `status`, `side`, `flow`), row click opens **Order Detail Drawer** (participant, market, fills, TIF/post-only, lifecycle), and audited **Cancel Order** with mandatory reason code & before/after audit snapshot.
3. **Executions** — Global execution tape with direct vs LP-assisted flow filter, row click opens **Trade Detail Drawer** (taker/maker orders, price print, linked append-only ledger entries).
4. **Liquidity** — Cross-category market liquidity matrix separating **Trader resting orders**, **LP resting quotes**, best bid/ask, spread, top-of-book depth, MM status/reason, loss headroom, and quick actions (`Pause`, `Resume`, `Refresh`, `Configure`).
5. **Market making** — Master LP kill switch + desk capital summary, **Reusable Profiles** CRUD (create/edit/duplicate/pause/disable/delete unused), **Group/Category Bulk Assignment** with **Impact Preview** and `override_existing` safety checkbox, plus per-market config table showing profile assignment & override badge.
6. **Risk & capacity** — Global exchange trading halt (step-up audited), collateral & obligations summary, per-market max order size limit configuration, per-participant position caps, concentration surveillance (`>= 40% OI`, self-cross, price jumps `>= 15 RWF`).
7. **Audit log** — Unified append-only trading, liquidity, and risk audit stream with actor, action, target, reason, and expandable before/after JSON snapshots.

All prices and monetary figures display **RWF** exclusively — zero `¢` symbols.

# 03 — Trading API & Data Model Proposal

## Schema Extensions (Migration 28 — SQLite & PostgreSQL Parity)

### New Table: `liquidity_profiles`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | INTEGER PK / BIGSERIAL | |
| `profile_key` | TEXT UNIQUE | Stable slug (e.g. `standard_sports`) |
| `name` | TEXT NOT NULL | Display name |
| `description` | TEXT NOT NULL DEFAULT '' | |
| `category_scope` | TEXT NOT NULL DEFAULT 'all' | `all`, `sports`, `weather`, `economy`, `politics`, etc. |
| `mode` | TEXT NOT NULL DEFAULT 'automated' | `disabled`, `manual`, `automated`, `hybrid` |
| `default_fair_price` | INTEGER (2..98) | |
| `spread` | INTEGER (2..98) | |
| `quote_size` | INTEGER (1..10000) | Per-side resting quote size |
| `max_order_size` | INTEGER (1..10000) | Optional per-order cap |
| `inventory_cap` | INTEGER (1..100000) | Max side inventory |
| `max_loss` | INTEGER / BIGINT | Worst-case loss cap in RWF |
| `replenishment_enabled` | INTEGER (0/1) | Auto-refresh on fills/orders |
| `is_default` | INTEGER (0/1) | Default profile for `category_scope` |
| `status` | TEXT | `active`, `paused`, `disabled` |
| `created_by`, `updated_by` | INTEGER / BIGINT | Admin actor |
| `created_at`, `updated_at` | REAL / DOUBLE PRECISION | Epoch seconds |

### Extended Table: `market_makers`
Safe `ALTER TABLE` additions preserving existing rows:
- `profile_id`, `mode`, `enabled`, `paused`, `override_profile`
- `max_order_size`, `replenishment_enabled`
- `last_refreshed_at`, `last_status`, `last_reason`, `updated_at`, `updated_by`

### Extended Table: `markets`
Optional per-market trading guardrails:
- `max_order_size` (INTEGER NULL — enforces per-order cap when set)
- `halt_reason` (TEXT NOT NULL DEFAULT '')

## Control Centre APIs (`/api/admin/v2/*`)
- `GET /api/admin/v2/trading/overview` — Live DB KPIs (open markets, paused/halted, open orders, partial fills, executions 24h, LP coverage, MM statuses, exceptions).
- `GET /api/admin/v2/orders/{order_id}` — Full order detail, fills, participant, reserved estimate, market state.
- `POST /api/admin/v2/orders/{order_id}/cancel` — Audited admin cancel with mandatory reason & before/after snapshot (`cap:risk_write`).
- `GET /api/admin/v2/trades/{trade_id}` — Full execution detail with taker/maker orders & matching `ledger` entries.
- `GET /api/admin/v2/liquidity/profiles` — List reusable profiles + assigned market counts.
- `POST /api/admin/v2/liquidity/profiles` — Create profile (`cap:liquidity_write`).
- `PUT /api/admin/v2/liquidity/profiles/{profile_id}` — Update profile + optionally propagate to non-overridden markets (`cap:liquidity_write`).
- `POST /api/admin/v2/liquidity/profiles/{profile_id}/duplicate` — Duplicate profile.
- `POST /api/admin/v2/liquidity/profiles/{profile_id}/status` — Set `active`/`paused`/`disabled`.
- `DELETE /api/admin/v2/liquidity/profiles/{profile_id}` — Delete unused profile.
- `POST /api/admin/v2/liquidity/profiles/assign` — Preview or apply bulk assignment (by `market_ids`, `category`, or `all_open`) with `override_existing` protection.
- `GET /api/admin/v2/liquidity/markets` — All-category market liquidity table (real best bid/ask, spread, depth, trader vs LP order counts, MM config, headroom, `last_status`/`last_reason`).
- `POST /api/admin/v2/liquidity/markets/{market_id}` — Per-market config / override / mode update (`cap:liquidity_write`).
- `POST /api/admin/v2/liquidity/markets/{market_id}/{action}` — `pause`, `resume`, `refresh`.
- `GET /api/admin/v2/trading/risk` — Exchange-wide collateral utilization, open obligations, LP exposure, participant exposure, active position limits, market order-size limits.
- `POST /api/admin/v2/trading/markets/{market_id}/limits` — Set/clear per-market `max_order_size` and optional `halt_reason`.
- `GET /api/admin/v2/trading/audit` — Paginated trading, liquidity & risk audit entries from append-only `admin_audit` and `market_audit`.

## Public APIs
- Enhanced `GET /api/portfolio` (backward-compatible) adding `reserved`, `realized_pnl`, `unrealized_pnl`, `order_history`, `trade_history`, `open_orders` with `qty`/`filled`/`time_in_force`/`reserved_estimate`, and `available_to_sell` per position.
- `GET /api/positions/{market_id}` — Full position detail with linked orders, trade fills, ledger entries, cost basis, and available-to-sell quantity.

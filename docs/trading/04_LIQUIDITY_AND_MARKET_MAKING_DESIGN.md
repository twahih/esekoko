# 04 — Liquidity & Market Making Design

## Seeded Reusable Liquidity Profiles (Play Mode Defaults)

| Key | Name | Category | Fair | Spread | Quote Size | Max Order | Inv Cap | Max Loss (RWF) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `standard_sports` | Standard Sports Liquidity | `sports` | 50 | 6 | 20 | 20 | 200 | 10,000 |
| `major_sports` | Major Sports Events | `sports` | 50 | 4 | 40 | 40 | 400 | 25,000 |
| `weather_markets` | Weather Markets | `weather` | 50 | 8 | 15 | 15 | 150 | 8,000 |
| `economic_markets` | Economic Markets | `economy` | 50 | 6 | 20 | 20 | 200 | 12,000 |
| `general_binary` | General Binary Default | `all` | 50 | 8 | 15 | 15 | 100 | 6,000 |

`standard_sports` is marked default for `sports`, `weather_markets` for `weather`, `economic_markets` for `economy`, and `general_binary` for `all`.

## Profile Resolution Hierarchy
1. Per-market explicit override (`market_makers.override_profile = 1`) — never overwritten silently by bulk updates.
2. Assigned reusable profile (`market_makers.profile_id`).
3. Category default profile (`category_scope = market.category AND is_default = 1`).
4. Exchange fallback default (`category_scope = 'all' AND is_default = 1`).

## Honest Quote Health Diagnostics
Every call to `refresh_liquidity(con, market_id, fee)` persists:
- `last_refreshed_at`
- `last_status`: `active`, `paused`, `disabled`, `manual_only`, `market_closed`, `blocked_live`, `loss_limit_exhausted`, `inventory_cap_reached`, `insufficient_collateral`, `partial`
- `last_reason`: plain-English explanation surfaced directly in Control Centre Liquidity & Market Making views.

## Safety Invariants
- Never fabricates liquidity or counterparties.
- Every automated quote uses the ordinary `engine.place_order()` path with real ledger funding and collateral reservation.
- Disabled in `real` mode unless explicitly enabled via licensed institutional liquidity desks in future phases.
- Eliminates hardcoded `size=2, inventory_cap=2, max_loss=200` from NBA and RPL fixture publishing.

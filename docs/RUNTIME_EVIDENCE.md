# Runtime evidence requested

## 1. SportScore running-app sync

The running evidence app was started against `evidence.db`. A real
`POST /api/admin/data-sources/{id}/sync` returned HTTP 200 and the server log
showed 9 fixture requests plus live and standings (11 provider requests total).
The screenshot
[sportscore-running-status-synced-fresh.png](/C:/Users/homer/OneDrive/Desktop/isoko/docs/screenshots/sportscore-running-status-synced-fresh.png)
was captured after the sync attempt. The UI card can show 11/3000 requests,
healthy status, last success and run history once the browser is viewing the
exchange-operations route and the source data refreshes.

Status: implemented and live sync verified; final synced card screenshot may
require the running server/browser session to remain on the exchange operations
route because the SPA route reset on reload.

## 2. Admin wallet/trading/portfolio

Backend:

- `/api/me` returns zero wallet fields and empty positions/orders for admins.
- `/api/portfolio` returns zero and empty positions/orders for admins.
- `/api/orders`, `/api/quick-bets`, `/api/deposit`, `/api/withdraw` reject admins.
- Focused test `test_admin_account_has_no_wallet_positions_or_trading` passes.

UI:

- Top-bar balance is RWF 0.
- Add funds is hidden for admins.
- My positions is hidden for admins.

## 3. RWF 50,000 origin

The account in the earlier screenshot was not verified to have ever received
RWF 50,000. The current `isoko.db` admin
`Herve Twahirwa / 250781234567` has balance 0. Historical demo seeding
previously created accounts and, in some code/state combinations, seed money
could be posted regardless of role. The corrected demo seeder only posts
RWF 50,000 for role `user`. Current database evidence has no admin trades,
admin orders or admin positions. No definitive historical RWF 50,000 ledger
entry can be identified from the currently available database snapshot.

## 4. TOTP route coverage and replacement

- `test_every_admin_api_route_is_blocked_before_totp` passes.
- `test_replacing_enabled_totp_requires_current_code` passes.

## 5. Backoff and NBA.com home/away

- `test_sportscore_backoff_does_not_retry_forever` passes.
- NBA.com and provider home/away comparison is documented separately.

## 6. Dummy source

The admin dummy source block is gated by `import.meta.env.DEV` and is absent
from production builds.

# Isoko / eSokoko — Backend Integration Readiness & Feature Parity

This document captures the full discovery, parity mapping, integration architecture, real-time transport design, and activation guide connecting the redesigned Esekoko Markets frontend (`src/`) with the FastAPI backend (`https://github.com/twahih/esekoko.git`).

> **Play-Money Safety Invariant:** Real-money mode (`ISOKO_MODE=real` / `realMoneyEnabled`) remains strictly disabled (`playMoneyOnly: true`). No real-money deposits, withdrawals, payouts, or secrets are exposed in the frontend.

---

## 1. GitHub Backend Inventory (`https://github.com/twahih/esekoko.git` @ `8da59bb`, 102 `/api/*` HTTP + SSE Endpoints / 105 FastAPI Decorators)

- **Repository layout note:** Commit `8da59bb` (`Merge pull request #1 from twahih/frontend-v4-migration`) contains **both** `frontend/` (served by `app/main.py` via `FRONTEND_DIST = frontend/dist`) and `esekoko-markets_frontend/` (matching the previous PR #1 snapshot of this redesigned UI).
- **Runtime:** Python FastAPI (`app/main.py`, 41 Pydantic models, `app/sources/` with `registry.py` and `sportscore.py`), SQLite WAL mode (**38 tables**: 27 base domain tables + `schema_migrations` in `app/db.py`, plus 10 domain tables from `app/migrations.py` migrations `1..8`: `phase6-auth`, `data-source-framework`, `admin-2fa-session`, `nba-source-cache`, `admin-no-wallet`, `source-request-budget`, `nba-team-names`, `nba-live-clock`), `asyncio` 1-second lifecycle worker (`app/lifecycle.py`), `httpx` payment adapter (`app/payments.py`), encrypted connector/data-source storage, HMAC-SHA256 webhook signing, and TOTP 2FA verification (with `replace: bool` secret rotation).
- **Security Controls:**
  - `HttpOnly` `SameSite=Strict` session cookies + CSRF protection (`GET /api/csrf` paired with `X-CSRF-Token` on all mutating `POST`/`PUT`/`PATCH`/`DELETE` requests).
  - Admin RBAC roles (`owner`, `market_creator`, `resolver`, `support`, `finance`, `read_only`) + TOTP two-factor authentication (including secret rotation via `POST /api/admin/totp/enable` with `replace: true`).
  - Append-only SQLite triggers on `market_audit` and `admin_audit`.
- **Complete 102 `/api/*` Endpoint Inventory (`app/main.py`, plus 3 static/SPA routes `/brand-assets/tokens.css`, `/`, `/{path:path}`):**
  - **Public, NBA Source Cache, Partner API, Security & Streaming (12):** `GET /api/csrf`, `GET /api/config` (now includes `logos_enabled`), `GET /api/health`, `GET /api/nba/games`, `GET /api/nba/games/{game_id}`, `GET /api/nba/standings`, `GET /api/markets`, `GET /api/v1/markets` (Partner API key), `GET /api/v1/markets/{market_id}` (Partner API key), `GET /api/events`, `GET /api/markets/stream` (SSE named `markets` frames), `GET /api/markets/{market_id}`.
  - **Auth, Phone Verification, Password Reset & Account (13):** `POST /api/register`, `POST /api/login`, `POST /api/logout`, `POST /api/phone-verification/start` (demo code `123456`), `POST /api/phone-verification/verify`, `POST /api/password-reset/request`, `POST /api/password-reset/confirm` (token min 20 chars), `GET /api/me`, `GET /api/portfolio` (`value` = cash balance + marked positions), `GET /api/notifications`, `POST /api/kyc`, `POST /api/limits/deposit`, `POST /api/limits/exclude`.
  - **Trading, Payments & Disputes (10):** `POST /api/quote`, `POST /api/quote/cashout`, `POST /api/orders`, `POST /api/quick-bets`, `POST /api/positions/cashout`, `DELETE /api/orders/{order_id}`, `POST /api/deposit`, `POST /api/withdraw`, `POST /api/payments/{payment_id}/refresh`, `POST /api/markets/{market_id}/disputes`.
  - **Admin Auth, Dashboard, KYC & Market Lifecycle (19):** `POST /api/admin/login` (supports `totp_code`), `GET /api/admin/me`, `POST /api/admin/totp/setup`, `POST /api/admin/totp/enable` (`replace: bool = False`), `GET /api/admin/overview`, `GET /api/admin/dashboard` (`pending_tasks`: `kyc`, `closed_markets`, `open_disputes`, `adjustments`), `POST /api/admin/kyc/{user_id}/{decision}`, `POST /api/admin/reconcile`, `GET /api/admin/markets`, `POST /api/admin/markets`, `PUT /api/admin/markets/{market_id}`, `POST /api/admin/markets/{market_id}/clone`, `POST /api/admin/markets/import`, `POST /api/admin/events`, `POST /api/admin/markets/{market_id}/schedule`, `POST /api/admin/markets/{market_id}/open`, `POST /api/admin/markets/{market_id}/pause`, `POST /api/admin/markets/{market_id}/resume`, `POST /api/admin/markets/{market_id}/close`.
  - **Two-Admin Governance, Bulk Determinations, NBA Markets & Liquidity Bot (15):** `POST /api/admin/markets/{market_id}/clarifications`, `POST /api/admin/markets/{market_id}/determine`, `GET /api/admin/determinations/pending`, `POST /api/admin/markets/{market_id}/determinations/{det_id}/approve`, `POST /api/admin/markets/{market_id}/determinations/{det_id}/reject`, `POST /api/admin/determinations/approve-bulk`, `POST /api/admin/markets/{market_id}/disputes/{dispute_id}`, `POST /api/admin/markets/{market_id}/adjustments`, `POST /api/admin/markets/{market_id}/adjustments/{adj_id}/approve`, `GET /api/admin/nba/markets`, `POST /api/admin/nba/markets/publish`, `POST /api/admin/nba/live-risk`, `GET /api/admin/liquidity`, `POST /api/admin/liquidity/markets`, `POST /api/admin/liquidity/kill`.
  - **Admin Users, RBAC, Finance, Risk, Data Sources, Connectors, Webhooks, API Keys & Audit (33):** `GET /api/admin/roles`, `POST /api/admin/users/{user_id}/role`, `GET /api/admin/users`, `GET /api/admin/users/{user_id}`, `POST /api/admin/users/{user_id}/limits`, `POST /api/admin/users/{user_id}/suspend`, `GET /api/admin/finance`, `GET /api/admin/risk`, `POST /api/admin/risk/limits`, `POST /api/admin/risk/emergency-stop`, `GET /api/admin/settings` (now includes `logos_enabled`, `nba_live_position_limit`), `POST /api/admin/settings/logos`, `GET /api/admin/audit`, `GET /api/admin/data-sources`, `POST /api/admin/data-sources`, `PUT /api/admin/data-sources/{source_id}`, `POST /api/admin/data-sources/{source_id}/test`, `POST /api/admin/data-sources/{source_id}/sync`, `POST /api/admin/data-sources/{source_id}/sync/live`, `GET /api/admin/data-sources/{source_id}/runs`, `GET /api/admin/connectors`, `POST /api/admin/connectors`, `PUT /api/admin/connectors/{connector_id}`, `POST /api/admin/connectors/{connector_id}/test`, `POST /api/admin/connectors/{connector_id}/run`, `GET /api/admin/connectors/{connector_id}/runs`, `GET /api/admin/connectors/proposals`, `GET /api/admin/webhooks`, `POST /api/admin/webhooks` (secret min 16 chars), `POST /api/admin/webhooks/{webhook_id}/test`, `GET /api/admin/api-keys`, `POST /api/admin/api-keys` (`esekoko_` prefix), `DELETE /api/admin/api-keys/{key_id}`.

---

## 2. Current Redesigned UI Inventory (`src/`)

- **Routes (`ActiveRoute` in `src/types.ts`):** `home`, `event`, `market`, `suggestions`, `admin-suggestions`, `admin-ops`, `portfolio`, `wallet`, `account`, `auth` (`signin` | `signup` | `reset` | `signout` | `admin-login`), `legal` (`terms` | `rules` | `privacy` | `responsible-play`).
- **Newly Adopted Views & Components:**
  - `src/components/AuthView.tsx`: Full-page Sign-In, Sign-Up, Password Reset, Admin TOTP Sign-In (`admin-login`), and Sign-Out confirmation/re-auth screen while retaining instant `AuthModal` quick triggers for trading workflows.
  - `src/components/LegalView.tsx`: Dedicated legal pages (`/terms`, `/rules`, `/privacy`, `/responsible-play`) wired into both the desktop Footer and `AccountDrawer`.
  - `src/components/AccountView.tsx`: Now includes SMS/demo `123456` phone verification, 16-digit Rwandan KYC submission, self-exclusion days, and responsible daily deposit limits.
  - `src/components/AdminOpsView.tsx`: Full 7-tab operations portal (`Overview & KYC`, `Markets & Lifecycle` with search/status filters, Edit/Clone/CSV Import, `Determinations & Disputes`, `Users & RBAC` with positions/orders/ledger inspection, `Finance & Audit` with Payments log table + `isoko-ledger.csv` export, `Risk & Liquidity` with Emergency Stop and surveillance flags, `Integrations & 2FA` with Connectors enable/disable toggle, Signed Webhooks, Partner API Keys copy action, and TOTP 2FA copy action) plus seamless switcher to `AdminSuggestionsView`.
  - `src/components/PortfolioView.tsx`: Total Equity KPI, segmented `Positions` / `Open Orders` / `Ledger` tabs, side & search filters, unrealized P/L & max payout rows, and quick Trade / Cash Out actions.
  - `src/components/WalletView.tsx`: Daily deposit limit sync, balance overview, deposit/withdraw history, and MoMo-ready controls.
  - **Design System & Color Tokens (`src/index.css`):** Dual light/dark themes, crisp red `--no` palette (`#D92D20` light / `#F87171` dark) across cards, charts, tickets, and destructive actions (`--no-solid`).
  - **Category Hubs & Sports Detail (`src/components/nba/*`, `src/components/sports/*`, `src/components/hubs/*`):** `NbaHubView`, Kalshi-matched `NbaGameDetailView` with interactive schedule & game-switcher popover (month header, day stepper, search, status filter, live scores/tipoff times, footer links) + `NbaTradeTicket` (with combo slip, spreads/totals/ranges/team totals, player props, social/activity feed), `LeagueHubView`, `WeatherHubView`, `FinanceHubView`, and `CompaniesHubView`.
- **Localization:** 293 UI keys per locale in `src/i18n.ts` plus 55 keys per locale in `src/locales/{en,rw,fr}.json` (full parity across `en`, `rw`, and `fr`).

---

## 3. Complete Feature-Parity Matrix

| Feature Area | Category | Backend Support | UI / Adapter Support |
|---|---|---|---|
| Market & event discovery | Exists in both | `GET /api/markets`, `/api/events`, trilingual `_rw`/`_en`/`_fr` | `HomeView`, `backendAdapter` & `mockAdapter` |
| Order book, limit orders, quick bets, cashout | Exists in both | `/api/quote*`, `/api/orders`, `/api/quick-bets`, `/api/positions/cashout` | `BetTicket`, `MarketDetailView`, both adapters |
| Auth, registration, session cookies & CSRF | Exists in both | `/api/csrf`, `/api/register`, `/api/login`, `/api/logout`, `/api/me` | `AuthModal`, `AuthView`, `HttpClient` (auto CSRF bootstrap + 403 retry) |
| Sign-out confirmation & password reset | Exists in both | `/api/password-reset/request|confirm` | `AuthView` (`reset`, `signout`), both adapters |
| SMS phone verification (`123456` demo) | Exists in both | `/api/phone-verification/start|verify` | `AccountView`, both adapters |
| Legal pages (`terms`, `rules`, `privacy`, `responsible-play`) | Exists in both | Legal routes & draft disclosures | `LegalView`, Footer & `AccountDrawer` |
| Live notifications (`/api/notifications`) & Price Alerts | Partially supported | `GET /api/notifications` (fills/closing/settled) | `NotificationsDrawer` + `PriceAlertModal` (live notifications when `backend`, local price alerts) |
| SSE market probability stream | Exists in both | `GET /api/markets/stream` (`event: markets`) | `RealtimeClient.connectSse()` named listener (`markets`) -> Polling fallback |
| KYC submission, self-exclusion & deposit limits | Exists in both | `/api/kyc`, `/api/limits/deposit`, `/api/limits/exclude` | `AccountView`, `WalletView`, `AdminOpsView` |
| Admin TOTP 2FA, Dashboard, Users, RBAC & Finance CSV | Backend only (now integrated) | `/api/admin/{login,me,totp/*,dashboard,users*,roles,finance,audit,settings/logos}` | `AuthView` (`admin-login`) & `AdminOpsView` (7 tabs, incl. TOTP secret rotation & logos toggle) |
| Market Edit, Clone & CSV Bulk Import | Backend only (now integrated) | `PUT /api/admin/markets/{id}`, `.../clone`, `.../import` | `AdminOpsView` -> `Markets & Lifecycle` |
| NBA Auto-Publish & Live Risk Cap | Backend only (now integrated) | `GET /api/admin/nba/markets`, `POST .../publish`, `POST /api/admin/nba/live-risk` | `AdminOpsView` -> `Markets & Lifecycle` & `Risk & Liquidity` |
| Data Sources Framework (SportScore / Dummy) | Backend only (now integrated) | `/api/admin/data-sources*` (list, create, update, test, sync, sync/live, runs) | `AdminOpsView` -> `Integrations & 2FA` |
| Risk Limits, Emergency Stop & Surveillance | Backend only (now integrated) | `/api/admin/risk*`, `/api/admin/liquidity*` | `AdminOpsView` -> `Risk & Liquidity` |
| Connectors, Webhooks & Partner API Keys | Backend only (now integrated) | `/api/admin/{connectors*,webhooks*,api-keys*}` | `AdminOpsView` -> `Integrations & 2FA` |
| Two-admin determinations, bulk approvals, disputes & adjustments | Exists in both | `/api/markets/{id}/disputes`, `/api/admin/markets/{id}/*`, `/api/admin/determinations/{pending,approve-bulk}` | `MarketDetailView` & `AdminOpsView` -> `Determinations & Disputes` |
| MTN MoMo deposit/withdraw | Exists in both | `/api/deposit`, `/api/withdraw`, `/api/payments/{id}/refresh` | `DepositModal`, `WalletView` |
| Airtel Money, Bank, Card rails | UI only | Not in GitHub backend | Preserved in `mockAdapter`; `backendAdapter` returns `501` explicitly |
| Community Market Suggestions | UI only | Planned (`/api/suggestions*`) | Preserved in `SuggestionsView` & `AdminSuggestionsView` via `mockAdapter` |
| Watchlist & Browser Price Alerts | UI only | Planned (`/api/preferences/watchlist`, `/api/alerts`) | Persisted in `localStorage` + Web Notifications API |
| Public NBA Games / Detail / Standings (SportScore cache) | Exists in both | `GET /api/nba/games`, `GET /api/nba/games/{game_id}`, `GET /api/nba/standings` | Bound in `BackendAdapter` & `MockAdapter` (rich Kalshi-matched UI remains in `NbaHubView`/`NbaGameDetailView`) |
| Regional Leagues, Weather & Farming, Finance, and Companies hubs | UI only | Not in GitHub backend (planned `/api/sports/leagues`, `/api/hubs/*`) | `LeagueHubView`, `WeatherHubView`, `FinanceHubView`, `CompaniesHubView` (local mock data) |
| Partner Read-Only API (`/api/v1/markets*`) | Backend only (external consumers) | `GET /api/v1/markets`, `GET /api/v1/markets/{id}` (Bearer API key) | Keys managed via `AdminOpsView` -> `Integrations & 2FA`; browser UI uses `/api/markets*` |
| WebSocket stream & external MoMo webhooks | Missing entirely (spec ready) | Planned (`/ws/exchange`, `/api/webhooks/momo/*`) | `RealtimeClient` WS support + `WEBHOOK_CONTRACTS` |

---

## 4. Verification & Activation

- **Frontend / Integration Tests (Verified in this runtime):**
  ```bash
  bun test
  npm run build
  npm run lint
  ```
- **UI Cutover Status (`VITE_API_MODE=backend`):**
  - **Directly wired in UI components (`services.core.*` / `services.notifications.*`):**
    - `App.tsx`: initial markets, events, cookie session (`/api/me`), recent payments, and live notifications (`/api/notifications`) hydration; realtime `market.price_changed` sync; auth (`login`/`register`/`adminLogin`/`logout`); `PortfolioView` order cancellation (`DELETE /api/orders/{id}`); `WalletView` & `DepositModal` (`deposit`, `withdraw`, `refreshPayment`, `setDepositLimit`, irreversible `selfExclude` guard).
    - `BetTicket.tsx` (via `ExchangeServicesContext`): live `quickBet`, `placeOrder` (limit), and `cashout` with inline backend error banner and authoritative account + market refresh.
    - `AccountView.tsx`: `getMe`, phone verification, KYC, and self-exclusion.
    - `AuthView.tsx`: password reset request & confirm, plus admin TOTP sign-in.
    - `MarketDetailView.tsx`: `getMarketDetail` on mount in `backend` mode (hydrating live `book` depth, `history` chart points, derived bid/ask spread, governance, clarifications, and audit trail) and `fileDispute`.
    - `AdminOpsView.tsx`: all 7 operational tabs (KYC, market lifecycle/edit/clone/import + NBA bulk publish, determinations/disputes/adjustments + pending bulk approval, users/RBAC, finance/audit, risk/liquidity + NBA live position cap, data sources + sync/live/runs, connectors/webhooks/API keys/TOTP + rotate, and team logos toggle).
  - **Bound in `BackendAdapter` for optional UI expansion (98 of 102 `/api/*` routes bound in `BackendAdapter`):** `quoteBuy`, `quoteCashout`, `getPortfolio`, `getNbaGames`, `getNbaGame`, and `getNbaStandings`.
  - **Handled by infrastructure / external consumers (remaining 4/102 routes):** `GET /api/csrf` (`HttpClient`), `GET /api/markets/stream` (`RealtimeClient`), `GET /api/v1/markets` and `GET /api/v1/markets/{market_id}` (external Partner API keys managed in `AdminOpsView`).
- **Backend Activation (from a local clone of `https://github.com/twahih/esekoko.git`):**
  ```bash
  git clone https://github.com/twahih/esekoko.git
  cd esekoko
  pip install -r requirements.txt
  python -m pytest
  uvicorn --factory app.main:create_app --port 8000
  ```
- **Frontend Backend Mode Env Vars:**
  ```bash
  VITE_API_MODE=backend
  VITE_API_BASE_URL=http://localhost:8000
  VITE_REALTIME_TRANSPORT=sse
  ```
- **Note on Python tests:** `fastapi` and `pytest` are not preinstalled in this Node container (`No module named pytest`, `ModuleNotFoundError: No module named 'fastapi'`), so Python `pytest` (10 test files in `tests/`) must be run in a Python environment after `pip install -r requirements.txt`.

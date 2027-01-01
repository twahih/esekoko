# 01 — Existing Implementation Inventory (Code-Level Verification)

Every module, endpoint group, database schema component, and frontend surface inspected in this repository is inventoried below based strictly on code read on disk.

---

## 1. Backend Architecture (`app/`)

| File | LOC (approx.) | Core Responsibilities | Implemented Status | Key Observations |
|---|---|---|---|---|
| `app/config.py` | ~85 | Typed `Settings` dataclass from env (`ISOKO_MODE`, `ISOKO_DB`, `CSRF_REQUIRED`, `COOKIE_SECURE`, `CONNECTOR_SECRET_KEY`, `BACKUP_DIRECTORY`, `PORT`, etc.). | **Complete** | Defaults to `mode="play"`, `db_path="isoko.db"`, `csrf_required=1`. Rejects `mode="real"` without verified payment/SMS/connector secret keys at startup (`main.py`). |
| `app/db.py` | ~420 | SQLite connection factory (`WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=10000`), `tx(con)` `BEGIN IMMEDIATE` context manager, base 27-table DDL + `schema_migrations`, append-only triggers (`market_audit`, `admin_audit`), `health()`. | **Complete** (with 1 bug) | **Gap:** `health()` runs `SELECT ... FROM users WHERE is_bot=0`, hiding Liquidity Bot ledger/balance discrepancies (`db.py`). |
| `app/migrations.py` | ~480 | Sequential forward migrations `1` through `8` adding 10 tables (`sync_runs`, `sync_jobs`, `games`, `market_links`, `data_sources`, etc.), trilingual columns (`_rw`, `_en`, `_fr`), TOTP columns, `nba_live_position_limit`, team names, and `live_minute`. | **Complete** | Verified migration structure; runtime execution not verified here due to missing `pytest` in container (`tests/test_migrations.py`, `tests/test_phase6.py`). |
| `app/engine.py` | ~530 | Integer order matching (`PAYOUT=100`, prices `1..99`, `FEE=1`), `place()`, `cancel()`, `quick_bet()`, `cashout()`, `resolve()` (`yes`/`no`/`void`), `rebalance()`, `reserved()`, `bot_tick()`. | **Complete** (Core) | Inline Yes+No pair netting (`_take()`), self-order cancellation (`_cancel_crossing_self()`), strict single-writer `db.tx`, settlement rowcount guard. Missing GTC sell-from-position & cost basis tracking. |
| `app/lifecycle.py` | ~500 | 9-state market machine (`draft`, `scheduled`, `open`, `paused`, `closed`, `determined`, `disputed`, `settled`, `voided`), `schedule()`, `open_market()`, `pause()`, `resume()`, `close_market()`, `propose_determination()`, `approve_determination()`, `reject_determination()`, `file_dispute()`, `resolve_dispute()`, `propose_adjustment()`, `approve_adjustment()`, `clarify()`, `tick()`. | **Complete** | Enforces 2-admin non-self-approval, trade conflict-of-interest check (admins with positions/orders cannot propose/approve/dispute-resolve), immutable audit logs, and overdue-determination `void_due` flag. |
| `app/main.py` | 4,031 | FastAPI app factory (`create_app`), middleware (security headers, CSP, X-Request-ID, IP rate limiter), 102 `/api/*` routes + 3 static/SPA routes, background `lifecycle_worker`, NBA auto-market generator, SSE `/api/markets/stream`, CSV import, RBAC & TOTP auth. | **Partial** (Feature-rich, concurrency & route bugs) | **Bugs:** `lifecycle_worker` holds `db.tx` during HTTP I/O; `GET /api/nba/games?date=` slices epoch float as string; `close_or_pause_game_market` cancels all open orders on pause; `/api/markets/{id}` omits real trade tape. |
| `app/connectors.py` | ~400 | AES-GCM/Fernet secret encryption (`CONNECTOR_SECRET_KEY`), SSRF IP/DNS blocking (`fetch_safe`), `generic_http_json` connector execution + proposals, HMAC-SHA256 webhook queue (`enqueue_webhook_event`, `process_webhook_deliveries`), partner API keys (`esekoko_` prefix, SHA-256 hash). | **Broken** (Webhooks) | **Critical Bug (`connectors.py:355-358`):** `process_webhook_deliveries` calls `fetch_safe(row["url"], headers=...)` (an HTTP `GET` omitting `row["payload"]`) instead of `POST` with payload. |
| `app/sources/registry.py` | ~60 | Source registry supporting `"dummy"` and `"sportscore"`. | **Complete** | Clean extensible pattern; currently only 1 live external provider implemented. |
| `app/sources/sportscore.py` | ~220 | HTTP client for `sportscore.com/api/v1/basketball/*`, `Retry-After` bounded backoff, normalizers for matches, box scores, periods, standings. | **Partial** | Works against SportScore basketball endpoints & test fixtures; cron job in `main.py` hardcodes `national-basketball-association` only. |
| `app/payments.py` | ~180 | `FakePayments` (instant play-money), `MoMoPayments` (MTN MoMo Collection & Disbursement via synchronous `httpx`, OAuth token fetch + polling). | **Partial** | Live MTN MoMo path marked `"unverified"` in connector registry; no server-to-server webhook callback receiver; synchronous `httpx` blocks caller/worker. |
| `app/sms.py` | ~45 | `FakeSms` (`123456` demo) and `UnverifiedSms` (raises `RuntimeError`). | **Missing** (Real SMS) | No real SMS gateway provider implemented for Rwanda phone OTP or password reset. |
| `app/admin.py` | ~80 | CLI utilities (`make-admin`, `demo`, `reset-demo`, `export-translations`, `import-translations`). | **Complete** | Blocks `demo` commands when `ISOKO_MODE=real`. |
| `app/backups.py` | ~70 | SQLite `con.backup()` online snapshot + gzip + restore utility. | **Complete** | Not scheduled automatically inside worker/cron unless externally invoked. |
| `app/seed.py` & `app/demo.py` | ~450 | Initial Rwanda play-money markets & events (`seed.markets`) with Kigali CPI, BNR CBR, Rwanda Premier League, Kigali temperatures, plus demo trader/admin accounts. | **Complete** | Play-money only; blocked in `real` mode. |
| `app/translations.py` & `app/branding.py` | ~180 | CSV export/import for trilingual reviews (`rw`/`en`/`fr`) and `/brand-assets/tokens.css` serving from `esekoko-brand/`. | **Complete** | Tested in `tests/test_locales.py`, `tests/test_translations.py`. |

---

## 2. Database Schema Inventory (`app/db.py` + `app/migrations.py`)

SQLite WAL database with **38 tables** across core exchange accounting, governance, external feeds, and auth:

- **Core Users, Auth & Sessions (5):** `users`, `sessions`, `phone_verifications`, `password_resets`, `notifications`.
- **Markets, Events & Governance (9):** `events`, `markets`, `market_clarifications`, `determinations`, `disputes`, `settlement_adjustments`, `market_audit` (append-only trigger), `admin_audit` (append-only trigger), `translation_reviews`.
- **Trading & Financial Ledger (7):** `orders`, `positions`, `trades`, `system_accounts` (`collateral`, `fees`, `external`), `ledger`, `payments`, `user_market_limits`.
- **Bot & Risk Settings (3):** `liquidity_settings` (singleton + market maker config), `liquidity_markets`, `meta`.
- **Integrations, Sports Cache & Webhooks (14):** `connectors`, `connector_runs`, `connector_proposals`, `webhooks`, `webhook_deliveries`, `api_keys`, `data_sources`, `sync_jobs`, `sync_runs`, `games`, `game_details`, `standings`, `market_links`, `schema_migrations`.

---

## 3. API Surface Inventory (`app/main.py`)

- **102 `/api/*` endpoints** (+ 3 static/SPA routes `/brand-assets/tokens.css`, `/`, `/{path:path}`):
  - **Public / Discovery / Partner API / Streaming (12):** `GET /api/csrf`, `GET /api/config`, `GET /api/health`, `GET /api/markets`, `GET /api/markets/{id}`, `GET /api/events`, `GET /api/markets/stream` (SSE), `GET /api/v1/markets`, `GET /api/v1/markets/{id}`, `GET /api/nba/games`, `GET /api/nba/games/{id}`, `GET /api/nba/standings`.
  - **Auth / Account / Notifications (13):** `POST /api/register`, `POST /api/login`, `POST /api/logout`, `POST /api/phone-verification/start`, `POST /api/phone-verification/verify`, `POST /api/password-reset/request`, `POST /api/password-reset/confirm`, `GET /api/me`, `GET /api/portfolio`, `GET /api/notifications`, `POST /api/kyc`, `POST /api/limits/deposit`, `POST /api/limits/exclude`.
  - **Trading / Payments / Disputes (10):** `POST /api/quote`, `POST /api/quote/cashout`, `POST /api/orders`, `DELETE /api/orders/{id}`, `POST /api/quick-bets`, `POST /api/positions/cashout`, `POST /api/deposit`, `POST /api/withdraw`, `POST /api/payments/{id}/refresh`, `POST /api/markets/{id}/disputes`.
  - **Admin Ops & Governance (67):** Admin login/TOTP (`4`), Dashboard/KYC/Reconcile (`4`), Market CRUD/Import/Lifecycle (`11`), Determinations/Disputes/Adjustments/Clarifications/Bulk (`9`), NBA Auto-Publish & Live Risk (`3`), Liquidity Bot (`3`), Users/RBAC (`6`), Finance/Risk/Settings/Audit (`7`), Data Sources (`7`), Connectors (`7`), Webhooks (`3`), Partner API Keys (`3`).

---

## 4. Frontend Architecture (`frontend/src/`)

- **Dual-Adapter Layer:**
  - `ExchangeServicesContext.tsx` + `api/services.ts` + `api/config/featureFlags.ts` route operations to either `MockAdapter` (`mockAdapter.ts`, `2,446` lines) or `BackendAdapter` (`backendAdapter.ts`, binding `98/102` FastAPI endpoints via `HttpClient` with automatic CSRF fetch/retry).
  - `RealtimeClient` (`api/realtime/realtimeClient.ts`) listens for named `markets` SSE frames on `/api/markets/stream` with polling fallback (`10s`), deduplicating event IDs. Note: WebSocket URL config (`VITE_WS_URL`) points to `/ws/exchange`, which does not exist in FastAPI.
  - `syncBackendState.ts` hydrates `App.tsx` React state from `/api/me`, `/api/markets`, `/api/events`, and `/api/notifications`.
- **Truly Backend-Integrated Views:**
  - `HomeView.tsx` (filtering/search/categories for core `/api/markets` & `/api/events`)
  - `MarketDetailView.tsx` (`getMarketDetail`, live order book depth, `StepLineChart`, clarifications, audit trail, dispute submission)
  - `BetTicket.tsx` (`quickBet`, `placeOrder`, `cashout` on standard `/api/markets` binary contracts)
  - `PortfolioView.tsx` (positions, open orders + cancel, ledger filter)
  - `WalletView.tsx` & `DepositModal.tsx` (play-money/MoMo deposit, withdraw, payment refresh, daily deposit limit)
  - `AccountView.tsx` & `AuthView.tsx` (profile, KYC submission, phone verification, password reset, self-exclusion, admin TOTP login)
  - `AdminOpsView.tsx` (7 operational tabs mapped to all 67 admin APIs, including bulk determinations, NBA publish, SportScore sync, RBAC, ledger CSV export, TOTP rotation, webhook/key provisioning)
- **Partially Integrated or Purely Local/Mocked Views:**
  - `NbaHubView.tsx` & `NbaGameDetailView.tsx`: Uses `/api/nba/games` and `/api/nba/standings` via `nbaBackendBridge.ts` when enabled, **but** falls back to `nbaMockData.ts` (`34` mock games) and hardcodes mock Spreads, Totals, Ranges, Team Totals, Player Props, Game Lines, Awards, Playoff Bracket, Live Chat comments, Watchlist, and `"December 2026"` UI copy. Only the **Home team moneyline** passes `backendMarketId`; away team & all props have `backendMarketId: undefined`.
  - `NbaTradeTicket.tsx`: Places real backend orders **only** when `selection.backendMarketId` is defined; otherwise emits a fake local toast (`"Order submitted"`) with zero ledger/position persistence. Combos (`handlePlaceCombo`) are 100% mocked toasts. Exposes `FOK` and `post_only` controls that are silently dropped (`lines 308, 317`) before calling FastAPI.
  - `LeagueHubView.tsx` (`leaguesData.ts`), `WeatherHubView.tsx` (`weatherData.ts`), `FinanceHubView.tsx` (`financeData.ts`), `CompaniesHubView.tsx` (`companiesData.ts`): **100% client-side static mock catalogs** (`backendMarketId` never attached).
  - `SuggestionsView.tsx` & `AdminSuggestionsView.tsx`: **100% `localStorage`** (`suggestions.ts`), completely disconnected from FastAPI (`liveSuggestions: false`).
  - `NotificationsDrawer.tsx` (Price Alerts tab) & `PriceAlertModal.tsx`: **100% `localStorage`** (`priceAlerts.ts`).

---

## 5. Deployment & Build Tooling

- **Docker Stack (`Dockerfile`, `docker-compose.yml`, `Caddyfile`):** Multi-stage build (`node:22-alpine` -> `python:3.14-slim`), single container running `uvicorn --factory app.main:create_app --port 8000` fronted by Caddy 2 TLS reverse proxy. Single `isoko-data` Docker volume stores `/data/isoko.db` and `/backups`.
- **Vite / Express Dev Proxy (`frontend/server.ts`, `frontend/vite.config.ts`):** `--backend` flag proxies `/api`, `/brand-logo`, `/brand-assets` cleanly from `:3000` to FastAPI `:8000` with SSE flush support (`res.flushHeaders()`). Static assets in `frontend/public/` build cleanly into `frontend/dist/`. *(Note: root `/public/assets/aistudio/*` holds user chat upload attachments outside `frontend/public` and is not needed at runtime.)*

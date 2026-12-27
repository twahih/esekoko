# Isoko / eSokoko — Backend Integration Readiness & Feature Parity

This document captures the full discovery, parity mapping, integration architecture, real-time transport design, and activation guide connecting the redesigned Esekoko Markets frontend (`src/`) with the updated FastAPI backend (`/temp_esekoko`, pulled from `https://github.com/twahih/esekoko.git`).

> **Play-Money Safety Invariant:** Real-money mode (`ISOKO_MODE=real` / `realMoneyEnabled`) remains strictly disabled (`playMoneyOnly: true`). No real-money deposits, withdrawals, payouts, or secrets are exposed in the frontend.

---

## 1. GitHub Backend Inventory (`/temp_esekoko`, 79 HTTP + SSE Endpoints)

- **Runtime:** Python FastAPI (`app/main.py`), SQLite WAL mode (`app/db.py`), `asyncio` 1-second lifecycle worker (`app/lifecycle.py`), `httpx` payment adapter (`app/payments.py`), encrypted connector storage, HMAC-SHA256 webhook signing, and TOTP 2FA verification.
- **Security Controls:**
  - `HttpOnly` `SameSite=Strict` session cookies + CSRF protection (`GET /api/csrf` paired with `X-CSRF-Token` on all mutating `POST`/`PUT`/`PATCH`/`DELETE` requests).
  - Admin RBAC roles (`owner`, `market_creator`, `resolver`, `support`, `finance`, `read_only`) + TOTP two-factor authentication.
  - Append-only SQLite triggers on `market_audit` and `admin_audit`.
- **Complete 79-Endpoint Inventory (`temp_esekoko/app/main.py`):**
  - **Public, Security & Streaming (9):** `GET /api/csrf`, `GET /api/config`, `GET /api/health`, `GET /api/markets`, `GET /api/v1/markets`, `GET /api/v1/markets/{market_id}`, `GET /api/events`, `GET /api/markets/stream` (SSE named `markets` frames), `GET /api/markets/{market_id}`.
  - **Auth, Phone Verification, Password Reset & Account (13):** `POST /api/register`, `POST /api/login`, `POST /api/logout`, `POST /api/phone-verification/start` (demo code `123456`), `POST /api/phone-verification/verify`, `POST /api/password-reset/request`, `POST /api/password-reset/confirm`, `GET /api/me`, `GET /api/portfolio`, `GET /api/notifications`, `POST /api/kyc`, `POST /api/limits/deposit`, `POST /api/limits/exclude`.
  - **Trading, Payments & Disputes (10):** `POST /api/quote`, `POST /api/quote/cashout`, `POST /api/orders`, `POST /api/quick-bets`, `POST /api/positions/cashout`, `DELETE /api/orders/{order_id}`, `POST /api/deposit`, `POST /api/withdraw`, `POST /api/payments/{payment_id}/refresh`, `POST /api/markets/{market_id}/disputes`.
  - **Admin Auth, Dashboard, KYC & Market Lifecycle (19):** `POST /api/admin/login` (supports `totp_code`), `GET /api/admin/me`, `POST /api/admin/totp/setup`, `POST /api/admin/totp/enable`, `GET /api/admin/overview`, `GET /api/admin/dashboard`, `POST /api/admin/kyc/{user_id}/{decision}`, `POST /api/admin/reconcile`, `GET /api/admin/markets`, `POST /api/admin/markets`, `PUT /api/admin/markets/{market_id}`, `POST /api/admin/markets/{market_id}/clone`, `POST /api/admin/markets/import`, `POST /api/admin/events`, `POST /api/admin/markets/{market_id}/schedule`, `POST /api/admin/markets/{market_id}/open`, `POST /api/admin/markets/{market_id}/pause`, `POST /api/admin/markets/{market_id}/resume`, `POST /api/admin/markets/{market_id}/close`.
  - **Two-Admin Governance & Liquidity Bot (10):** `POST /api/admin/markets/{market_id}/clarifications`, `POST /api/admin/markets/{market_id}/determine`, `POST /api/admin/markets/{market_id}/determinations/{det_id}/approve`, `POST /api/admin/markets/{market_id}/determinations/{det_id}/reject`, `POST /api/admin/markets/{market_id}/disputes/{dispute_id}`, `POST /api/admin/markets/{market_id}/adjustments`, `POST /api/admin/markets/{market_id}/adjustments/{adj_id}/approve`, `GET /api/admin/liquidity`, `POST /api/admin/liquidity/markets`, `POST /api/admin/liquidity/kill`.
  - **Admin Users, RBAC, Finance, Risk, Connectors, Webhooks, API Keys & Audit (18):** `GET /api/admin/roles`, `POST /api/admin/users/{user_id}/role`, `GET /api/admin/users`, `GET /api/admin/users/{user_id}`, `POST /api/admin/users/{user_id}/limits`, `POST /api/admin/users/{user_id}/suspend`, `GET /api/admin/finance`, `GET /api/admin/risk`, `POST /api/admin/risk/limits`, `POST /api/admin/risk/emergency-stop`, `GET /api/admin/settings`, `GET /api/admin/audit`, `GET /api/admin/connectors`, `POST /api/admin/connectors`, `PUT /api/admin/connectors/{connector_id}`, `POST /api/admin/connectors/{connector_id}/test`, `POST /api/admin/connectors/{connector_id}/run`, `GET /api/admin/connectors/{connector_id}/runs`, `GET /api/admin/connectors/proposals`, `GET /api/admin/webhooks`, `POST /api/admin/webhooks`, `POST /api/admin/webhooks/{webhook_id}/test`, `GET /api/admin/api-keys`, `POST /api/admin/api-keys`, `DELETE /api/admin/api-keys/{key_id}`.

---

## 2. Current Redesigned UI Inventory (`src/`)

- **Routes (`ActiveRoute` in `src/types.ts`):** `home`, `event`, `market`, `suggestions`, `admin-suggestions`, `admin-ops`, `portfolio`, `wallet`, `account`, `auth` (`signin` | `signup` | `reset` | `signout` | `admin-login`), `legal` (`terms` | `rules` | `privacy` | `responsible-play`).
- **Newly Adopted Views & Components:**
  - `src/components/AuthView.tsx`: Full-page Sign-In, Sign-Up, Password Reset, Admin TOTP Sign-In (`admin-login`), and Sign-Out confirmation/re-auth screen while retaining instant `AuthModal` quick triggers for trading workflows.
  - `src/components/LegalView.tsx`: Dedicated legal pages (`/terms`, `/rules`, `/privacy`, `/responsible-play`) wired into both the desktop Footer and `AccountDrawer`.
  - `src/components/AccountView.tsx`: Now includes SMS/demo `123456` phone verification, 16-digit Rwandan KYC submission, self-exclusion days, and responsible daily deposit limits.
  - `src/components/AdminOpsView.tsx`: Full 7-tab operations portal (`Overview & KYC`, `Markets & Lifecycle` with inline Edit/Clone/CSV Import, `Determinations & Disputes`, `Users & RBAC`, `Finance & Audit` with `isoko-ledger.csv` export, `Risk & Liquidity` with Emergency Stop and surveillance flags, `Integrations & 2FA` with Connectors, Signed Webhooks, Read-Only Partner API Keys, and TOTP 2FA).
- **Localization:** 303 keys in exact parity across `en`, `rw`, and `fr`.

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
| Admin TOTP 2FA, Dashboard, Users, RBAC & Finance CSV | Backend only (now integrated) | `/api/admin/{login,me,totp/*,dashboard,users*,roles,finance,audit}` | `AuthView` (`admin-login`) & `AdminOpsView` (7 tabs) |
| Market Edit, Clone & CSV Bulk Import | Backend only (now integrated) | `PUT /api/admin/markets/{id}`, `.../clone`, `.../import` | `AdminOpsView` -> `Markets & Lifecycle` |
| Risk Limits, Emergency Stop & Surveillance | Backend only (now integrated) | `/api/admin/risk*`, `/api/admin/liquidity*` | `AdminOpsView` -> `Risk & Liquidity` |
| Connectors, Webhooks & Partner API Keys | Backend only (now integrated) | `/api/admin/{connectors*,webhooks*,api-keys*}` | `AdminOpsView` -> `Integrations & 2FA` |
| Two-admin determinations, disputes & adjustments | Exists in both | `/api/markets/{id}/disputes`, `/api/admin/markets/{id}/*` | `MarketDetailView` & `AdminOpsView` |
| MTN MoMo deposit/withdraw | Exists in both | `/api/deposit`, `/api/withdraw`, `/api/payments/{id}/refresh` | `DepositModal`, `WalletView` |
| Airtel Money, Bank, Card rails | UI only | Not in GitHub backend | Preserved in `mockAdapter`; `backendAdapter` returns `501` explicitly |
| Community Market Suggestions | UI only | Planned (`/api/suggestions*`) | Preserved in `SuggestionsView` & `AdminSuggestionsView` via `mockAdapter` |
| Watchlist & Browser Price Alerts | UI only | Planned (`/api/preferences/watchlist`, `/api/alerts`) | Persisted in `localStorage` + Web Notifications API |
| WebSocket stream & external MoMo webhooks | Missing entirely (spec ready) | Planned (`/ws/exchange`, `/api/webhooks/momo/*`) | `RealtimeClient` WS support + `WEBHOOK_CONTRACTS` |

---

## 4. Verification & Activation

- **Frontend / Integration Tests (Verified in this runtime):**
  ```bash
  bun test
  npm run build
  npm run lint
  ```
- **Backend Activation (`temp_esekoko`):**
  ```bash
  cd temp_esekoko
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
- **Note on Python tests:** `fastapi` and `pytest` are not preinstalled in this Node container (`ModuleNotFoundError: No module named 'fastapi'`), so Python `pytest` was not run here; run it in a Python environment after `pip install -r temp_esekoko/requirements.txt`.

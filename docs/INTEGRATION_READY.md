# Isoko / Esekoko — v2 Backend Integration Readiness & Feature Parity

> **V3 migration note (27 December 2026):** the active visual source of truth
> for this repository is `esekoko-markets_v3/` (the source requested in the
> current migration task). Its application source is installed in `frontend/`.
> This document predates that replacement and the v2 claims below must not be
> used as the authoritative v3 inventory.

## Verified v3 migration status

| Area | Status |
|---|---|
| Frontend clean install | Verified — `npm ci` passes |
| Frontend production build | Verified — TypeScript and Vite build pass |
| Frontend integration tests | Verified — 10 Bun tests pass |
| Backend pytest | Verified — 87 tests pass |
| Dedicated auth routes | Implemented — `/login`, `/signup`, `/reset`, `/logout`, `/admin/login` |
| Unsigned market-shell gating | Implemented — unsigned `/` routes to sign-in and protected UI is withheld |
| Live backend browser journey | Partial — sign-up, signed-in shell and sign-out routes were exercised; full trade/admin matrix remains outstanding |
| Docker Compose | Blocked in this environment — Docker CLI/config are available, but the Desktop Linux engine/pipe is not running |

## V3 feature/endpoint audit matrix (current)

| Feature | Backend | Treatment |
|---|---|---|
| Register/login/logout/current user | FastAPI | Integrated in backend adapter; browser signup/sign-out verified |
| Market/event discovery and detail | FastAPI | Integrated/adapter mapping; live browser shell verified |
| Portfolio/positions/ledger | FastAPI | Integrated in backend adapter; not fully browser-verified |
| Quote/quick bet/limit/cancel/cash-out | FastAPI | Integrated contracts; not fully browser-verified |
| Disputes/lifecycle/admin governance | FastAPI | Integrated contracts; not fully browser-verified |
| MTN MoMo | FastAPI/provider architecture | Connect only supported statuses; unsupported rails must remain unavailable |
| Suggestions/watchlist/notifications/alerts | Backend support varies | Mock/local unless a verified route exists; UI must not present mock activity as live |
| WebSockets | Frontend transport support present; server route not verified | Planned/unsupported until a live endpoint is verified |
| SSE | FastAPI `/api/markets/stream` exists | Direct ASGI test verifies first SSE snapshot; browser realtime verification incomplete |
| Polling | Frontend fallback | Implemented/verify against live backend |

## Local run

From the repository root:

```powershell
python -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000
```

Build the frontend first:

```powershell
cd frontend
npm ci
npm run build
```

The FastAPI application serves `frontend/dist/` and SPA fallback routes.
Frontend mock mode is explicit: set `VITE_API_MODE=mock`. Backend mode is the
safe default.

**Visual source of truth:** `esekoko-markets_v2/`. The target frontend is
`frontend/`. The migration in this branch replaces the earlier frontend source.

This document captures the full discovery, parity mapping, integration architecture, real-time transport design, webhook contracts, and activation guide connecting the redesigned frontend (`src/`) with the existing FastAPI backend (`/temp_esekoko`, cloned from `https://github.com/twahih/esekoko.git`).

> **Play-Money Safety Invariant:** Real-money mode (`ISOKO_MODE=real` / `realMoneyEnabled`) remains strictly disabled. No real-money deposits, withdrawals, payouts, or secrets are exposed in the frontend.

---

## 1. GitHub Backend Inventory (`/temp_esekoko`)

- **Runtime:** Python FastAPI (`app/main.py`), SQLite WAL mode (`app/db.py`), `asyncio` 1-second lifecycle worker (`app/lifecycle.py`), `httpx` payment adapter (`app/payments.py`).
- **Database Schema (14 tables + append-only triggers):**
  - `meta`, `users` (with `is_admin`, `is_bot`, `kyc_status`, `nid_hash`, `nid_last4`, `balance`, `deposit_limit`, `excluded_until`), `sessions` (HttpOnly strict cookie token hashes)
  - `events` (with `mutually_exclusive`), `markets` (lifecycle status, policies, `void_due`, `outcome`, `evidence`)
  - `orders`, `trades`, `positions`, `system_accounts` (`collateral`, `fees`), `ledger`, `payments`
  - `market_makers` (per-market config + `loss_used`), `determinations`, `disputes` (unique open dispute per user), `market_clarifications`, `market_audit` (append-only SQLite UPDATE/DELETE abort triggers), `settlement_adjustments`
- **All 42 Existing HTTP Endpoints:**
  - Public: `GET /api/config`, `GET /api/markets`, `GET /api/events`, `GET /api/markets/{id}`
  - Identity & Limits: `POST /api/register`, `POST /api/login`, `POST /api/logout`, `GET /api/me`, `POST /api/kyc`, `POST /api/limits/deposit`, `POST /api/limits/exclude`
  - Trading: `POST /api/quote`, `POST /api/quote/cashout`, `POST /api/orders`, `POST /api/quick-bets`, `POST /api/positions/cashout`, `DELETE /api/orders/{id}`
  - Money & Disputes: `POST /api/deposit`, `POST /api/withdraw`, `POST /api/payments/{id}/refresh`, `POST /api/markets/{id}/disputes`
  - Admin Ops: `GET /api/admin/overview`, `POST /api/admin/kyc/{id}/{decision}`, `POST /api/admin/reconcile`
  - Admin Lifecycle: `GET /api/admin/markets`, `POST /api/admin/markets`, `POST /api/admin/events`, `POST /api/admin/markets/{id}/{schedule|open|pause|resume|close|clarifications}`
  - Two-Admin Governance: `POST /api/admin/markets/{id}/determine`, `POST /api/admin/markets/{id}/determinations/{det_id}/{approve|reject}`, `POST /api/admin/markets/{id}/disputes/{dispute_id}`, `POST /api/admin/markets/{id}/adjustments`, `POST /api/admin/markets/{id}/adjustments/{adj_id}/approve`
  - Liquidity Bot: `GET /api/admin/liquidity`, `POST /api/admin/liquidity/markets`, `POST /api/admin/liquidity/kill`

---

## 2. Current Redesigned UI Inventory (`src/`)

- **Routes:** `home`, `event`, `market`, `suggestions`, `admin-suggestions`, `admin-ops` (newly wired), `portfolio`, `wallet`, `account`
- **Visual System:** Schibsted Grotesk, Ink `#08140F`, Green `#00875F`, Mint `#2EE6A6` (dark primary), Yes `#1763D6`/`#6FA8FF`, No `#C22F6B`/`#FF8DBB`, `tabular-nums`, crisp 1px borders, Framer Motion transitions.
- **Navigation:** Kalshi-matched web top-right hamburger dropdown (3 circular green quick actions + clean text links) and mobile top-left full-screen sheet (circular close `X`, avatar header, 3 rounded-square tiles, icon-and-chevron rows).
- **Localization:** 310 keyed strings in exact parity across `en`, `rw`, and
  `fr` (53 base locale entries plus 257 ExtraMessages entries).

---

## 3. Feature-Parity Matrix

| Feature Area | Category | Backend Support | UI / Adapter Support |
|---|---|---|---|
| Market & event discovery | Exists in both | `GET /api/markets`, `/api/events` | `HomeView`, `backendAdapter` & `mockAdapter` |
| Order book, limit orders, quick bets, cashout | Exists in both | `/api/quote*`, `/api/orders`, `/api/quick-bets`, `/api/positions/cashout` | `BetTicket`, `MarketDetailView`, both adapters |
| Auth, registration, session cookies | Exists in both | `/api/register`, `/api/login`, `/api/logout`, `/api/me` | `AuthModal`, `AccountView`, `HttpClient` (`credentials: 'include'`) |
| Daily deposit limit & break/pause | Partially supported | Lower-only `/api/limits/deposit`, `/api/limits/exclude` | `AccountView`, `WalletView` (both adapters) |
| MTN MoMo deposit/withdraw | Exists in both | `/api/deposit`, `/api/withdraw`, `/api/payments/{id}/refresh` | `DepositModal`, `WalletView` |
| Airtel Money, Bank, Card rails | UI only | Not in GitHub backend | Preserved in `mockAdapter`; `backendAdapter` returns `501` explicitly |
| KYC submission & admin approval | Backend only (now integrated) | `POST /api/kyc`, `POST /api/admin/kyc/{id}/{decision}` | Integrated into `AccountView` & `AdminOpsView` |
| Self-exclusion (days) | Backend only (now integrated) | `POST /api/limits/exclude` | Integrated into `AccountView` |
| Payment reconciliation & system accounts | Backend only (now integrated) | `GET /api/admin/overview`, `POST /api/admin/reconcile` | Integrated into `AdminOpsView` |
| Draft market creation & lifecycle controls | Backend only (now integrated) | `/api/admin/markets*` | Integrated into `AdminOpsView` |
| Two-admin determination, approval, rejection | Backend only (now integrated) | `/api/admin/markets/{id}/determine`, `.../approve|reject` | Integrated into `AdminOpsView` (enforces distinct admins) |
| User dispute filing & admin resolution | Backend only (now integrated) | `/api/markets/{id}/disputes`, `/api/admin/markets/{id}/disputes/{id}` | Integrated into `MarketDetailView` Timeline & `AdminOpsView` |
| Post-settlement ledger adjustments | Backend only (now integrated) | `/api/admin/markets/{id}/adjustments*` | Integrated into `AdminOpsView` |
| Liquidity bot & global kill switch | Backend only (now integrated) | `/api/admin/liquidity*` | Integrated into `AdminOpsView` |
| Community Market Suggestions | UI only | Planned (`/api/suggestions*`) | Preserved in `SuggestionsView` & `AdminSuggestionsView` behind `mockAdapter` |
| Notifications drawer | UI only | Planned (`/api/notifications`) | Preserved in `NotificationsDrawer` behind `mockAdapter` |
| Watchlist | UI only | Planned (`/api/preferences/watchlist`) | LocalStorage today |
| WebSockets / SSE live stream | Missing in backend (client ready) | Planned (`/ws/exchange`, `/api/stream/events`) | `RealtimeClient` ready with WS → SSE → Polling fallback |
| Provider webhook ingestion | Missing in backend (spec ready) | Planned (`/api/webhooks/*`) | Contracts documented in `WEBHOOK_CONTRACTS` |

---

## 4. Integration Architecture

```text
UI Components (HomeView, MarketDetailView, AccountView, AdminOpsView, ...)
        |
        v
useExchangeIntegration()  -->  ExchangeServices (src/api/services/index.ts)
                                  |
                  +---------------+---------------+
                  |                               |
          BackendAdapter                     MockAdapter
   (42 real FastAPI endpoints)        (Full local engine + ops store
    via centralized HttpClient         + scenario: normal|slow|error|empty)
                  |
        +---------+---------+
        |                   |
  RealtimeClient     Webhook Contracts
  (WS -> SSE ->      (server-to-server only;
   HTTP Polling)      no secrets in frontend)
```

---

## 5. Activating a Real Backend

1. Start the FastAPI server in play mode:
   ```bash
   cd temp_esekoko
   uvicorn --factory app.main:create_app --port 8000
   ```
2. Configure frontend environment variables (`.env` / hosting config):
   ```bash
   VITE_API_MODE=backend
   VITE_API_BASE_URL=http://localhost:8000
   VITE_REALTIME_TRANSPORT=auto
   ```
3. Configure CORS on FastAPI (`allow_credentials=True`, explicit origin) or proxy `/api/*` through `server.ts` so `SameSite=Strict` cookies flow cleanly.
4. When the backend adds `suggestions`, `notifications`, `multiRailPayments`, or `realtime` streams, toggle the corresponding flag in `src/api/config/featureFlags.ts` to `true` — zero UI component rewrites required.

## 6. Rollback & Safety Notes

- All integration files live cleanly under `src/api/`, `src/hooks/useExchangeIntegration.ts`, `src/components/AdminOpsView.tsx`, and `docs/`.
- Existing visual screens, animations, charts, and local trading math (`src/engine.ts`) remain completely intact.
- Setting `VITE_API_MODE=mock` (the default) immediately restores full standalone play-money operation with zero backend dependency.
- Note on Python tests: `pytest` is not installed in this Node runtime container, so `python -m pytest` could not be executed here; run it inside a Python environment with `pip install -r temp_esekoko/requirements.txt`.

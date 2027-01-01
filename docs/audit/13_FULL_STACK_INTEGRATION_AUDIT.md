# eSokoko Full-Stack Integration Audit

**Status:** Source inspection, automated checks, service startup, and a limited browser trade completed. This is not a certification of all exchange workflows.

## 1. Executive summary

The backend and frontend start together in backend mode against a disposable SQLite database. Health, OpenAPI, and the Vite `/api` proxy were reachable. The full backend suite passed before and after the integration changes. A real browser session registered synthetic users, authenticated, read persisted play-money balances, and executed a five-contract trade through the backend. The database then showed the corresponding trade, positions, cost basis, order-book state, and balanced ledger.

The browser trade uncovered an integration defect: the standard ticket could report no executable contracts while the backend had an executable ask. The frontend had discarded the market summary's `ask_yes`/`ask_no` and estimated the quote from local state instead of asking the backend. The frontend now retains backend asks and requests authoritative buy/cashout quotes; this was verified by placing an actual matching trade. Backend-mode payment-status handling was also corrected so a failed or unknown status is not shown as success.

Important limitations remain. Browser cancellation, cashout, dual-admin approval and settlement, final reload for both users, password reset, and account suspension were not completed. External payment rails, scheduled lifecycle work, and realtime order/portfolio push were not proven. Several hubs are clearly labeled sample data; watchlist and community-suggestion controls still operate through local UI state despite backend endpoints existing. No evidence here establishes production readiness or real-money functionality.

## 2. Environment and verification setup

- Windows; repository root `C:\Users\homer\OneDrive\Desktop\esekoko-markets`.
- Python environment: `.venv`; Python **3.14.5**.
- Verified package versions: FastAPI **0.169.1**, Pydantic **2.14.4**, HTTPX **0.29.0**, pytest **9.2.0**, cryptography **51.0.1**. SQLAlchemy is not used.
- Database: disposable SQLite file under `%TEMP%\esekoko-m3-audit-aca58438-b279-4603-974e-690e92193930\exchange.db`; `ISOKO_MODE=play`. The repository's default `isoko.db` was not used for browser testing.
- Backend startup used `uvicorn --factory app.main:create_app` on port 18080. The React/Vite backend-mode proxy was started separately.
- `GET /api/health`, `GET /openapi.json`, the frontend root, and frontend `/api/health` proxy returned HTTP 200. Health reported schema version 15 and healthy SQLite/ledger checks. Startup exercised the FastAPI lifespan hook; it did not prove scheduled job correctness.
- Baseline and post-change backend run: **148 passed, 0 failed, 0 errors, 0 skipped**. Python compile check passed.
- `npm run lint`: passed (TypeScript no-emit).
- `npm run build`: passed. Warnings, not failures: Vite's native config loader flags `__dirname` in `frontend/vite.config.ts`; the minified JS bundle exceeds Vite's 500 kB advisory threshold.
- No frontend test runner is configured in `package.json`; frontend unit tests were not run as part of this audit.
- Backend provider/network integrations were not pointed at production services. Real-money mode remains disabled.

Reproduction of verified checks from the repository root:

```powershell
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\python.exe -m compileall -q app tests
npm run lint
npm run build
```

For service startup, use two PowerShell terminals from the repository root. Set a new temporary DB path and play mode in terminal A:

```powershell
$env:ISOKO_DB = Join-Path $env:TEMP ('esekoko-local-audit-' + [guid]::NewGuid().ToString() + '.db')
$env:ISOKO_MODE = 'play'
$env:COOKIE_SECURE = '0'
$env:CSRF_REQUIRED = '1'
.\.venv\Scripts\python.exe -m uvicorn --factory app.main:create_app --host 127.0.0.1 --port 18080
```

In terminal B, start the backend-mode Vite proxy:

```powershell
$env:VITE_API_MODE = 'backend'
$env:BACKEND_URL = 'http://127.0.0.1:18080'
$env:PORT = '18000'
$env:DISABLE_HMR = 'true'
npm run dev
```

Verify `http://127.0.0.1:18080/api/health`, `http://127.0.0.1:18080/openapi.json`, `http://127.0.0.1:18000/`, and `http://127.0.0.1:18000/api/health`. Stop both processes with Ctrl+C and remove only the disposable database directory. This is a startup recipe, not an automated reproduction of the browser trade. Do not point this procedure at a production or personal database.

## 3. User journey verification matrix

“API/tests” means covered by source inspection and/or automated backend tests, not browser-verified in this audit.

| Journey | Evidence and result | Audit status |
|---|---|---|
| Registration and login | Three synthetic accounts were registered and logged in through the browser against the disposable backend; initial RWF 50,000 play balances were displayed. Registration/login routes and session-cookie handling are implemented in [`app/main.py`](../../app/main.py). | Browser-verified for registration/login only |
| Logout, session persistence, password reset | Backend routes and session APIs exist; a complete logout/re-login, password-reset, and post-reset invalidation browser sequence was not run. | Not browser-verified |
| Profile, KYC, trading limits, suspension | Backend endpoints and admin/user controls exist. No full user journey was performed. | API/source only |
| Wallet and transaction history | The UI labels transfers simulated/play-money. Backend deposit/withdraw/payment status routes exist in [`app/main.py`](../../app/main.py), but no external payment provider was connected. Browser payment callbacks were not exercised. | Partially verified; no real payment claim |
| Market discovery/detail/status | Seeded backend markets were loaded; a market detail/order book was opened in the browser. Startup returned 10 seeded markets. | Browser-verified for a seeded market |
| Categories, search, events, sources/resolution metadata | API and UI controls exist. The category hubs include local sample cards alongside backend-linked markets; a complete filter/source/resolution sweep was not performed. | Partial |
| YES/NO orders and matching | Two authenticated synthetic traders placed opposing orders; a five-contract match at RWF 50 was observed in the browser and persisted in SQLite. | Browser-verified, limited case |
| Quote, displayed quantity, costs and fees | The ticket previously used local state and understated executable quantity. It now fetches backend buy/cashout quotes in backend mode and holds submission until a usable quote is returned. The observed trade persisted five contracts, RWF 250 cost/collateral and RWF 5 fee per side. | Defect fixed and trade verified |
| Partial fills, resting orders and cancellation | Backend tests cover IOC partial fill and backend order routes in [`app/main.py`](../../app/main.py) include cancellation. A partially filled resting order and user-initiated cancellation were not completed in the browser. | API/tests only; browser cancellation unverified |
| Position limits, cashout, P&L | Backend tests exercise position-risk rules and cashout calculations; position rows and cost basis were observed after the browser trade. A cashout was not completed in the browser. | API/tests plus persisted position observation |
| Resolution, void, dispute, settlement and dual-admin | Routes and tests cover these backend workflows, including governance paths. No dual-admin browser resolution or settlement was performed. | API/tests only |
| Admin, TOTP, roles, audit, exports and bot | Admin APIs/UI and test coverage exist. No admin UI workflow or TOTP ceremony was performed. The user-provided TOTP helper was not run. | API/source only |
| Payment callback reconciliation | Callback endpoints in [`app/main.py`](../../app/main.py) and tests exist, but no live provider callback or real receiver was used. | Not externally verified |

### Browser trade evidence

The browser used three synthetic accounts and a disposable database; no credentials are included here. Two accounts each began with RWF 50,000. A YES/NO opposing order pair matched five contracts on seeded market ID 8 at YES price 50. The database showed one trade row for quantity 5; both involved users had five YES and five NO contracts with RWF 250 cost basis for each side. Each displayed balance was RWF 49,745 after RWF 250 collateral/cost and RWF 5 fee. The ledger sum was zero; system collateral was RWF 500 and the fee account was RWF 10. Separate open orders remained in the book.

This is evidence for one matching path and its persisted accounting state only. It does **not** establish cancellation, cashout, settlement, final reload/re-login for both accounts, or all accounting edge cases end to end. No retained screenshot or screencast was captured as repeatable evidence; the recorded evidence is the observed browser workflow and disposable-database state.

## 4. Frontend control-to-backend mapping

| Screen/control | Current behavior | Classification |
|---|---|---|
| Registration/login and market/order core in `VITE_API_MODE=backend` | Uses FastAPI adapter, cookie credentials, CSRF, backend markets/orders/portfolio. The browser confirmed registration, login, balances, and one trade. | Functional for the verified path; broader journeys partial |
| Standard `BetTicket` quick/limit quote | Backend quote/cashout quote now used in backend mode; quote errors/loading prevent a false ready-to-submit state. | Functional for quote path, regression manually browser-verified |
| Wallet/deposit modal | Explicitly labels play-money/simulated flow. Rails are UI choices, not proof of provider settlement. Status handling now recognizes `pending` and `success`; failed/missing status is surfaced as failure. | Partially functional; real payment unsupported/unverified |
| Weather, Finance, Companies hubs | Local `WEATHER_MARKETS`, `FINANCE_MARKETS`, and `COMPANIES_MARKETS` sample cards drive much of each hub. Sample cards carry a sample-data notice and cannot trade; backend-linked active markets are presented separately. | Mocked preview plus backend-linked subset |
| League hub | `LEAGUE_MARKETS` provides sample match/futures cards; sample outcomes are preview-only/disabled. | Mocked preview |
| NBA hub and ticket | Backend game/market bridge can link real backend markets; trading is gated on a backend market ID. Sample-only selections are disabled. The audit did not verify every market type or prop mapping. | Partial; do not infer all NBA markets are live |
| Suggestions and admin suggestions | The UI filters and mutates `state.suggestions` through local helper functions. Backend suggestion routes and adapter listing exist, but the inspected views do not call the backend create/interest/update operations. | Mock/local state in the current screen path |
| Price alerts | Backend mode hydrates and creates/updates/deletes alerts through `/api/alerts`; mock mode evaluates locally and stores alerts in localStorage. Backend alert path was not browser-tested. | Backend-capable but not end-to-end verified |
| Price-alert browser push toggle | The frontend backend adapter does not send `pushEnabled`, and backend-mode local alert evaluation/push dispatch is skipped. | Partially wired; push preference/delivery is not verified and appears unavailable in backend mode |
| Watchlist | App initializes and persists watchlist through localStorage and `toggleWatch` changes local UI state. Backend `/api/watchlist` methods/endpoints exist but are not used by this screen path. | Local-only in current UI |
| FOK/post-only | Standard ticket does not expose the same controls. NBA ticket has GTC/IOC/FOK and post-only controls and submits them for linked live backend selections; preview selections are disabled. Mock adapter explicitly rejects FOK/post-only as coming soon. This audit did not browser-test those order types. | Backend-capable for linked selections; mock mode unsupported; end-to-end unverified |
| Notifications | Backend adapter reads `/api/notifications`; UI also creates local notifications for locally evaluated mock alerts. | Partial; full lifecycle/push not verified |
| Realtime status and updates | Client attempts WS/SSE/polling. Vite proxy has no WS upgrade forwarding; browser observed WS request receive ordinary HTTP 200 rather than upgrade. SSE market snapshots and polling are available in source. | WS path broken through current proxy; fallback/source present, complete reconnect not verified |

## 5. Accounting, trading integrity, and realtime

### Accounting evidence

- Full backend test suite passed after frontend changes; backend accounting code was not modified in this milestone.
- Backend tests cover ledger invariants, collateral/fees, IOC partial-fill paths, cashout, cost basis, settlement, bot limits, concurrency/double-spend protection, and related migration/immutability contracts. See [`tests/test_engine.py`](../../tests/test_engine.py), [`tests/test_api.py`](../../tests/test_api.py), [`tests/test_concurrency.py`](../../tests/test_concurrency.py), and the [`tests/`](../../tests) stdlib test modules.
- The observed browser trade reconciled with SQLite positions, cost basis, trade row, account balances, system collateral/fees, and zero-sum ledger as recorded above.
- Not established by browser evidence: cashout, cancellation refund, settlement adjustments, dual-admin settlement, repeated/idempotent settlement behavior, or concurrent multi-user browser submission. These remain backend-test evidence only.
- Do not interpret a healthy startup health check as proof every user/system balance or every P&L display is correct for all states.

### Realtime evidence

- Backend exposes `GET /api/markets/stream` (SSE) and emits market summary snapshots. The frontend consumes market snapshots and has polling/reconnect code.
- The current Vite server does not proxy WebSocket upgrades; the browser observed `/ws/exchange` returning HTTP 200 instead of a WebSocket handshake. The client should fall back, but this audit did not capture a complete live SSE reconnect/restart trace.
- The SSE snapshot is market-level; it is not evidence of immediate per-user order, position, or settlement pushes. The browser trade UI updated after the user action/refresh path; that does not prove granular push delivery.
- Verified only: market data API availability and a trade/order-book state visible in the browser. Unverified: reconnect after backend restart, auth behavior for each transport, and real-time propagation of order/position/settlement events.

## 6. Confirmed defects and changes made

### P1 — Backend-mode quick trade could show the wrong executable quote (fixed)

The backend market summary included `ask_yes`/`ask_no`, but the frontend mapper dropped those fields and the standard ticket priced from local `ExchangeState.orders`. In backend mode this local state was not authoritative, so a valid executable backend ask could appear as zero contracts and disable Confirm.

The frontend now preserves the backend asks, updates them from realtime/poll market snapshots, and requests authoritative backend buy/cashout quotes before enabling the action. The prior failure was reproduced in the browser; after the fix the quote showed five executable contracts and a real five-contract trade completed.

Relevant locations: [`Market.askYes/askNo`](../../frontend/src/types.ts#L111), [backend market mapping](../../frontend/src/api/adapters/backendAdapter.ts#L129), [`getBestAsk`](../../frontend/src/engine.ts#L890), [backend quote request in `BetTicket`](../../frontend/src/components/BetTicket.tsx#L190), and [realtime ask update in `App`](../../frontend/src/App.tsx#L199). Related files: [`frontend/src/components/BetTicket.tsx`](../../frontend/src/components/BetTicket.tsx), [`frontend/src/api/realtime/realtimeClient.ts`](../../frontend/src/api/realtime/realtimeClient.ts), and [`frontend/src/hooks/useExchangeIntegration.ts`](../../frontend/src/hooks/useExchangeIntegration.ts).

### P1 — Failed backend payment result could be presented as success (fixed)

Backend payment status handling had treated statuses other than `pending` as success. The app now explicitly recognizes success, keeps pending pending, and surfaces failed/missing/unrecognized responses as errors; modal callbacks receive failure. No payment-provider transaction was performed.

Relevant location: [`reportBackendPaymentStatus`](../../frontend/src/App.tsx#L263).

### P2 — Watchlist UI is not connected to the existing backend persistence API

The backend adapter and routes implement watchlist list/add/remove, but the inspected App path initializes and persists the visible watchlist in localStorage and does not call those adapter methods. Backend mode can therefore appear to work while the preference remains browser-local.

Relevant locations: [local watchlist initialization/persistence](../../frontend/src/App.tsx#L113), [`toggleWatch`](../../frontend/src/App.tsx#L407), [backend adapter watchlist methods](../../frontend/src/api/adapters/backendAdapter.ts#L1710), and [`app/main.py` watchlist routes](../../app/main.py#L4875).

### P2 — Suggestions screens use local state despite backend routes

The frontend has a backend suggestion listing method and the API has create/interest/update routes, but `SuggestionsView` and `AdminSuggestionsView` perform their visible operations using local helper functions and `state.suggestions`. The current controls therefore do not demonstrate durable backend community submissions or admin review.

Relevant locations: [local suggestion list/interest/submit handlers](../../frontend/src/components/SuggestionsView.tsx#L82), [local admin transitions](../../frontend/src/components/AdminSuggestionsView.tsx#L124), [backend list adapter](../../frontend/src/api/adapters/backendAdapter.ts#L1595), and [`app/main.py` suggestion routes](../../app/main.py#L4574).

### P2 — Backend-mode price-alert push preference is not carried through

The backend adapter's create-alert request sends market, side, direction, and target but not the UI's `pushEnabled` value. Backend mode also skips the local evaluator that dispatches browser notifications. Persisted server alerts are supported, but browser push delivery/preference is not proven and should not be represented as active in backend mode without wiring it.

Relevant locations: [backend-mode alert evaluator is skipped](../../frontend/src/App.tsx#L327), [alert UI push setting](../../frontend/src/components/PriceAlertModal.tsx), [backend alert request](../../frontend/src/api/adapters/backendAdapter.ts#L1636), and [`app/main.py` alert routes](../../app/main.py#L4735).

### P2 — WebSocket does not upgrade through current frontend proxy

Browser console evidence showed the WebSocket request receiving a normal HTTP 200 from the Vite app, not an upgrade. SSE/polling fallback exists, but full fallback/reconnect delivery was not demonstrated. Add WebSocket proxying only if WS is intended; otherwise document and verify SSE/polling as the supported transport.

Relevant locations: [HTTP-only `/api` proxy setup](../../frontend/server.ts#L24), [WebSocket connection and fallback](../../frontend/src/api/realtime/realtimeClient.ts#L174), and [`app/main.py` SSE route](../../app/main.py#L1703).

### P2 — Sample hubs are not live market catalogs

Weather, Finance, Companies, League, and many NBA outcome cards are hardcoded sample previews. Their sample badges and disabled controls reduce misleading trading risk, but these screens are not proof that those categories have live, sourced markets.

Relevant locations: [`WeatherHubView`](../../frontend/src/components/hubs/WeatherHubView.tsx#L64), [`FinanceHubView`](../../frontend/src/components/hubs/FinanceHubView.tsx#L55), [`CompaniesHubView`](../../frontend/src/components/hubs/CompaniesHubView.tsx#L68), [`LeagueHubView`](../../frontend/src/components/sports/LeagueHubView.tsx#L29), and [NBA live-market guard](../../frontend/src/components/nba/NbaTradeTicket.tsx#L105).

No P0 balance/collateral/settlement defect was established by this audit. The tested matching case conserved the ledger; untested workflows must not be interpreted as clean.

## 7. Prioritized implementation backlog

1. **P1 — Complete backend-mode browser trade lifecycle coverage:** opposing orders, partial resting fill, cancellation, cashout, persisted reload for both users, and settlement with required second-admin approval on a disposable DB. Capture reproducible automated browser evidence.
2. **P1 — Make community suggestions use backend mutations:** hydrate server list and route submit, interest, withdraw/clarification, and admin review actions through the API; refresh server state after mutations.
3. **P2 — Persist watchlist in backend mode:** load/add/remove via existing endpoints and keep localStorage only for mock mode or migration fallback.
4. **P2 — Resolve alert push semantics:** either implement/store the preference and delivery in backend mode, or disable/clearly label browser push there. Test trigger, pause/rearm/delete, and notification behavior.
5. **P2 — Verify realtime transport end-to-end:** decide whether WS or SSE/polling is authoritative; test market/orderbook changes, reconnect, backend restart, and stale-state recovery in a browser.
6. **P2 — Clarify payment capability:** keep all UI labels in play-money mode; add provider-backed workflows only with provider sandbox callback/reconciliation evidence and error-path tests.
7. **P2 — Replace or retain sample hubs explicitly:** for each category and NBA market type, establish sourced backend market coverage and only enable controls for persisted backend market IDs.
8. **P3 — Frontend test execution:** add/use a supported frontend test runner in a separately scoped task, beginning with backend quote loading/error handling and failed payment status handling.

## 8. Final scope statement

This audit verified a working local backend/frontend connection and one actual browser trade whose persisted accounting state reconciled. It did not complete the requested ten-step browser journey, did not verify all controls, and did not connect external payment or realtime services. The next milestone should focus on durable frontend-to-backend mutations and automated browser lifecycle coverage, not new market categories or data providers.

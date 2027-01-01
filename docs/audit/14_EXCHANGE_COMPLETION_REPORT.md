# eSokoko Milestone 4 — Exchange Completion Report

**Status:** Core trading lifecycle and community suggestion workflows were exercised in a real browser against a disposable SQLite database. Backend and frontend checks pass. This does not certify external payments, all realtime transports, or production readiness.

## 1. Executive summary

The browser completed the trading lifecycle that had remained unverified in [13_FULL_STACK_INTEGRATION_AUDIT.md](./13_FULL_STACK_INTEGRATION_AUDIT.md): account re-login and refresh, opposing limit orders, a partial fill, cancellation of resting quantity, cashout, two-admin resolution, automatic settlement after the dispute window, and post-settlement refresh. The resulting balances and ledger reconciled; there were no open positions or collateral remaining after settlement.

Community suggestions now use the existing backend routes in backend mode. Browser checks covered submission, cross-account listing and interest toggling, owner withdrawal, clarification request/response, internal admin notes, approval, and persistence. Approval left the suggestion unlinked to a market; the market count did not change.

No schema, migration, trading-economic, payment-architecture, or market-category changes were made. The repository has no committed full browser E2E suite: the lifecycle was driven through the available Playwright browser tooling; backend API and frontend-adapter regressions are automated.

## 2. Environment and setup

- Windows; repository root `C:\Users\homer\OneDrive\Desktop\esekoko-markets`.
- Python **3.14.5** from the existing `.venv`; Node.js **24.16.0** and npm **11.13.0**.
- Browser/API tests used play-money mode and a disposable SQLite file under `%LOCALAPPDATA%\Temp`; the repository's `isoko.db` was not used.
- Backend: FastAPI factory on `127.0.0.1:18080`; frontend: Vite on port `18000`, backend mode, `/api` proxied to FastAPI.
- `GET /api/health`, `/openapi.json`, frontend `/`, and the frontend API proxy were reachable. Health reported `healthy`; OpenAPI exposed 115 paths. The FastAPI lifecycle started with the server; the short dispute-window setting allowed the settlement worker to be observed settling the test market.
- `DISPUTE_WINDOW_SECONDS=1` was used only for the disposable browser run. Do not copy that setting into a non-test environment.
- The backend was restarted after the source changes so the browser's final checks used the updated suggestion privacy behavior. The exact disposable database and both server processes were removed/stopped after verification.

### Reproduction commands

From the repository root, install/verify with the existing environment:

```powershell
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\python.exe -m compileall -q app tests
npm run lint
npm run build
npm run test:frontend
```

For a fresh local browser run, use two PowerShell terminals. In terminal 1:

```powershell
$env:ISOKO_DB = Join-Path $env:TEMP ('esekoko-m4-' + [guid]::NewGuid().ToString('N') + '.db')
$env:ISOKO_MODE = 'play'
$env:COOKIE_SECURE = '0'
$env:CSRF_REQUIRED = '1'
$env:DISPUTE_WINDOW_SECONDS = '1'
.\.venv\Scripts\python.exe -m uvicorn --factory app.main:create_app --host 127.0.0.1 --port 18080
```

In terminal 2:

```powershell
$env:VITE_API_MODE = 'backend'
$env:BACKEND_URL = 'http://127.0.0.1:18080'
$env:PORT = '18000'
$env:DISABLE_HMR = 'true'
npm run dev
```

Open `http://localhost:18000/` (the tested browser origin) and register synthetic users. Verify backend health at `http://127.0.0.1:18080/api/health`, OpenAPI at `http://127.0.0.1:18080/openapi.json`, and the frontend proxy at `http://localhost:18000/api/health`. Keep the database path unique and disposable.

## 3. User journey and workflow matrix

Statuses describe the evidence obtained in this milestone, not general production readiness.

| Workflow | Status | Evidence / limits |
|---|---|---|
| Trader registration, login, logout, re-login | **Implemented and browser-verified** | Three synthetic traders registered; users 1 and 2 logged out and back in through the UI. |
| Session and balance persistence | **Implemented and browser-verified** | Users 1 and 2 refreshed and re-logged after settlement; `/api/me` and the wallet showed the same final balances. |
| Initial play-money balance | **Implemented and browser-verified** | Three traders began at RWF 50,000 each. This is not a real-money deposit. |
| Real-money deposits, withdrawals, and payment-provider callbacks | **Not implemented** | No real-money provider or real payment was configured or used. |
| Play-mode wallet and payment surfaces | **Partially implemented** | Play-mode wallet/payment surfaces exist; no external provider or real payment was used in this run. |
| Seeded market discovery and detail | **Implemented and browser-verified** | Trading used seeded market ID 1. This was not a full category/search/source audit. |
| Opposing YES/NO limit orders and matching | **Implemented and browser-verified** | Two database trades: 4 contracts at YES 60 and 2 at YES 65. |
| Partial fill and resting quantity | **Implemented and browser-verified** | User 1's 10 YES @ 60 order filled 4 and rested with 6. |
| Resting-order cancellation and collateral release | **Implemented and browser-verified** | User 1 canceled the remaining 6 through Portfolio; the order became cancelled and no open collateral remained after settlement. |
| Cashout | **Implemented and browser-verified** | User 2 closed 2 NO contracts through the UI; the cashout filled 2 and returned RWF 68 net proceeds, leaving 2 NO contracts before settlement. |
| Position and cost-basis persistence before settlement | **Implemented and browser-verified** | Before settlement: user 1 held 4 YES / RWF 240 cost; user 2 held 2 NO / RWF 80 cost; user 3 held 2 NO / RWF 70 cost. |
| Market resolution, evidence, and separate-admin approval | **Implemented and browser-verified** | One TOTP admin proposed YES; a different TOTP admin approved. After the test dispute interval, the lifecycle worker settled the market. |
| Settlement idempotency | **Implemented and browser-verified** | Repeated approval returned HTTP 409; no second settlement entry was written. |
| Final portfolio and refresh after settlement | **Implemented and browser-verified** | Positions were cleared; users 1 and 2 refreshed/re-logged and retained their final balances. |
| User suggestion listing and submission | **Implemented and browser-verified** | A trader submitted suggestions; another account saw them after loading the community view. |
| Interest and withdrawal of interest | **Implemented and browser-verified** | Second account toggled interest on (count 1), refreshed, then withdrew it (count returned to 0). |
| Owner withdrawal of own suggestion | **Implemented and browser-verified** | The owner withdrew a submitted suggestion; it persisted with `withdrawn` status. |
| Clarification request and owner response | **Implemented and browser-verified** | Admin requested clarification; owner saw the prompt and submitted a response; status returned to `submitted`. |
| Admin notes, review, and approval | **Implemented and browser-verified** | TOTP admin recorded an internal note, requested clarification, and approved after owner response. |
| Approval remains separate from market publication | **Implemented and browser-verified** | Approval set status to `approved`, `published_market_id` remained `NULL`, and the market count remained 10; the API contract was also tested. |
| Suggestion rejection and publishing with an existing market link | **Partially implemented** | Backend routes contain these paths, but neither rejection nor a successful linked-market publication was verified in this milestone. |
| WebSocket/SSE reconnect and per-user update delivery | **Partially implemented** | API SSE snapshot test passes; full interruption/reconnection and order/position/settlement push were not proven. Browser console showed WebSocket handshakes receiving ordinary HTTP 200 through the Vite path. |
| Committed automated browser E2E suite | **Not implemented** | Browser workflows were run manually through Playwright tooling; no reusable Playwright suite is checked in. |

## 4. Trading lifecycle and accounting evidence

The browser used three synthetic trader accounts and two separately authorized synthetic admins against the same disposable database.

### Orders, matching, cancellation, and cashout

- Initial trader balances: RWF 50,000 each.
- User 1 placed 10 YES @ 60. User 2's 4 NO @ 40 matched 4; 6 YES remained resting.
- User 3 placed 2 NO @ 35. User 2's UI cashout bought the executable opposite side: 2 filled at YES 65, leaving user 2 with 2 NO before settlement and RWF 68 net cashout proceeds.
- User 1 canceled the remaining 6 through the portfolio interface.
- SQLite trade rows for market 1 were `qty=4, yes_price=60` and `qty=2, yes_price=65`. Order rows show the first order cancelled with 6 remaining, the opposing 4-contract order filled, the 2-contract NO order filled, and the 2-contract cashout filled.

### Resolution and reconciliation

- Admin 1 closed/proposed a YES outcome with evidence. A distinct TOTP admin approved it.
- The market settled YES after the one-second test dispute interval. Settlement wrote collateral `-400` and user 1 `+400`; positions were removed.
- Final balances: user 1 **RWF 50,156**, user 2 **RWF 49,904**, user 3 **RWF 49,928**.
- Final ledger global sum: **0**. Final collateral account: **RWF 0**. Fees account: **RWF 12**. No positions remained for market 1.
- Repeated admin approval returned **409** and did not add another settlement payout.
- Admin suggestion approval is a separate workflow from market creation. The database had 10 markets both before and after the suggestion was approved; the approved suggestion had no linked market.

These are observed results for this browser scenario, not proof of every order type, payout path, market, or concurrency interleaving. Backend accounting regression tests also cover concurrency, ledger append-only behavior, cashout races, settlement, and cost basis.

## 5. Community suggestions implementation

Backend mode no longer mutates mock suggestion state for the supported workflows.

- [`SuggestionsView.tsx`](../../frontend/src/components/SuggestionsView.tsx) loads backend suggestions and submits, toggles interest, withdraws an owner's submission, and sends clarification responses. It provides loading/error handling and only reports success after a successful backend response.
- [`AdminSuggestionsView.tsx`](../../frontend/src/components/AdminSuggestionsView.tsx) loads the backend review queue and updates status/notes through the adapter. Backend approval explicitly does not convert the suggestion into a market; creation/linking remains in Exchange Ops.
- [`backendAdapter.ts`](../../frontend/src/api/adapters/backendAdapter.ts) maps backend status, history, notes, interest counts, and epoch timestamps; it calls the existing list/create/interest/update routes.
- [`suggestionState.ts`](../../frontend/src/api/suggestionState.ts) handles backend pagination and replaces backend-loaded state without retaining mock records.
- Backend serialization and update validation in [`app/main.py`](../../app/main.py) redact internal notes and history from non-admin viewers, enforce owner/admin permissions and legal status transitions, validate clarification responses, and require an existing market link before a suggestion can be published.
- After restarting the backend with the current source, an owner response showed the clarification prompt but did not receive the private reviewer note in `notes` or `history`.
- API regressions cover interest toggling, ownership, clarification, internal-note privacy, TOTP review, and approval without market publication. Frontend adapter tests cover mapping, existing API paths, and authorization failures.

## 6. Browser evidence

The saved screenshot records the administrator view after approval. It shows the `Approved` status and the explicit message that the proposal does not create or publish a market.

![Approved suggestion in the administrator review queue](./14_suggestions_admin_approved.png)

Additional recorded browser/API evidence is summarized in the tables above: login responses were HTTP 200; order, cashout, resolution, and suggestion mutations were confirmed by their responses and persisted SQLite rows; post-refresh `/api/me` values were user 1 RWF 50,156 and user 2 RWF 49,904.

## 7. Automated verification results

Executed after the final source changes:

```text
.\.venv\Scripts\python.exe -m pytest -v
149 passed, 0 failed, 0 errors, 0 skipped
```

Pytest emitted one existing `StarletteDeprecationWarning` about using HTTPX with `starlette.testclient`; it did not fail the suite.

```text
.\.venv\Scripts\python.exe -m compileall -q app tests
passed (exit code 0)

npm run lint
passed (TypeScript no-emit)

npm run build
passed

npm run test:frontend
2 passed, 0 failed
```

Build warnings, not failures:

- Vite's native config loader warns that `__dirname` in `frontend/vite.config.ts` is unsupported by the future default loader.
- The minified JavaScript bundle is about 1.23 MB, above Vite's 500 kB advisory threshold.

Focused suggestion API regression run: `.\.venv\Scripts\python.exe -m pytest tests\test_api.py -k suggestion -v` — **2 passed, 41 deselected**.

## 8. Files changed

- `app/main.py` — suggestion serialization, privacy, transition validation, and publish-link requirements.
- `frontend/src/api/adapters/backendAdapter.ts` — suggestion DTO mapping and backend operations.
- `frontend/src/api/contracts/index.ts` — typed suggestion adapter contracts.
- `frontend/src/api/suggestionState.ts` — backend pagination/state replacement helper.
- `frontend/src/components/SuggestionsView.tsx` — persistent user workflows and loading/error states.
- `frontend/src/components/AdminSuggestionsView.tsx` — persistent admin review and no fake backend market conversion.
- `frontend/src/suggestions.ts`, `frontend/src/types.ts` — backend-derived suggestion state.
- `tests/test_api.py` — suggestion persistence, ownership, privacy, clarification, and admin-review regressions.
- `frontend/src/__tests__/suggestions-backend.node.test.ts` — adapter mapping/request/error tests.
- `package.json` — `test:frontend` script.
- `docs/audit/14_suggestions_admin_approved.png` — browser evidence screenshot.
- `docs/audit/14_EXCHANGE_COMPLETION_REPORT.md` — this report.

No schema or migration files changed.

## 9. Remaining defects and limitations

No P0 balance, collateral, execution, or settlement defect was found in the exercised scenario. Remaining work:

- **P1 — Reusable browser E2E suite missing.** The Playwright browser workflow was performed manually through the available browser tooling; it is not checked in as a repeatable automated test suite.
- **P2 — Realtime transport not fully verified.** The SSE snapshot API is covered, but the Vite WebSocket path returned HTTP 200 rather than upgrading. Confirm the supported transport and verify authenticated reconnect plus order/position/settlement updates.
- **P2 — Local-only and sample surfaces remain.** The prior audit identifies the watchlist UI as localStorage-backed; Weather, Finance, Companies, and League hub catalogs still include sample data. Do not treat those sample cards as live markets.
- **P2 — Payment rails remain play-mode/unverified.** No real provider callback, external deposit, or withdrawal was executed.
- **P2 — Alerts and FOK/post-only browser paths remain incomplete.** Existing backend tests cover supported mechanics, but alert push behavior and the end-to-end UI paths need separate verification.
- **P2 — Suggestion rejection and market linking were not browser-run.** The API tests cover the approval-without-publication contract and publishing validation; rejection and linking an existing market need a dedicated authorized browser pass.
- Scheduled lifecycle behavior was verified only for this short-window disposable settlement; broad worker recovery/restart and production timing were not tested.

## 10. Recommended next milestone

Build a small committed Playwright E2E suite that starts FastAPI/Vite against a unique temporary SQLite database and automates the verified trader journey plus suggestion lifecycle. Add explicit assertions for response codes, refreshed UI state, ledger/collateral reconciliation, no duplicate settlement, and no market creation on suggestion approval. After that, verify realtime fallback/reconnect and the remaining backend-mode wallet/alert/watchlist surfaces. Keep production payments and real-money enablement out of scope until their providers and regulatory requirements are independently addressed.

# eSokoko Product Completeness and Rwanda Market Readiness

**Assessment date:** 28 December 2026

**Repository baseline:** `cde4d90` (`main`)
**Scope:** Read-only product, integration, mobile, data-source, and deployment audit. No application code, schema, dependencies, or tests were changed.

## Executive summary

The exchange engine is substantially more complete than the visible product around it. The latest committed verification report records 152 passing backend tests, four frontend tests, and four Chromium E2E scenarios, including separate-admin settlement, account persistence, trade/cancel/cashout, suggestions review, and recovery after a backend restart. These results demonstrate useful play-money exchange workflows; they do not establish production operations, live payment delivery, third-party data rights, or end-to-end coverage of every visible control.

The product is **not ready for an open public launch yet**, even as a play-money product, without first closing several misleading or operational gaps:

1. A plain `npm run build` selects the mock adapter. The backend-mode build is a separate explicit command. A release mistake can therefore ship local simulation rather than the exchange.
2. The documented Compose deployment points at a root build context but no Dockerfile is present. More importantly, application request handlers use SQLite regardless of the `DB_BACKEND` setting; PostgreSQL code is used for health/migration support, not as the application database adapter.
3. Default play-mode password recovery and phone verification do not send a code. With the default `EXPOSE_DEMO_CODES=0`, the reset request is rejected as unavailable; registration itself does not require phone verification.
4. The KYC flow can mark an ID as verified using format/age checks and default auto-approval, with no identity-provider check. The backend-mode UI then calls it “backend verified.”
5. NBA live standings are fetched and stored, but the live response has a nested shape the frontend parser rejects; the UI falls back to sample standings.
6. Mobile sign-in/registration was measured at a 390 px viewport with a 413-414 px document width; the top controls are clipped. Tablet widths were not verified.
7. Several NBA social controls operate only on component-local sample state while displaying success-like notifications, including posting comments to a “live feed” and flagging content for market operations.
8. The catalog is thin and mostly manually curated. Weather, finance, company, and non-NBA league hubs are explicitly sample-only. The one integrated external source is SportScore basketball; its commercial terms, service limits, and reliability were not independently verified.

**Readiness judgment:** a small, invite-only, play-money pilot is plausible after the release/deployment/account-recovery corrections and a curated market-operations process. A public play-money launch is not recommended before those gates. This is not a real-money product readiness assessment; real-money operation remains out of scope and unverified.

## Assessment method and evidence

- Treated the current checkout as authoritative and compared it with [the final verification report](./17_FINAL_VERIFICATION_REPORT.md) and prior source/catalog reports.
- Read-only local runtime observations from the existing `127.0.0.1:8000` process returned healthy ledger checks, play mode, markets, and an OpenAPI document. The observed database schema version was 15, while current source includes migration 16. The running process therefore does not match the current source revision and is not accepted as a fresh-start verification.
- No authenticated request, account creation, payment, trade, admin action, or data-source write was performed for this audit. Public `GET /api/markets` was read; that handler calls a lifecycle tick, so incidental due-market state transitions cannot be ruled out. No before/after database comparison was made.
- Prior tests and browser workflows are attributed to [report 17](./17_FINAL_VERIFICATION_REPORT.md); they were not re-run in this documentation-only audit.
- External-source conclusions distinguish direct first-party page checks from fetch failures. A blocked or failed research fetch is not evidence that a provider has no API.

## Baseline verification status

[Report 17](./17_FINAL_VERIFICATION_REPORT.md) records:

- Backend: **152 passed, 0 failed, 0 skipped**.
- Python compilation: **passed**.
- Frontend type-check: **passed**.
- Frontend tests: **4 passed**.
- Frontend production build: **passed**.
- Chromium E2E: **4 passed**.

The browser suite is documented as using a disposable SQLite database and synthetic users. It verifies account persistence, matched trading, cancellation, cashout, dual-admin market resolution/settlement, persisted cross-account suggestions and admin review, ledger reconciliation, and recovery after a backend interruption. Real Web Push delivery and live payment/data providers were not exercised. See [the recorded test commands and outcomes](./17_FINAL_VERIFICATION_REPORT.md#environment-and-reproducible-commands).

### Current runtime snapshot and caveat

The pre-existing local server returned a healthy ledger check (`ledger_sum=0`, zero user mismatches, zero system-account mismatches), `ISOKO_MODE=play`, and a successful OpenAPI response. Its health response reported schema version 15. Current source has [migration 16 (`web-push-outbox`)](../../app/migrations.py#L140), so this server snapshot is stale relative to the checkout; do not use it to certify the current source deployment. [Report 17](./17_FINAL_VERIFICATION_REPORT.md)'s isolated E2E runner is the stronger fresh-process evidence.

The public market snapshot previously read from that server contained 79 markets (72 Sports; 3 Economy; 2 Weather & farming; 2 Tech & business), with 63 open and 16 closed. This is a point-in-time catalog count, not evidence of active users, durable liquidity, or verified source freshness. [app/seed.py](../../app/seed.py) itself defines ten Rwanda-focused launch questions plus a mutually exclusive Rwanda Premier League title event.

## User-journey verification matrix

| Journey | Status | Evidence and remaining gap |
|---|---|---|
| Registration, login, logout, session persistence | **Implemented and browser-verified** | Server session cookie and `/api/me` are used in backend mode; separate-user refresh and process-restart behavior are documented in [report 17](./17_FINAL_VERIFICATION_REPORT.md). Registration accepts an adult self-attestation; it does not require verified phone ownership. |
| Password reset | **Partially implemented; unavailable by default** | [Request/confirm endpoints](../../app/main.py#L1893) and UI exist. In play mode the request only returns a demo token when `EXPOSE_DEMO_CODES=1`; default is `0` in [app/config.py](../../app/config.py#L31) and [.env.example](../../.env.example#L25), so the route returns 503. Real mode also refuses reset because real SMS reset is not configured. No delivery workflow was verified. |
| Phone verification | **Partially implemented; not a registration gate** | The [demo-code routes](../../app/main.py#L1860) exist only in play mode with demo codes exposed. Real mode returns 503; registration does not require verification. |
| User profile and trading limits | **Implemented; API-backed** | `/api/me`, limit reduction, self-exclusion, order cancellation on exclusion, and backend controls exist. Full UI behavior was not re-run in this audit. |
| KYC/profile status | **Misleading in default play configuration** | The [KYC route](../../app/main.py#L2340) validates ID shape, birth year, and age, then uses `KYC_AUTO_APPROVE` (default 1 in [app/config.py](../../app/config.py#L20)). No authoritative identity-check provider is called. [AccountView.tsx](../../frontend/src/components/AccountView.tsx#L722) calls backend status “backend verified.” Do not present this as identity verification. |
| Suspension and session invalidation | **Implemented and API-tested** | Existing regression test covers suspension, session revocation, and open-order cancellation. |
| Initial play-money balance | **Implemented and browser-verified** | Default signup bonus is RWF 50,000 and is recorded as balanced external/user ledger entries. |
| Deposits and withdrawals | **Simulated in default mode; live rails unverified** | Wallet labels the experience simulated. The default payment provider is `fake`, whose status returns success for play-money flows. MoMo/Airtel/bank/card adapter code exists, but no real provider credentials, callbacks, or live settlement were exercised. |
| Wallet history and balance | **Implemented and browser-verified in tested flows** | Backend account and ledger responses are authoritative; [report 17](./17_FINAL_VERIFICATION_REPORT.md) reconciles the tested synthetic market. Payment statements are not a real-money statement. |
| Market listing, detail, search, events, status | **Implemented and API/browser-tested** | Backend market and event routes provide rules, sources, status, order-book asks, trades, and histories. The app gates market browsing behind sign-in (apart from legal pages); there is no guest discovery path. |
| Categories and non-NBA hubs | **Sample-only for several visible destinations** | Weather, Finance, Companies, and non-NBA League hubs use static preview data and disable sample trading. These are prototypes, not active exchange categories. |
| Limit orders, quick bets, matching, partial fills, cancellation | **Implemented; browser-verified for core cases** | Engine and browser tests cover matching, cancellation, and collateral release. FOK and post-only are represented in backend and NBA ticket code; the E2E report does not specifically demonstrate both controls in a browser. |
| Cashout | **Implemented and browser-verified** | The tested browser flow closes a position and checks refreshed balance. It is an immediate execution path; no separate resting sell-to-close UI was verified. |
| Fees, collateral, positions, P&L, ledger | **Implemented and tested** | Backend tests cover accounting invariants; [report 17](./17_FINAL_VERIFICATION_REPORT.md) documents a synthetic browser reconciliation. This does not certify performance under production load. |
| Market closing, evidence, approval, disputes, void, settlement | **Implemented and browser/API-tested** | Two-admin approval and settlement are covered by [report 17](./17_FINAL_VERIFICATION_REPORT.md)'s E2E plus backend regressions. |
| Suggestions and admin review | **Implemented and browser-verified** | Persisted cross-user visibility, interest, privacy, clarification, notes, approve/reject, and no implicit market publication are reported in [report 17](./17_FINAL_VERIFICATION_REPORT.md). |
| Liquidity bot and health | **Implemented; primarily API/test-verified** | Risk limits and bot accounting tests exist. Public volume aggregates all trades and does not identify bot-involved executions. Do not describe the displayed volume as human demand. |
| Price alerts and notifications | **Persisted backend workflow; push provider unverified** | Alerts trigger from executed market trades. The browser permission, VAPID setup, and real-device delivery were not verified; test senders are fake. |
| SSE and recovery | **Implemented; tested with limits** | Public market SSE snapshots are emitted every five seconds; frontend reconnect/polling behavior is tested, and the E2E suite restarts the backend. The backend has no functional WebSocket route despite the client retaining a WebSocket path. |
| Administration, roles, TOTP, audit and export | **Backend controls exist; not every screen browser-tested** | Role checks, TOTP, audit records, resolution and export APIs exist. [Report 17](./17_FINAL_VERIFICATION_REPORT.md) verifies separate-admin settlement, not every admin screen/control. |

## Frontend interaction classification

| Screen/control | Classification | Notes |
|---|---|---|
| Sign-in, registration, logout, account/profile, trading limits | **Fully functional in backend mode, with recovery/KYC caveats** | Server-backed session and account data. Registration does not verify phone ownership. |
| Home/market browse, filters, market detail, order book, portfolio | **Fully functional for backend-linked markets** | Requires sign-in. Actions route through backend adapter to FastAPI. Empty books and stale sources must not be interpreted as executable quotes. |
| Wallet payment rails | **Partially functional / simulated** | Inputs and payment history are wired, but default `fake` provider returns simulated success. The UI's simulated labels are appropriate; live payments are not verified. |
| Suggestions and AdminSuggestionsView | **Fully functional and browser-verified** | Existing persistent APIs are used; approval does not itself create/publish a market. |
| Price alerts | **Partially functional** | Persistent alert lifecycle is API-backed. Push delivery is not verified against a real provider/device. |
| NBA games | **Partially functional** | Backend SportScore sync feeds games and moneyline drafts; auto-publishing is constrained by lifecycle/admin rules. Provider terms and live uptime are unverified. |
| NBA standings | **Partially functional; confirmed payload mismatch** | [`/api/nba/standings`](../../app/main.py#L1573) stores the provider response under `tables`; the live provider object contains a nested `tables` array. [`extractBackendStandings`](../../frontend/src/sports/nbaBackendBridge.ts#L301) requires `payload.tables` itself to be an array, returns `[]`, and [NbaInfoModal.tsx](../../frontend/src/components/nba/NbaInfoModal.tsx#L263) then displays labeled sample season data. Existing [frontend tests](../../frontend/src/__tests__/api-integration.test.ts#L884) only feed the expected flat shape. |
| NBA spreads, totals, player props, leaders, box score | **Sample or unsupported as real tradable markets** | The backend auto-creates game moneyline markets. Generic contract-type strings do not establish NBA player-prop data or distinct provider-backed markets. The current sync path does not call `sportscore.detail`; sample stats/props should remain visibly sample and non-tradable. |
| NBA comments, likes, saves, “flag for review,” “help,” GIF picker, playoff bracket | **Mocked or nonfunctional** | In [NbaGameDetailView.tsx](../../frontend/src/components/nba/NbaGameDetailView.tsx#L197), comments are held in React state and “posted to live feed” is a local notification; likes/saves are component-local. Some buttons only show toast text (“Flagged for market ops review”, “Help center opened”); bracket/GIF actions say “coming soon.” No corresponding social/report/help backend workflow was verified. |
| WeatherHubView, FinanceHubView, CompaniesHubView, LeagueHubView (non-NBA) | **Mocked, clearly sample-labeled, non-tradable** | Hardcoded preview cards and disabled outcome controls. Retain the sample label; do not present displayed prices/volume as market activity. |
| FOK / post-only | **Implemented in backend and exposed for live NBA tickets; browser coverage incomplete** | [API validation](../../app/main.py#L2382) accepts `gtc`, `ioc`, `fok`; post-only is valid only with GTC. The [NBA ticket](../../frontend/src/components/nba/NbaTradeTicket.tsx#L923) live selector is not disabled (despite a stale adjacent comment); sample-only tickets are disabled. |
| Preferences and local demo state | **LocalStorage by design** | Locale, theme, view preferences, one-click preference, and mock adapter state use localStorage. Backend mode uses server APIs for exchange state. The sign-in copy “session stored locally on this device” is inaccurate for backend mode. |

## Confirmed defects and launch risks

### P1 - Default frontend build is mock mode

[apiConfig.ts](../../frontend/src/api/config/apiConfig.ts#L47) selects backend only when `VITE_API_MODE=backend`; otherwise it selects mock. [.env.example](../../.env.example#L106) sets `VITE_API_MODE=mock`; [`package.json`](../../package.json#L10) `npm run build` does not override it, while `npm run build:backend` does. A release built with the ordinary command can therefore render a local simulation. Make deployment mode explicit and add a release assertion/smoke test before public access.

### P1 - Database/deployment contract is inconsistent

[`create_app()`](../../app/main.py#L420) initializes SQLite and request dependency [`conn()`](../../app/main.py#L599) calls `db.connect(s.db_path)`. `DB_BACKEND` in [app/config.py](../../app/config.py#L13) is validated but is not used to dispatch application operations. [app/pg.py](../../app/pg.py) is used for health/migration support, not as a request database adapter. Meanwhile [docker-compose.yml](../../docker-compose.yml#L30) declares Postgres and Redis and the app service uses `build: .`; no root Dockerfile was found. No Compose startup was attempted. Either support one clearly defined deployment target or remove the misleading Postgres/Compose path before relying on it.

### P1 - Default account-recovery path is unavailable

With `EXPOSE_DEMO_CODES=0`, the [play-mode password-reset endpoint](../../app/main.py#L1893) returns 503 rather than sending SMS; real mode also rejects it as unconfigured. Phone verification similarly has no configured real SMS route and is not required for signup. This leaves an advertised password-reset interaction without a usable default recovery channel.

### P2 - KYC success does not mean identity was verified

The default `KYC_AUTO_APPROVE=1` in [app/config.py](../../app/config.py#L20) sets the record to verified after local format/age checks in the [KYC route](../../app/main.py#L2340). No external identity verification is called, yet the backend-mode [account UI](../../frontend/src/components/AccountView.tsx#L722) labels it “backend verified.” Use wording that accurately describes manual/demo checks or connect an approved verification workflow before any use that depends on KYC.

### P2 - NBA standings contract mismatch falls back to sample data

The [`/api/nba/standings` route](../../app/main.py#L1573) returns the parsed stored provider payload in its `tables` property. The provider response is an object containing a nested `tables` member, but [`extractBackendStandings()`](../../frontend/src/sports/nbaBackendBridge.ts#L301) returns early unless `payload.tables` is an array. The [modal fallback](../../frontend/src/components/nba/NbaInfoModal.tsx#L263) is explicitly sample-labeled, which avoids silently claiming it is live, but NBA standings are not currently rendered from the backend response.

### P2 - Mobile overflow on auth screens

The inspected 390 px mobile viewport measured 413-414 px document/body width, with header controls clipped. This is a direct usability issue for a Rwanda-first mobile audience. Desktop and tablet-wide behavior is not a substitute for rechecking common 360/390/414 px viewports. The relevant auth layout is in [AuthView.tsx](../../frontend/src/components/AuthView.tsx).

### P2 - NBA social success messages are not persistent actions

NBA comment, like, save, report, and help controls in [NbaGameDetailView.tsx](../../frontend/src/components/nba/NbaGameDetailView.tsx#L343) do not call a backend workflow in the inspected component. In particular, adding a local comment triggers “Comment posted to live feed,” and the flag control says “Flagged for market ops review” without a report API. Either implement durable workflows or disable/clearly label these actions until then.

### P2 - Bot-involved executions are not separated in public activity metrics

[Market volume](../../app/main.py#L1608) is calculated as the sum of all trade quantities. The public market payload does not include maker identity or a bot-volume breakdown. If the liquidity bot trades with users, the aggregate is executed contracts, not independent human demand. Disclose bot quoting and distinguish bot-involved volume before using volume as a traction metric.

## Initial launch recommendation

Target an **invite-only, play-money pilot**, not an open or real-money launch:

1. Build the React app explicitly in backend mode; verify the mode in a release smoke test.
2. Deploy one FastAPI process with persistent SQLite and verified off-host backups only after a fresh-start health/OpenAPI check and an actual restore drill. Do not use the current Compose/Postgres path until its database adapter and image build are real.
3. Provide a usable account-recovery channel or remove the promise of password recovery; avoid labeling local KYC checks as identity verification.
4. Fix and retest 360/390/414 px auth flows.
5. Keep sample hubs and NBA social controls clearly disabled/sample-only; correct live standings parsing.
6. Start with a small, operations-owned market set with exact official sources and two-admin resolution. Do not use bot-supported market volume as proof of organic interest.
7. Verify real SMS, push, payment, and licensed data providers only in their sandbox/contracted environments. Keep real-money mode disabled.

The prioritized implementation sequence and measurable exit criteria are in [the implementation roadmap](./18_IMPLEMENTATION_ROADMAP.md).

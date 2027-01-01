# 07 — Testing & Verification Report

> **Strict Reporting Rule:** Only commands directly executed in this audit session and their verbatim observed outputs are reported as passing or failing. Suites whose runtime dependencies (`pytest`, `fastapi`, `httpx`, `cryptography`, `pydantic`) are absent from this container are reported honestly as **Not Verified**.

---

## 1. Exact Environment Probe & Commands Executed

### Environment Detected in Container
- **OS / Shell:** Linux bash container (`Cwd: .`)
- **Python:** `/usr/bin/python3` (`Python 3.11.2`)
- **Installed Python Packages Check (`pkgutil.iter_modules`):** `has_fastapi: False`, `has_httpx: False`, `has_pytest: False`, `has_uvicorn: False`, `has_cryptography: False`, `has_pydantic: False` (`app.db`, `app.engine`, `app.lifecycle` pure-stdlib imports succeed).
- **Node / Bun / npm:** `bun 1.4.5`, `node v22.24.0`, `npm 10.9.9`

### Commands & Verbatim Outputs

1. **Python Syntax Compilation:**
   ```bash
   python3 -m compileall -q app tests
   ```
   **Result:** `exit=0` (clean syntax across `app/` and `tests/`, zero output).

2. **Backend FastAPI Test Suite (`pytest`):**
   ```bash
   python3 -m pytest -v
   ```
   **Verbatim Output:**
   ```text
   /usr/bin/python3: No module named pytest
   exit=1
   ```
   **Status:** **Not Verified** in this container due to missing Python dependencies from `requirements.txt`.

3. **Frontend Integration & Unit Tests (`bun test`):**
   ```bash
   bun test
   ```
   **Verbatim Output:**
   ```text
   bun test v1.4.5 (a7733435c)
   frontend/src/__tests__/api-integration.test.ts:
   (pass) API Config, Feature Flags & Safety Guards > enforces play-money safety flags across mock and backend modes [21.14ms]
   (pass) API Config, Feature Flags & Safety Guards > routes core, notifications, and suggestions to appropriate adapters [22.03ms]
   (pass) HttpClient CSRF Bootstrap, Retry & Error Handling > bootstraps CSRF token once, attaches X-CSRF-Token on mutations, and retries on 403 CSRF mismatch [12.50ms]
   (pass) HttpClient CSRF Bootstrap, Retry & Error Handling > retries safe GET requests on transient 503 and exposes typed ApiError [9.71ms]
   (pass) BackendAdapter Contract Bindings & Domain Mapping > maps trilingual backend markets and live notification payloads cleanly [1.19ms]
   (pass) BackendAdapter Contract Bindings & Domain Mapping > binds phone verification, password reset, admin TOTP login, dashboard, and 501 rail guard [2.62ms]
   (pass) BackendAdapter Contract Bindings & Domain Mapping > maps viewer dispute flags and forwards optional trilingual market/clarification fields [2.49ms]
   (pass) MockAdapter Scenarios, Two-Admin Governance & Risk Controls > supports scenario modes (error / empty / normal) cleanly [1.64ms]
   (pass) MockAdapter Scenarios, Two-Admin Governance & Risk Controls > requires authentication on protected actions until signed in, then enforces verification, stop, and 2-admin determination [6.18ms]
   (pass) MockAdapter Scenarios, Two-Admin Governance & Risk Controls > supports connectors, webhooks, and partner API keys lifecycle in MockAdapter [7.30ms]
   (pass) RealtimeClient Named SSE & Deduplication > parses FastAPI named "markets" SSE frames and deduplicates repeated event IDs [8.39ms]
   (pass) applyBackendAccountSnapshot > merges authoritative /api/me positions, open orders, ledger, and notifications while preserving markets and suggestions [2.82ms]
   (pass) Orderbook/History Mapping, Payment Refresh & Request Cancellation > preserves live book depth and converts history unix seconds to ms in mapBackendGovernance [0.36ms]
   (pass) Orderbook/History Mapping, Payment Refresh & Request Cancellation > binds POST /api/payments/{id}/refresh and supports AbortSignal cancellation [1.42ms]
   (pass) Remote Commit 8da59bb Parity (NBA, Data Sources, Logos, Bulk Determinations, Live Risk, TOTP Replace) > binds all 16 new FastAPI routes and TOTP replace flag in BackendAdapter [5.69ms]
   (pass) Remote Commit 8da59bb Parity (NBA, Data Sources, Logos, Bulk Determinations, Live Risk, TOTP Replace) > supports data sources, logos, NBA bulk publish/live risk, and 2-admin bulk determination approval in MockAdapter [2.34ms]
   (pass) Remote Commit 8da59bb Parity (NBA, Data Sources, Logos, Bulk Determinations, Live Risk, TOTP Replace) > maps live /api/nba/games and /api/nba/standings payloads with backendMarketId for ticket trading [48.38ms]
   (pass) Remote Commit 8da59bb Parity (NBA, Data Sources, Logos, Bulk Determinations, Live Risk, TOTP Replace) > handles finished SportScore games, unquoted orderbooks, ticker ordering, and empty streak strings accurately [2.14ms]

   18 pass
   0 fail
   198 expect() calls
   Ran 18 tests across 1 file. [352.00ms]
   exit=0
   ```

4. **Frontend TypeScript Lint (`npm run lint`):**
   ```bash
   npm run lint
   ```
   **Verbatim Output:**
   ```text
   > react-example@0.0.0 lint
   > tsc -p frontend/tsconfig.json --noEmit
   exit=0
   ```

*(Note: `npm run build` was not executed to avoid creating `frontend/dist/` artifacts on disk during a strict read-only audit; `tsc -p frontend/tsconfig.json --noEmit` verified full TypeScript type safety across `frontend/`.)*

---

## 2. Inventory of Existing Test Files & Coverage Analysis

| Test File | Scope Covered (By Code Inspection) | Execution Status Here | Important Caveats / Mocked Surfaces |
|---|---|---|---|
| `frontend/src/__tests__/api-integration.test.ts` (`1,118` lines, `18` tests) | Feature flags, `HttpClient` CSRF & retry, `BackendAdapter` request shaping, `MockAdapter` flows, SSE parser, `syncBackendState`, `nbaBackendBridge`. | **Passed (18/18)** | Uses mocked `fetch()` stubs rather than a live FastAPI server! Does **not** render React UI components (`BetTicket`, `NbaTradeTicket`, `AdminOpsView`) or verify mobile/desktop E2E flows. |
| `tests/test_engine.py` (`374` lines) | Order placement, price-time matching, partial fills, pair netting (`rebalance`), self-trade cancellation, IOC quick-bets, cashout, YES/NO/VOID settlement, ledger conservation, bot market-making. | **Not Verified** (`pytest` missing) | Well-structured core invariants, **but** omits multi-threaded concurrency tests, `is_bot` reconciliation checks, and cost-basis P&L assertions. |
| `tests/test_lifecycle.py` (`112` lines) | 9-state transitions, dual-admin non-self-approval, self-interest block, dispute filing/upholding/reopening, void-due overdue deadlines. | **Not Verified** (`pytest` missing) | Does not test `lifecycle_worker` lock contention under slow network mocks. |
| `tests/test_api.py` (`1,143` lines) | End-to-end FastAPI TestClient flows: auth, KYC, deposits/withdrawals, trading, governance, RBAC, ledger tamper triggers, settlement adjustments. | **Not Verified** (`pytest` missing) | Comprehensive HTTP API suite; requires live `pytest` execution in Python venv / CI. |
| `tests/test_admin_portal.py` (`201` lines) | Admin dashboard, user search/suspension, finance ledger CSV, risk limits, emergency stop, liquidity kill switch, bulk market CSV import. | **Not Verified** (`pytest` missing) | Does not assert session revocation or open-order cancellation after `/suspend`. |
| `tests/test_integrations.py` (`653` lines) | Connectors secret redaction, SSRF private IP block, SportScore normalization/live/budget cap/backoff, lifespan 20s live poll, signed webhooks, partner API keys. | **Not Verified** (`pytest` missing) | **Critical Flaw in Test (`line 622`):** `test_signed_webhook_and_read_only_api_key` mocks `fetch_safe` with `def fake_fetch(url, headers=None, **kwargs):` and **never checks HTTP method or payload** — completely missing the bug where `connectors.py:355` sends a `GET` with no body! |
| `tests/test_phase6.py` (`412` lines) | CSRF middleware, `/api/health`, phone verify, password reset isolation, TOTP bootstrap & all-admin-route guard, backups round-trip, demo seeding guard. | **Not Verified** (`pytest` missing) | Does not assert that pre-reset session cookies are invalidated after `/api/password-reset/confirm`. |
| `tests/test_migrations.py` (`75` lines) | Legacy pre-migration DB upgrade (`resolved` -> `settled`/`voided`, user balances preserved). | **Not Verified** (`pytest` missing) | Covers v1->v8; should also test every incremental migration step. |
| `tests/test_locales.py`, `test_content_localization.py`, `test_translations.py` (`240` lines total) | `en`/`rw`/`fr` key & placeholder parity, DB backfill, CSV export/import round-trip. | **Not Verified** (`pytest` missing) | Needs parity check against `frontend/src/i18n.ts` (`293` UI keys) vs `esekoko-brand/locales/*.json`. |

---

## 3. Critical Missing Tests (Must Build in Phase 1)

1. **Webhook Delivery Method & Payload Verification:** Assert `connectors.process_webhook_deliveries` sends `HTTP POST` with exact serialized JSON `payload` and valid `X-Esekoko-Signature` HMAC verification.
2. **Real Concurrent Multi-Thread / Multi-Client Stress Suite (`FIN-05`, `FIN-06`, `FIN-12`):** Parallel order submission against shared collateral, concurrent cashout vs settlement, and network I/O latency isolation from `db.tx`.
3. **Full-Stack Browser E2E (Playwright / Cypress against FastAPI + React):** Register -> Deposit -> Trade (Market + Limit) -> Cashout -> Reload Portfolio (verifying non-zero Unrealized P&L) -> Admin 2FA Resolve -> Settle -> Withdraw; plus **NBA Away Win & Prop integrity checks** ensuring no silent mocked `"Order submitted"` toasts occur in `backend` mode.
4. **Security Regression Suite:** Verify session revocation on `/api/password-reset/confirm` and `/api/admin/users/{id}/suspend`, open-order cancellation on suspension, and trusted-proxy IP rate limiting behind Caddy.
5. **UI Component Tests (`Vitest` / Testing Library):** Cover `BetTicket`, `NbaTradeTicket`, `MarketDetailView`, `WalletView`, and `AdminOpsView` form validation, error states, and mobile viewport behavior.

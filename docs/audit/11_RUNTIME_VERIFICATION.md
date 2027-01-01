# 11 — Runtime Verification

## Pre-stabilization runtime verification — 2026-12-28

This section records the runtime verification that preceded Milestone 2. The initial milestone run below is retained as historical evidence; the post-stabilization backend results are recorded above.

### Post-stabilization backend update

After the test fixes documented in [12_TEST_STABILIZATION.md](./12_TEST_STABILIZATION.md), the full backend suite passes: **148 passed, 0 failed, 0 errors, 0 skipped** in 62.90 seconds. `.\.venv\Scripts\python.exe -m compileall -q app tests` also passes. The sole warning remains the Starlette `TestClient` deprecation notice concerning HTTPX and `httpx2`.

- Environment: Windows, Python **3.14.5** in the existing `.venv`, Node.js **24.16.0**, npm **11.13.0**.
- Installed the declared requirements with `.venv\Scripts\python.exe -m pip install -r requirements.txt`. Redis and PostgreSQL drivers were missing before installation; only those packages and their dependencies were added. Previously installed core packages were not upgraded. `pip check` reports no broken requirements.
- Final installed versions: FastAPI **0.169.1**, Pydantic **2.14.4**, SQLAlchemy **not used/not installed**, HTTPX **0.29.0**, pytest **9.2.0**, cryptography **51.0.1**, Uvicorn **0.58.0**, Redis **8.2.1**, psycopg **3.3.11**, psycopg-binary **3.3.11**, psycopg-pool **3.3.4**, Starlette **1.11.2**.
- Backend suite after dependency installation: **125 passed, 20 failed, 2 errors** (147 collected; exit code 1). The same failures were present on the first run before installing Redis/PostgreSQL drivers, so the test failures are not explained by those missing packages.
- `.venv\Scripts\python.exe -m compileall -q app tests` passed. `npm run lint` passed. `npm run build` passed with warnings described below.
- Pytest emitted one `StarletteDeprecationWarning`: using HTTPX with `starlette.testclient` is deprecated; the warning recommends `httpx2`.
- Startup/integration: FastAPI health returned `healthy`, SQLite was healthy at schema version 15, and `/openapi.json` returned HTTP 200 (`Esekoko`). The React/Vite server returned HTTP 200, and its backend proxy returned the same healthy API response. Both processes stayed alive during checks. Startup exercised the FastAPI lifespan hook that creates the lifecycle worker; scheduled job behavior was not verified.
- No trading logic, frontend functionality, API contract, schema, or migration was changed during this verification. The existing unrelated `README.md` worktree change was left untouched. The build output is ignored at `frontend/dist/`.

### Pre-stabilization backend failures (resolved)

| Classification | Exact failing test(s) | Observed failure and diagnosis |
| --- | --- | --- |
| Application defect | `tests/test_api.py::test_position_limits_never_block_reducing_position` | Assertion at `tests/test_api.py:1209`: `assert 1 == 2`. The risk-reducing order is accepted, but quick-bet quote sizing uses `amount // (max_price + fee)`, yielding `130 // 66 == 1`; the available ask is 60, so two contracts would cost 122. The position-limit check is not the source of the mismatch. |
| Test double/API drift | `tests/test_api.py::test_failed_withdrawal_is_refunded_once` | Expected status `failed`, observed `pending`. Captured errors show `Flaky.start()` and `Flaky.status()` each raise `TypeError` because the application passes the new `rail=` keyword. The mock provider does not implement the current provider call signature, so the test does not reach its intended status/refund assertion. |
| Test fixture/contract drift | `tests/test_admin_portal.py::test_admin_dashboard_health_includes_bot_drift` | `tests/test_admin_portal.py:255` raises `TypeError: 'NoneType' object is not subscriptable` because the fixture queries for a bot user without creating one. After that is corrected, the test also expects obsolete top-level health fields (`ok`, `user_mismatches`) rather than the current nested health response. |
| Stale test expectation | `tests/test_api.py::test_addendum_rejects_unimplemented_order_features_and_payment_rails` | `tests/test_api.py:1306`: expected HTTP 501, observed HTTP 400 for an order option. The test assumes order features are unimplemented, while current code and Round 4 tests exercise FOK, post-only, and combo support; the first FOK request can instead reject because it has no executable liquidity. |
| Invalid test input | `tests/test_api.py::test_round2_trusted_proxy_rate_limit` | `tests/test_api.py:1417`: expected HTTP 429, observed HTTP 422. The test sends `{"phone":"bad"}`; request validation rejects it before the registration rate limiter is exercised. |
| Stale response-shape expectations | `tests/test_engine.py::test_grouped_nonexclusive_markets_settle_independently`; `tests/test_engine.py::test_bot_loss_cap_tracks_net_worst_case_loss` | The assertions expect only `yes`/`no`; actual position objects also include `yes_cost_total` and `no_cost_total`. |
| Stale migration expectations | `tests/test_phase6.py::test_csrf_headers_health_and_request_id`; `tests/test_phase6.py::test_versioned_migration_preserves_existing_user` | Both assert schema version 8; the current database reports version 15. The migration-preservation test's existing-user balance and verification assertions pass before the version assertion. |
| Windows test-cleanup defect | `tests/test_round2_stdlib.py::Round2StdlibTests::test_item1_position_cost_basis_persists_nets_and_keeps_legacy_null`; `tests/test_round2_stdlib.py::Round2StdlibTests::test_item3_ledger_is_append_only_with_db_triggers`; `tests/test_round3_stdlib.py::Round3StdlibTests::test_backup_restore_and_prune_retention`; `tests/test_round3_stdlib.py::Round3StdlibTests::test_concurrent_orders_cannot_double_spend`; `tests/test_round3_stdlib.py::Round3StdlibTests::test_evidence_sha256_archival_and_tamper_detection`; `tests/test_round3_stdlib.py::Round3StdlibTests::test_health_detects_bot_balance_drift`; `tests/test_round3_stdlib.py::Round3StdlibTests::test_migrations_12_13_14_applied`; `tests/test_round4_stdlib.py::Round4StdlibTests::test_fok_order_full_fill_and_partial_reject`; `tests/test_round4_stdlib.py::Round4StdlibTests::test_migration_15_schema_columns_and_combo_tables`; `tests/test_round4_stdlib.py::Round4StdlibTests::test_place_combo_atomic_commit_and_rollback`; `tests/test_round4_stdlib.py::Round4StdlibTests::test_post_only_rejects_crossing_and_ioc_and_rests_when_passive` | Each fails during `TemporaryDirectory` cleanup with `PermissionError: [WinError 32]` deleting its SQLite database. The shared `_make_db()` helpers register `con.close` with `addCleanup`, which runs after the temporary-directory context attempts to remove the still-open file. The test bodies reach cleanup; the failure is resource ordering, not a missing Python dependency. |
| Test fixture/API mismatch | `tests/test_concurrency.py::test_parallel_orders_prevent_double_spend`; `tests/test_concurrency.py::test_cashout_vs_settlement_race_keeps_ledger_balanced` | Both error during setup with `TypeError: create_app() got an unexpected keyword argument 'mode'`. Current `create_app` takes a settings object; the fixture calls it with an obsolete positional database path and `mode=` keyword. |

Representative traceback evidence includes the assertion/type errors above and `PermissionError: [WinError 32]` during each affected temporary-directory cleanup. These are pre-stabilization results, superseded by the passing results recorded above; the original nine-failure baseline is historical.

### Current frontend checks

- `npm run lint`: passed (TypeScript `--noEmit`).
- `npm run build`: passed; Vite **8.4.6**, 2,170 modules transformed.
- Warnings, not failures: Vite reports `__dirname` in `frontend/vite.config.ts` is unsupported by its native config loader planned for a future major version; the minified JavaScript bundle is **1,222.99 kB**, above Vite's 500 kB warning threshold.
- The root `package.json` has no `test` script and Bun is not installed, so no frontend unit-test run is claimed. There is no `frontend/package.json`.

### Current coverage and limits

The original coverage matrix below remains useful for registration/authentication, market and order workflows, settlement, voids, disputes, dual-admin approval, SSE, and the known gaps. Later test files added checks for migrations 12–15, backup/restore, evidence hashing, bot health drift, FOK/post-only/combo engine behavior, payment rails, SMS fallback, Redis memory fallback, PostgreSQL helper functions, and readiness configuration. The 11 SQLite cleanup failures observed before stabilization are resolved; all of those tests pass in the current suite.

Still not established by this verification: real provider callback reconciliation, integration against live Redis or PostgreSQL services, browser-level frontend flows, scheduled lifecycle job correctness, password-reset session invalidation, a focused user-initiated cancellation workflow, and an end-to-end trade. Starting the services is not proof that trading works end to end. All 11 SQLite cleanup failures listed above were resolved by the shared test cleanup helper; see [12_TEST_STABILIZATION.md](./12_TEST_STABILIZATION.md).

### Reproduction commands

From the repository root in PowerShell, use the existing environment. If creating a fresh environment, Python 3.14 was the version verified here; the project does not declare a supported Python range.

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\python.exe -m compileall -q app tests
npm ci
npm run lint
npm run build
```

`npm ci` is the reproducible clean frontend install using the checked-in lockfile. It was not run during this verification; frontend checks used the existing `node_modules`. Python dependency ranges are lower bounds, not pins, so a future clean install may resolve newer versions.

For disposable full-stack startup, use two PowerShell terminals and a unique temporary SQLite path:

```powershell
# Terminal 1
$env:ISOKO_DB = Join-Path $env:TEMP ("esekoko-runtime-" + [guid]::NewGuid().ToString("N") + ".sqlite")
.\.venv\Scripts\python.exe -m uvicorn --factory app.main:create_app --host 127.0.0.1 --port 8000
```

```powershell
# Terminal 2
$env:BACKEND_URL = "http://127.0.0.1:8000"
$env:PORT = "3000"
npm run dev:fullstack
```

Check `http://127.0.0.1:8000/api/health`, `http://127.0.0.1:8000/openapi.json`, `http://127.0.0.1:3000/`, and `http://127.0.0.1:3000/api/health`. Stop both servers after the checks and remove the disposable database.

### Recommended next milestone

1. Add a real-provider callback reconciliation test and browser-level frontend flow coverage.
2. Verify scheduled lifecycle behavior, password-reset session invalidation, and user-initiated order cancellation with focused tests.
3. Exercise optional Redis/PostgreSQL integrations against services when available; the current tests cover helper behavior but do not claim service integration.
4. Keep startup checks separate from end-to-end trading claims; successful server startup alone is not proof that trading works end to end.

## Initial verification — historical baseline

The following sections record the original Milestone 1 run before later changes expanded the test suite and migrations. Their 122-passed/9-failed results and failure descriptions are historical, superseded by the current verification above.

## Environment and dependency setup

- Windows PowerShell; project root `C:\Users\homer\OneDrive\Desktop\esekoko-markets`.
- Existing `.venv`: Python **3.14.5**. Python 3.12.3 is also installed on the host, but was not used for these results.
- The repository does not declare a Python version in `.python-version`, `pyproject.toml`, `setup.cfg`, `tox.ini`, or `environment.yml`. Python 3.14.5 is the runtime verified in this report, not a declared project-wide support range.
- `requirements.txt` declares `fastapi>=0.110`, `uvicorn>=0.29`, `httpx>=0.27`, `cryptography>=43`, and `pytest>=8`. Installing with the existing venv's Python reported all requirements already satisfied; no packages were upgraded or replaced.
- App and test import inspection found no missing non-standard-library imports. The app imports Pydantic directly; it is installed transitively through FastAPI, not listed independently. SQLite uses Python's standard-library `sqlite3`; SQLAlchemy is not used or installed.
- Installed package versions:

  | Package | Version |
  | --- | --- |
  | FastAPI | 0.169.1 |
  | Pydantic | 2.14.4 |
  | SQLAlchemy | Not installed / not used |
  | HTTPX | 0.29.0 |
  | Pytest | 9.2.0 |
  | Cryptography | 51.0.1 |
  | Uvicorn | 0.58.0 |
  | Starlette | 1.11.2 |

- Node.js **v24.16.0**, npm **11.13.0**. `package-lock.json` is present (lockfile v3); there is no `frontend/package.json`. Frontend scripts are declared in the root `package.json`.
- Bun is not installed. `README.md` documents `bun test`; attempting that command failed immediately because `bun` was not found. No frontend unit-test result is claimed.
- The Python requirements use lower bounds rather than pins. Thus `pip install -r requirements.txt` is the project install procedure, but by itself does not guarantee these exact versions on a later date. No dependency pins or generated dependency lock files were added in this milestone.

### Installation and verification commands

From the repository root in PowerShell, use the existing environment (or create it with `py -3.14 -m venv .venv` on a host with Python 3.14), then:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\python.exe -m compileall -q app tests
```

The frontend dependencies were already installed in `node_modules`. For a clean install using the checked-in npm lockfile, run `npm ci`, then:

```powershell
npm run lint
npm run build
npm run build:backend
```

`npm ci` was not run during this verification; lint/build used the pre-existing `node_modules`.

## Backend tests and compile check

Executed with `.venv\Scripts\python.exe -m pytest -v`:

```text
============================= test session starts =============================
platform win32 -- Python 3.14.5
collected 131 items
============= 9 failed, 122 passed, 1 warning in 82.11s =============
PYTEST_EXIT_CODE=1
```

The one warning was `StarletteDeprecationWarning`: Starlette's `TestClient` use with HTTPX is deprecated and the warning recommends `httpx2`.

`python -m compileall -q app tests` (using the venv interpreter) completed with exit code 0 and no output.

### Failing tests and observed causes

These are the exact failing test IDs from the run:

1. `tests/test_admin_portal.py::test_admin_dashboard_health_includes_bot_drift` — test setup queries `users WHERE is_bot=1`, but `fetchone()` is `None`; traceback ends with `TypeError: 'NoneType' object is not subscriptable` at `tests/test_admin_portal.py:255`. The test assumes a bot row exists without creating one. Whether default bot seeding is intended remains to be confirmed.
2. `tests/test_api.py::test_position_limits_never_block_reducing_position` — the opposite-side quick-bet request returns HTTP 200, but the assertion expects `contracts == 2` and observes `1` (`tests/test_api.py:1209`). This is a real test/behavior mismatch in the quick-bet reduction case and requires triage; no logic was changed.
3. `tests/test_api.py::test_round2_trusted_proxy_rate_limit` — the test repeatedly posts only `{"phone":"bad"}` to registration and expects the final request to return 429. The observed response is 422 (`tests/test_api.py:1417`), because the payload is invalid for registration. This test does not establish the intended rate-limit behavior with a valid request.
4. `tests/test_engine.py::test_grouped_nonexclusive_markets_settle_independently` — expected `engine.position(...) == {"yes": 2, "no": 0}`; actual result includes the same values plus `yes_cost_total` and `no_cost_total` (`tests/test_engine.py:172`). The assertion is stale relative to the current position result shape.
5. `tests/test_engine.py::test_bot_loss_cap_tracks_net_worst_case_loss` — same stale two-field dictionary expectation; actual result includes `yes_cost_total` and `no_cost_total` (`tests/test_engine.py:196`).
6. `tests/test_phase6.py::test_csrf_headers_health_and_request_id` — expects database schema version 8; health reports version 11 (`tests/test_phase6.py:43`).
7. `tests/test_phase6.py::test_versioned_migration_preserves_existing_user` — expects latest migration version 8; database reports version 11 (`tests/test_phase6.py:115`). Both migration assertions no longer match the current migration version.
8. `tests/test_round2_stdlib.py::Round2StdlibTests::test_item1_position_cost_basis_persists_nets_and_keeps_legacy_null` — assertions proceed into `TemporaryDirectory` cleanup, which fails with `PermissionError: [WinError 32]` deleting `round2.db`. The SQLite connection is registered with `addCleanup`, which runs after the temporary-directory context has exited; Windows still holds the file open at that point.
9. `tests/test_round2_stdlib.py::Round2StdlibTests::test_item3_ledger_is_append_only_with_db_triggers` — same Windows `PermissionError: [WinError 32]` during temporary-directory cleanup for `round2.db`.

The position-limit quick-bet mismatch needs product/implementation triage. The remaining failures are test setup/assertion drift or test cleanup ordering (the cleanup failures are Windows-specific); none indicate that dependencies were unavailable. These findings are reported, not repaired, in keeping with this milestone's scope.

## Frontend checks and build

`npm run lint` passed (exit code 0); it runs `tsc -p frontend/tsconfig.json --noEmit`.

`npm run build` passed (exit code 0; Vite 8.4.6, 2,168 modules transformed). Warnings, not build failures:

- Vite warns that `__dirname` in `frontend/vite.config.ts` is unsupported by its native config loader planned for a future major version.
- The minified JavaScript bundle is about 1,177 kB, above Vite's 500 kB chunk warning threshold.

`npm run build:backend` also passed (exit code 0) with the same two warnings. This verifies that both the ordinary UI bundle and the backend-API-mode bundle can be built; it is not an end-to-end trading test.

`bun test` could not start: `bun` is not installed. There is no npm `test` script in the root package manifest.

## Startup and integration verification

Started Uvicorn using the app factory and started the React/Vite dev server in backend-proxy mode. Both used separate temporary ports and a disposable SQLite database under the system temp directory; the project's `isoko.db` was not used. The temporary processes and database were stopped/removed after checking.

Observed:

- FastAPI `GET /api/health`: HTTP 200, `status: healthy`; SQLite health `ok: true`, ledger sum 0, no user/system balance mismatches, schema version 11.
- FastAPI `GET /openapi.json`: HTTP 200; OpenAPI title `Esekoko`.
- React/Vite `GET /`: HTTP 200 and returned the app shell containing the React root element.
- Vite backend proxy `GET /api/health`: HTTP 200 with the same healthy backend response.
- Both server processes remained alive after readiness checks. App lifespan startup completed, which starts the configured lifecycle worker; this check did not prove every background job or trading workflow executes correctly.

This verifies process startup, SQLite initialization/health, OpenAPI availability, React/Vite serving, and the `/api` proxy. It does **not** establish successful trading end to end.

To reproduce the development integration manually, use two PowerShell terminals from the repository root. Set a disposable database path in terminal 1:

```powershell
$env:ISOKO_DB = Join-Path $env:TEMP ("esekoko-runtime-" + [guid]::NewGuid().ToString("N") + ".sqlite")
.\.venv\Scripts\python.exe -m uvicorn --factory app.main:create_app --host 127.0.0.1 --port 8000
```

In terminal 2:

```powershell
$env:BACKEND_URL = "http://127.0.0.1:8000"
$env:PORT = "3000"
npm run dev:fullstack
```

Then check `http://127.0.0.1:8000/api/health`, `http://127.0.0.1:8000/openapi.json`, `http://127.0.0.1:3000/`, and `http://127.0.0.1:3000/api/health`. Stop both servers and remove the temporary SQLite file when finished.

## Existing critical-workflow test coverage

Coverage below is based on the checked-in test names and assertions; it is not a coverage.py measurement. Several tests in the suite are currently failing as listed above.

| Workflow | Existing test evidence | Status / limitation |
| --- | --- | --- |
| Registration and authentication | `test_auth`, registration flows in `test_full_journey`, phone verification/password reset, admin TOTP login | Covered; old-session invalidation on password reset is not asserted. |
| Market creation | Admin market create/edit/clone/import and API market lifecycle tests | Covered through API/TestClient, not browser E2E. |
| Order placement | API order flows and engine matching tests | Covered. |
| Order matching | `test_match_uses_resting_price_and_settles`, API trading tests | Covered. |
| Partial fills | `test_quote_ioc_and_cashout_paths_preserve_invariants` asserts 3 filled / 2 canceled from a 5-contract IOC order | Partial IOC fill covered; a focused partially matched resting-order case was not identified. |
| Order cancellation | IOC remainder cancellation and randomized engine cancellation paths | Partial; no focused user-initiated API cancellation test was identified. |
| Collateral | Engine invariant checks compare collateral to open positions | Covered at engine level. |
| Fees | Matching/cashout balance and fee assertions in engine/API tests | Covered at unit/API level. |
| Cashouts | Engine quote/cashout and API quick-bet/cashout tests | Covered. |
| Position limits | Live-game cap and reducing-position API tests | Partial; `test_position_limits_never_block_reducing_position` fails on quick-bet contract count (1 observed, 2 expected). |
| Settlement | Engine, API, and lifecycle settlement tests | Covered; settlement and dispute-window recovery are tested. |
| Void outcomes | `test_no_self_trade_and_void`, plus two-admin void settlement coverage | Covered. |
| Disputes | Lifecycle/API dispute tests | Covered. |
| Dual-admin approval | Determination approval and two-admin settlement tests | Covered. |
| Liquidity bot | Engine bot loss/risk/random-book tests and bot dashboard coverage | Partial; the bot dashboard test lacks a bot row, and the loss-cap test has a stale position-shape assertion. |
| Webhooks | Signed webhook delivery and slow-fetch/order-isolation tests | Covered with mocked outbound transport; not verified against a real receiver. |
| SSE | `/api/markets/stream` snapshot test | Covered with TestClient; Bun frontend SSE tests were not run. |
| Payment callbacks | Withdrawal failure/refund and payment-status refresh tests exist | Missing provider callback/webhook handling verification. |
| Session invalidation | User suspension test asserts sessions revoked and open orders canceled | Partial; password-reset invalidation of existing sessions is not asserted. |

## Historical recommendation from the initial baseline

1. Triage the quick-bet position-reduction discrepancy and confirm whether the expected quantity or implementation is wrong.
2. Repair the initial failing test fixtures/assertions (create required bot, submit valid rate-limit payloads, update position-shape and schema-version expectations, close SQLite handles before temporary-directory cleanup), then rerun the full suite on Windows.
3. Add focused tests for provider payment callbacks, password-reset session invalidation, user-initiated order cancellation, and partial fills of resting orders.
4. Decide and document supported Python/Node versions and dependency pinning/locking so a fresh environment resolves a repeatable dependency set.
5. Add browser-level full-stack tests only after backend checks pass; server startup alone does not verify trading behavior.

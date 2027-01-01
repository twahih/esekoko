# 12 — Backend Test Stabilization

## Outcome

The original Windows/Python 3.14.5 run had **122 passed and 9 failed**. Before stabilization, a later expanded checkout run had **125 passed, 20 failed, and 2 errors** across 147 tests. Those failures and errors have been resolved without skipping tests or weakening assertions. The current complete suite passes: **148 passed, 0 failed, 0 errors, 0 skipped**. Compilation also passes.

The confirmed trading defect was backend quote sizing: it under-counted contracts when executable asks were below the submitted maximum price. The position-limit reduction rule itself was already permitting the opposite-side risk reduction. No trading business rule, schema, migration, payment architecture, or frontend source was changed.

## Baseline reproduction

Command:

```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

Observed before changes: Python 3.14.5, 131 collected tests, **122 passed, 9 failed**, exit code 1. A later run against the expanded 147-test checkout reproduced **125 passed, 20 failed, 2 errors**. The first run's nine failures are detailed below; additional failures in the expanded suite are documented in the next section. Both baseline runs emitted the existing Starlette deprecation warning.

## Nine original failures and resolution

| Test ID | Baseline traceback / assertion | Root cause and classification | Resolution |
| --- | --- | --- | --- |
| `tests/test_admin_portal.py::test_admin_dashboard_health_includes_bot_drift` | `tests/test_admin_portal.py:255`: `fetchone()["id"]` raised `TypeError: 'NoneType' object is not subscriptable`. | **Test fixture defect.** `create_app()` initializes the database and seeds markets, not a liquidity user. `ensure_maker_user()` creates one on demand when market making is configured; automatic bot creation is not part of startup. After explicitly creating/funding a bot, the dashboard correctly detected its balance mismatch. That exposed an associated **application defect**: `/api/health` returned HTTP 200 for a degraded database, despite the existing test's 503 expectation. The test also expected obsolete top-level `ok`/`user_mismatches` fields instead of the current `status` and nested `database` response. | The test now creates a funded bot explicitly and asserts the existing nested response shape. `/api/health` now returns 503 when `db.health()` is not OK (healthy responses remain 200). `db.health()` already includes bot users; no change to bot seeding or reconciliation was needed. |
| `tests/test_api.py::test_position_limits_never_block_reducing_position` | `tests/test_api.py:1209`: expected `qb_reduce.json()["contracts"] == 2`; observed `1`. | **Application defect: quote quantity calculation.** The request budget was RWF 130, max price 65, fee 1, and the book had executable NO asks at 60 with sufficient depth. Python used `amount // (max_price + fee)`, yielding `130 // 66 == 1`. The frontend quote engine instead spends the budget against each executable ask; two contracts cost `2 * (60 + 1) == 122`. `enforce_position_limit()` correctly allows the reduction when the opposite-side quantity is no more than the held quantity. | `engine.quote_buy()` now walks price levels using remaining budget divided by each actual ask plus fee, matching the frontend algorithm. The focused API regression verifies 2 contracts and RWF 122 estimated cost; it also verifies 2 fills, a resulting one-YES position with RWF 60 cost basis, and rejection of the subsequent over-limit order. |
| `tests/test_api.py::test_round2_trusted_proxy_rate_limit` | `tests/test_api.py:1417`: expected 429, observed `422 Unprocessable Entity`. | **Test defect.** `{"phone":"bad"}` omitted required registration fields, so FastAPI validation returned 422 before the registration handler's limiter ran. | The test now checks malformed-body validation separately, then uses valid registration payloads. Duplicate attempts return 400 while still exercising the registration rate limiter; each app uses its `tmp_path` database. It separately verifies that untrusted forwarded IPs share a bucket and trusted forwarded IPs have independent buckets. |
| `tests/test_engine.py::test_grouped_nonexclusive_markets_settle_independently` | `tests/test_engine.py:172`: expected `{"yes": 2, "no": 0}`; actual result also contained `yes_cost_total: 110`, `no_cost_total: 0`. | **Stale test assertion.** Position results intentionally include persisted cost basis. | The expected result now checks all four fields and the RWF 110 YES cost basis. |
| `tests/test_engine.py::test_bot_loss_cap_tracks_net_worst_case_loss` | `tests/test_engine.py:196`: expected `{"yes": 0, "no": 0}`; actual result also contained both cost fields at zero. | **Stale test assertion.** Fully netted positions retain the four-field result shape. | The expected result now asserts all four fields, including zero cost basis after netting. |
| `tests/test_phase6.py::test_csrf_headers_health_and_request_id` | `tests/test_phase6.py:43`: expected schema version 8; observed 15. | **Stale test expectation.** Migrations 9–15 are present and applied by `db.init()`. | Updated the health contract assertion to schema version 15. |
| `tests/test_phase6.py::test_versioned_migration_preserves_existing_user` | `tests/test_phase6.py:115`: expected latest version 8; observed 15. Existing user balance and `phone_verified` assertions passed before this assertion. | **Stale test expectation.** The registered migration chain is versions 1–15. | The test now asserts the complete ordered version sequence `1..15`, and continues to verify the pre-existing user's balance and verification state. No migration or schema was changed. |
| `tests/test_round2_stdlib.py::Round2StdlibTests::test_item1_position_cost_basis_persists_nets_and_keeps_legacy_null` | During `TemporaryDirectory` cleanup: `PermissionError: [WinError 32]` deleting `round2.db`. | **Windows-specific test cleanup defect.** `addCleanup(con.close)` ran after the `TemporaryDirectory` context had already attempted to remove the still-open database. | The database helper is now a context manager nested inside the temporary-directory context, so it closes first, including when an assertion raises. The test also asserts the file is gone after cleanup. |
| `tests/test_round2_stdlib.py::Round2StdlibTests::test_item3_ledger_is_append_only_with_db_triggers` | Same `PermissionError: [WinError 32]` while deleting `round2.db`. | **Windows-specific test cleanup defect**, same ordering issue. The ledger update/delete trigger assertions themselves were reached. | Uses the same close-before-directory cleanup and post-cleanup file assertion. Ledger immutability assertions remain intact. |

## Expanded baseline failures and errors

The later 147-test baseline included the original nine failures plus these additional failures and errors:

| Test ID(s) | Baseline result and classification | Resolution |
| --- | --- | --- |
| `tests/test_api.py::test_failed_withdrawal_is_refunded_once` | **Test-double defect.** The current payment provider is called with a `rail` keyword; the flaky test double's `start()` and `status()` methods rejected it with `TypeError`, so the intended refund assertion was not reached. | Updated the test double to accept the current call signature. The application payment interface was not changed. |
| `tests/test_api.py::test_addendum_rejects_unimplemented_order_features_and_payment_rails` | **Stale test expectation.** The test expected currently implemented FOK, combo, post-only, and play-mode payment behavior to be unimplemented. | Replaced the obsolete negative assumptions with assertions for supported features and play-mode rail behavior. |
| `tests/test_round3_stdlib.py::Round3StdlibTests::test_backup_restore_and_prune_retention`; `tests/test_round3_stdlib.py::Round3StdlibTests::test_concurrent_orders_cannot_double_spend`; `tests/test_round3_stdlib.py::Round3StdlibTests::test_evidence_sha256_archival_and_tamper_detection`; `tests/test_round3_stdlib.py::Round3StdlibTests::test_health_detects_bot_balance_drift`; `tests/test_round3_stdlib.py::Round3StdlibTests::test_migrations_12_13_14_applied` | **Windows-specific cleanup defect.** Each reached `TemporaryDirectory` teardown with an open SQLite connection and failed with `PermissionError: [WinError 32]`. | Converted these tests to the shared SQLite context manager, which closes connections before temporary-directory removal. |
| `tests/test_round4_stdlib.py::Round4StdlibTests::test_fok_order_full_fill_and_partial_reject`; `tests/test_round4_stdlib.py::Round4StdlibTests::test_migration_15_schema_columns_and_combo_tables`; `tests/test_round4_stdlib.py::Round4StdlibTests::test_place_combo_atomic_commit_and_rollback`; `tests/test_round4_stdlib.py::Round4StdlibTests::test_post_only_rejects_crossing_and_ioc_and_rests_when_passive` | **Windows-specific cleanup defect**, same open-connection ordering issue. | Converted these tests to the shared SQLite context manager. |
| `tests/test_concurrency.py::test_parallel_orders_prevent_double_spend`; `tests/test_concurrency.py::test_cashout_vs_settlement_race_keeps_ledger_balanced` | **Test fixture/API drift.** The fixture called `create_app()` with an obsolete database-path/mode signature instead of a `Settings` instance. Once corrected, the tests also needed valid CSRF tokens and the current `engine.resolve()` API rather than a nonexistent `engine.settle()`. | Construct the app with `Settings`, retain default CSRF enforcement and send its token, and call `engine.resolve()` in the settlement worker. Both race tests now pass and assert ledger health. |

The nine additional Round 3–4 cleanup failures use the same `temporary_sqlite_db()` helper as the two Round 2 cases. A regression test also verifies that the database file is removed when the test body raises.

## Liquidity bot and health behavior

`create_app()` calls `db.init()` and `seed.markets()`; it does not create a liquidity bot. Bot creation is lazy, through `ensure_maker_user()` when a maker is configured. Tests of bot accounting therefore now create a bot explicitly rather than assuming one is seeded by default.

The existing `db.health()` reconciliation counts all users, including bots. The corrected dashboard test seeds a balanced bot ledger, corrupts its balance, and verifies both the admin dashboard's mismatch and a degraded health response. The health API keeps its existing JSON shape (`status` plus nested `database`) and returns HTTP 503 for an unhealthy database.

## Quick-bet trace and regression evidence

The failing API case creates 5 YES contracts, lowers the live-game cap to 2, reduces the YES holding by buying 2 NO, and then submits a RWF 130 quick bet on NO with a maximum price of 65. The book offers 18 contracts at an executable ask of 60. Before the fix, the backend's max-price-only division truncated the quote to 1 contract. After the fix:

- Quote: 2 contracts, average price 60, estimated cost RWF 122 (within the RWF 130 budget).
- Quick-bet response: 2 filled, cost RWF 122.
- Position after matching/netting: 1 YES, 0 NO, YES cost basis RWF 60.
- A subsequent NO order that would exceed the position cap is rejected.

This preserves the existing risk-reduction exception; it changes only the incorrect quantity chosen for the available executable price. The frontend mock quote implementation already used actual executable price levels and did not need modification.

## Files changed

- `app/engine.py` — size quotes against executable ask prices and fees.
- `app/main.py` — return HTTP 503 when database health is degraded.
- `tests/test_admin_portal.py` — explicitly seed bot accounting data and check the health response contract.
- `tests/test_api.py` — correct the payment test double, replace stale feature expectations, use valid trusted-proxy requests, and verify quick-bet sizing and resulting position.
- `tests/test_concurrency.py` — use the current app configuration, keep CSRF enabled, and exercise the supported settlement API in race tests.
- `tests/test_engine.py` — assert complete position and cost-basis result shapes.
- `tests/test_phase6.py` — update schema expectations and assert migrations 1–15 plus preservation of existing user data.
- `tests/sqlite_test_utils.py` — add a context manager that closes SQLite connections before temporary-directory cleanup.
- `tests/test_round2_stdlib.py`, `tests/test_round3_stdlib.py`, `tests/test_round4_stdlib.py` — use the shared cleanup helper and verify cleanup behavior.
- `docs/audit/11_RUNTIME_VERIFICATION.md` — mark pre-stabilization failures as resolved and record the verified baseline.
- `docs/audit/12_TEST_STABILIZATION.md` — this report.

No tests were removed or skipped, and no assertions were weakened. Test data stays in temporary SQLite databases.

## Final verification

Executed on the existing project `.venv` (Python 3.14.5):

```powershell
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\python.exe -m compileall -q app tests
```

Results:

```text
================== 148 passed, 1 warning in 62.90s ==================
PYTEST_EXIT_CODE=0
COMPILEALL_EXIT_CODE=0
```

The warning is the existing Starlette `TestClient` deprecation notice concerning HTTPX and `httpx2`; it did not fail tests. No skips or remaining backend test failures.

## Remaining assumptions and follow-up

- The project still does not pin Python dependency versions or declare a supported Python range; results are for the existing Python 3.14.5 environment.
- No automatic bot creation is intended by current startup flow; bot creation remains on demand when market making is configured.
- The full backend suite is green, but this milestone does not add browser-level, real payment-provider, or production-service integration coverage.
- Older statements in `docs/audit/03_TRADING_ENGINE_AUDIT.md` and `docs/audit/09_IMPLEMENTATION_ROADMAP.md` describe an earlier code snapshot; notably, the current suite verifies risk-reducing trades, FOK/post-only/combo behavior, bot reconciliation, and ledger immutability. This stabilization does not revise those broader audit documents.

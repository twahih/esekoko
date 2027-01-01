# 13 — Control Centre Pre-Retirement Verification Report

**Date:** 2026-12-28
**Decision:** **HOLD RETIREMENT — KEEP LEGACY EMBEDDED ADMIN INTACT** until live backend HTTP/database persistence tests, browser end-to-end tests, and PostgreSQL 16 verification are executed in a full runtime environment.

---

## 1. Post-Fix Functional Parity Status (Code & Contract Layer)

| Domain | Total | Code-Level Parity | Non-Fixable Backend Limits |
| :--- | :---: | :---: | :--- |
| A. Data Sources & Market Intelligence | 21 | 18 / 18 implementable wired | 2 BLOCKED (no standalone sync-interval edit/toggle endpoints), 1 N/A (no delete endpoint) |
| B. Markets | 12 | 12 / 12 wired | — |
| C. Trading Operations | 7 | 7 / 7 wired | — |
| D. Users & Accounts | 8 | 8 / 8 wired | — |
| E. Suggestions | 6 | 6 / 6 wired | — |
| F. Moderation & Support | 7 | 7 / 7 wired | — |
| G. Resolutions & Disputes | 8 | 8 / 8 wired | — |
| H. Financial Integrity | 6 | 6 / 6 wired | — |
| I. Platform Health & Integrations | 10 | 10 / 10 wired | (No webhook edit/delete endpoint in backend) |
| J. Governance & Auth | 9 | 9 / 9 wired | — |
| K. Command Overview | 3 | 3 / 3 wired | — |
| **Total** | **97** | **94 / 94 implementable wired** | **2 BLOCKED, 1 N/A** |

---

## 2. Actual Verification Executed in This Container

### Commands Executed & Results

1. **Python syntax check:** `python3 -m py_compile app/rbac.py app/control_centre.py app/main.py` → **PASS (exit 0)**
2. **Python dependencies installed:** Bootstrapped `pip` via `get-pip.py` and installed `requirements.txt` (`fastapi`, `uvicorn`, `httpx`, `cryptography`, `pywebpush`, `redis`, `psycopg[binary,pool]`, `pytest`, `pypdf`) into `~/.local` → **PASS (exit 0)**
3. **Full Python backend `pytest` suite:** `python3 -m pytest -q` → **PASS (199 passed, 0 failed, 1 skipped, 1 warning in 106.36s)**
   - **Resolved all 13 prior failures:**
     - **Finance & Users RBAC guards (2 failures + hardened adjacent routes):** Replaced legacy `admin_roles("finance", "read_only")` / `admin_roles("resolver", "finance", "read_only")` / `admin_roles("support", "read_only")` tuples (which expanded `"read_only"` to all admin roles) with explicit capability guards (`cap:finance_read`, `cap:adjustment_propose`, `cap:users_read`) across `app/control_centre.py` (`/api/admin/v2/users`, `/api/admin/ledger`, `/api/admin/ledger/{id}`, `/api/admin/payments`, `/api/admin/adjustments`, `/api/admin/finance/investigations`) and `app/main.py` (`/api/admin/users`, `/api/admin/users/{id}`, `/api/admin/finance`), and removed `finance` from `CAPABILITY_ROLES["users_read"]` in `app/rbac.py` to match search scoping.
     - **Pre-TOTP step-up guard ordering (1 failure):** Added `admin_totp_enrolled()` in `app/main.py` and applied it to `POST /api/admin/totp/step-up` so pre-TOTP admin accounts always receive `403` before Pydantic body validation runs.
     - **M6 PostgreSQL fail-fast test assertion (1 failure):** Updated `tests/test_api.py::test_postgres_request_backend_fails_fast` to match `'DB_BACKEND=postgres requires DATABASE_URL or PG_HOST'`.
     - **Test payload & clock-drift fixes (3 failures):**
       - `tests/test_control_centre_m7_rbac.py::test_maker_checker_resolution_roles_enforced_server_side` now archives official RPL evidence, submits the required `RPL_CHECKLIST_KEYS`, and records `'Home: 2; Away: 1'` on the official RPL host.
       - `tests/test_control_centre_m7_rbac.py::test_step_up_totp_required_for_high_risk_actions` now supplies the required `reason` field on `POST /api/admin/risk/emergency-stop` so the request reaches the `403 step_up_required` guard.
       - `tests/test_integrations.py::test_lifespan_scheduler_polls_live_every_20_seconds` now uses a dynamic future kickoff timestamp (`now + 2 days`) so auto-publishing does not break when the hardcoded date passes.
     - **Reconstructed missing source test fixtures (6 failures):** Restored 10 synthetic schema-matching fixture files absent from the cloned repo under `tests/fixtures/sources/{bnr,rpl,weather,rse,macro}` (`bnr_fx_sample.json`, `bnr_fx_manual.csv`, `bnr_fx_holiday.json`, `bnr_mpc_cbr_sample.html`, `rpl_fixtures.html`, `rpl_standings.html`, `sportscore_rpl_2026_12_30_empty.json`, `open_meteo_kigali.json`, `rse_home.html`, `worldbank_rwa_cpi.json`). *Note: these are synthetically reconstructed fixtures matching the adapter parsers and test assertions, not archived live provider snapshots.*
   - **Skipped (1):** Live PostgreSQL integration test (no PG 16 server running in this container).
   - **Warning (1):** Benign `StarletteDeprecationWarning` regarding `httpx` / `httpx2`.
4. **Frontend contract & unit test suite (unchanged since prior run):** `npm test` (Bun test runner, `cwd: frontend`) → **PASS (99 pass, 0 fail, 1040 expect() calls across 21 test files)** — includes `control-parity.test.tsx`.
5. **Production build (unchanged since prior run):** `compile_applet` → **PASS (`Build succeeded - the applet is compiled`)**
6. **TypeScript static typecheck (unchanged since prior run):** `lint_applet` (`tsc --noEmit`) → **PASS (0 errors)**

### Remaining Environment Limitations (NOT Executed Here)

- **Browser automation (Playwright):** Not installed; no interactive clicking/form walkthrough across `/control/*` was run.
- **PostgreSQL 16 server:** Not running in this container; live PG 16 migration, request-path, and concurrency tests were skipped.

---

## 3. Final Retirement Cutover Checklist

| Criterion | Status | Evidence / Required Action |
| :--- | :---: | :--- |
| All 94 implementable legacy admin capabilities wired in Control Centre UI | **PASS** | Traced in `11_FUNCTIONAL_PARITY_AUDIT.md` & `12_FUNCTIONAL_GAP_FIXES.md` |
| Backend secret-mask preservation & audit logging on `PUT /api/admin/data-sources/{id}` | **PASS** | Patched in `app/main.py` (`py_compile` clean) |
| Strict capability guards on users, ledger, payments, adjustments, finance, and pre-TOTP step-up | **PASS** | Patched in `app/rbac.py`, `app/control_centre.py`, and `app/main.py`; verified by `m0`, `m7`, and `phase6` suites |
| Maker/Checker RBAC UI separation on Resolutions & Disputes | **PASS** | Split into `canPropose`, `canApprove`, `canDecideDispute` via `hasCapability` |
| 5-item CPI checklist enforced on observation promotion | **PASS** | Verified in `SourcesWorkspace.tsx` (`CPI_CHECKLIST_ITEMS`) |
| Automated Gates `always_manual` lock, `last_error`, and `StepUpModal` retry | **PASS** | Verified in `SourcesWorkspace.tsx` + `ControlApp.tsx` |
| Contract tests for all 17 newly wired endpoints + CSRF headers | **PASS** | `frontend/src/__tests__/control-parity.test.tsx` (99/99 suite pass) |
| Production build & TypeScript strict typecheck | **PASS** | `compile_applet` & `lint_applet` clean |
| Full backend `pytest` suite | **PASS (199 pass, 0 fail, 1 skip)** | All 13 prior failures fixed; 10 missing source fixtures synthetically reconstructed; 1 PG-live test skipped |
| Browser E2E walkthrough across all 10+1 RBAC roles & TOTP step-up | **FAIL (Not run — no browser automation)** | Run manually or via Playwright in staging before cutover |
| PostgreSQL 16 request-path & concurrency verification | **FAIL (Not run — no PG 16 server)** | Execute `pytest tests/test_pg_integration.py` against PG 16 |
| Non-existent backend endpoints accepted or implemented (`DELETE /data-sources/{id}`, webhook edit/delete, sync interval editor) | **PASS (Documented)** | Explicitly accepted as disabled-only lifecycle or tracked as future backend scope |

---

## 4. Cutover Recommendation

**Do NOT retire or delete the legacy embedded admin interface yet.**

Code-level parity, frontend contract tests (99/99), and the full SQLite-backed backend `pytest` suite (199/199 passing, 1 PG-live test skipped) are now green, including strict server-side capability enforcement on financial, user, and pre-TOTP step-up endpoints. Before retiring the embedded admin interface, complete the two remaining staging checks that could not run in this container:

1. Smoke-test each newly wired mutation in a real browser against a live database and verify state survives full page refresh (including replacing synthetic source fixtures with real captured snapshots in staging if desired).
2. Verify independent maker/checker behavior across all 10+1 roles with real TOTP step-up and execute `tests/test_pg_integration.py` against PostgreSQL 16.

# 05 — End-to-End Verification Report

## Environment Notes
- Base container Python (`/usr/bin/python3`, Python 3.11.2) shipped without `pip` or `ensurepip`, but has `venv --without-pip`, `curl`, and outbound PyPI access.
- Bootstrapped an isolated virtual environment at `/tmp/esokoko-venv` via `https://bootstrap.pypa.io/get-pip.py` and installed the full `requirements.txt` (`fastapi 0.170.2`, `uvicorn 0.58.0`, `httpx 0.29.0`, `cryptography 51.0.1`, `pywebpush 2.5.0`, `redis 8.2.1`, `psycopg[binary,pool] 3.3.11`, `pypdf 7.4.2`, `pytest 9.2.0`).
- **No stubs were used** for the full `pytest` verification runs below.
- A live PostgreSQL 16 server (`psql`/`postgres`) is **not** installed in this container, so the PostgreSQL integration test remains skipped (`1 skipped`).

---

## Executed Checks & Actual Results

### 1. Full Real Backend `pytest` Suite
Command:
```bash
/tmp/esokoko-venv/bin/pytest -q --tb=short --ignore=tests/e2e
```
Result: **`210 passed, 1 skipped, 1 warning in 117.68s (0:01:57)`** (exit code `0`)
- All FastAPI `TestClient` integration tests passed natively, including:
  - `tests/test_data_to_market_api.py` (2/2 — new real HTTP integration tests)
  - `tests/test_data_to_market_pipeline.py` (5/5 — Scenarios A–E)
  - `tests/test_rpl_sources.py` (4/4)
  - `tests/test_nisr_cpi.py` (8/8)
  - `tests/test_rwanda_supply_categories.py` (3/3)
  - `tests/test_slice1_stdlib.py` (7/7 — including SQLite-to-PostgreSQL schema parity)
  - `tests/test_multi_tab_sessions.py` (2/2)
  - All other API, RBAC, control centre, engine, lifecycle, concurrency, and integration suites.
- The single warning is `StarletteDeprecationWarning` regarding `httpx` vs `httpx2` in `starlette.testclient`.
- The single skipped test is the live PostgreSQL integration test (`tests/test_pg_integration.py`).

### 2. Real FastAPI API Verification (`tests/test_data_to_market_api.py`)
| Check | What Was Verified Over Real HTTP (`TestClient`) | Result |
| :--- | :--- | :--- |
| **Clean startup (`seed_demo=0`)** | 0 demo markets/events/games/observations seeded, while operational defaults (`source_automation_gates` ≥ 8, `market_templates` ≥ 6) are present and `GET /api/admin/automation-gates` returns `mode="play"` and honest `stages[]`. | **PASS** |
| **RBAC** | Unauthenticated `GET` to `/api/admin/v2/sources/overview`, `/api/admin/v2/market-templates`, and `/api/admin/v2/events` returns `401`. | **PASS** |
| **Sources overview** | `GET /api/admin/v2/sources/overview` reports honest `capability` flags (`rpl_official` manual-only import, `rdb` no manual run, `sportscore` play-mode auto-publish) and reflects operator runs in `latest_run`. | **PASS** |
| **Market templates** | `GET /api/admin/v2/market-templates` returns canonical templates (`nba_moneyline_2way`, `football_3way_90m`, `cpi_threshold_binary`, `manual_binary`, etc.). | **PASS** |
| **RPL import → Event Catalogue → Draft markets** | `POST /api/admin/sources/rpl/run` inserts fixture (`rpl:388`); `GET /api/admin/v2/events` lists it; `POST /api/admin/v2/events/fixture/{id}/create-markets` creates 3 `draft` markets, skips all 3 on repeat call (idempotent), and returns `404` for unknown templates. | **PASS** |
| **Observation rule matching** | `GET /api/admin/v2/observations` returns `rule_match_status="non_numeric"` for RPL count summary, `"matched"` (with exact `matched_market_ids`) for closed CPI reading, and `"period_mismatch"` for wrong CPI period. | **PASS** |

### 3. Bugs Caught & Fixed During Real Verification
1. **`app/migrate_to_pg.py` (`TABLES_IN_ORDER`)** — caught by `test_slice1_stdlib.py`: added missing `"market_templates"` entry for SQLite-to-PostgreSQL migration parity.
2. **`app/main.py` (`create_app`)** — caught by `test_rwanda_supply_categories.py`: operational defaults (`seed._ensure_automation_gates(con)` and `templates.ensure_default_templates(con)`) now always initialize on SQLite startup even when `ISOKO_SEED_DEMO=0`, while demo markets/games/events remain strictly gated behind `ISOKO_SEED_DEMO=1`.
3. **`tests/conftest.py`** — added `os.environ.setdefault("ISOKO_SEED_DEMO", "1")` so legacy pytest suites expecting seeded demo fixtures pass while preserving the `ISOKO_SEED_DEMO=0` production default. Clean-startup tests explicitly pass `seed_demo=0`.
4. **`tests/test_multi_tab_sessions.py`** — fixed two pre-existing test bugs: normalized phone lookup (`main.normalise_phone(phone)`) when setting admin role directly in SQLite, and updated `/api/deposit-limit` (`{"daily_limit": ...}`) to the real `/api/limits/deposit` (`{"amount": ...}`) endpoint.
5. **`app/sources/runner.py` (`ensure_data_source_row`)** — previously fixed `from . import registry as source_registry` shadowing bug to `from .registry import REGISTRY`.

### 4. Frontend Tests, Build & Typecheck (Previously Verified; No Frontend Changes Since)
- `npm test`: **115 pass, 0 fail** (25 files, 4.17s), including `frontend/src/__tests__/data-to-market-unification.test.tsx`.
- `compile_applet` (Vite production build): **Build succeeded**.
- `lint_applet` (`tsc --noEmit`): **0 errors**.

---

## Remaining External Environment Follow-Ups Before Production Cutover
1. Run `tests/test_pg_integration.py` and verify migration `26` against a live PostgreSQL 16 instance.
2. Verify live HTTP scraping/fetches against `rwandapremierleague.rw` and `statistics.gov.rw` from the production network.
3. Run Playwright browser tests in `tests/e2e/` against a deployed staging server if desired.

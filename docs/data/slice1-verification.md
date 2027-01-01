# Slice 1 Verification and Slice 1.1 Cleanup

Verification date: 2026-12-29

## Repository state

The requested owner commit was not available in this clone:

- `git rev-parse HEAD` -> `160885d4c6f96abb66a0aebc3c124ffde9cb464f`
- `git cat-file -t 05d79985fca49cb68b2429079d86064b8e8f6dac` ->
  `fatal: bad object`

The hash `05d79985fca49cb68b2429079d86064b8e8f6dac` came from an earlier
user message in this conversation, which said it was the latest/current
commit. It was not obtained from Git, a commit lookup, or repository
metadata. Because that object is absent, the historical 27-file diff review
remains NOT RUN.

The current worktree is the repository's initial commit plus the Slice 1.1
cleanup changes listed below. No commits or pushes were made.

## Slice 1.1 cleanup results

| Status | Check | Command / output |
|---|---|---|
| FIXED | PostgreSQL request backend fails fast | `Settings.validate()` now rejects `DB_BACKEND=postgres` with `PostgreSQL request handling is not implemented; set DB_BACKEND=sqlite`. Targeted test passed. |
| FIXED | KYC stale test | `test_identity` now expects default `pending`, preserves duplicate-ID rejection, and explicitly approves through the admin KYC route. |
| FIXED | Schema health stale assertion | `test_csrf_headers_health_and_request_id` now compares health against the maximum migration version from `migrations.MIGRATIONS`. |
| FIXED | Migration sequence stale assertion | `test_versioned_migration_preserves_existing_user` now compares the applied sequence with `migrations.MIGRATIONS`, preserving the existing-user balance and phone-verification assertions. |
| FIXED | Windows build | `npm run build` now uses `cross-env`; PowerShell run completed and release verification reported `RELEASE VERIFY OK`. |
| FIXED | npm test command | Added `"test": "bun test frontend/src/__tests__"` and verified through a temporary Bun 1.5.0 runtime. |
| FIXED | A5 Dockerfile assumption | A5 now checks actual package build wiring and the mock-mode guard without requiring a root Dockerfile. |

## Exact commands and results

### Backend

- `python -m pytest -q tests/test_api.py::test_identity tests/test_api.py::test_postgres_request_backend_fails_fast tests/test_phase6.py::test_csrf_headers_health_and_request_id tests/test_phase6.py::test_versioned_migration_preserves_existing_user`
  -> 4 passed in 6.64s
- `python -m pytest -q`
  -> 163 passed in 124.15s
- `python -m compileall -q app tests`
  -> PASS, exit 0

### Frontend

- `npm run lint`
  -> PASS, exit 0
- `npm run build`
  -> PASS; Vite build completed and `RELEASE VERIFY OK: scanned 2 file(s), 0 mock/demo markers found`
- `npm exec --yes --package=bun@1.5.0 -- npm test`
  -> 73 passed, 0 failed across 12 files
- `npm install --package-lock-only --ignore-scripts --no-audit --no-fund`
  -> PASS; package lock updated for `cross-env`
- `npm install --ignore-scripts --no-audit --no-fund`
  -> PASS; 8 packages added
- `npm ci --ignore-scripts --no-audit --no-fund`
  -> FAIL on Windows with `EPERM` unlinking a native `lightningcss` module
  already in use. `npm install` restored dependencies; build, tests, and lint
  then passed.

### Repository and schema

- `git diff --check`
  -> PASS, exit 0
- Real PostgreSQL 16 disposable-container parity check from the Slice 1
  verification:
  -> 61 SQLite tables and 61 PostgreSQL tables; exact column sets matched
- PostgreSQL migration utility:
  -> disposable SQLite seed copied all 21 schema migrations and seeded tables

## Why the stale backend tests changed

1. **`test_identity` expected `verified`.**
   The application deliberately defaults `KYC_AUTO_APPROVE=0`, so a valid KYC
   submission is `pending` and requires manual review. The test now asserts
   `pending`, verifies duplicate-ID rejection, then uses the explicit admin
   approval route and asserts the account becomes `verified`.

2. **`test_csrf_headers_health_and_request_id` expected schema 16.**
   The current schema is 21. The test's purpose is to verify health reporting,
   not to freeze a historical schema number. It now compares the health
   response to the maximum version in `migrations.MIGRATIONS`.

3. **`test_versioned_migration_preserves_existing_user` expected versions 1–16.**
   The current migration registry includes 21 versions. The test's purpose is
   to verify that all current migrations preserve an existing user. It now
   compares applied versions to the full migration registry, while retaining
   balance, phone-verification, push-table, and alert-column assertions.

## Scope review without the missing commit

The current `app/sources/` contents were read directly. No CPI, BNR, or RPL
market adapter exists.

| File | One-line description |
|---|---|
| `app/sources/__init__.py` | Exports the reusable source framework modules and registry helpers. |
| `app/sources/base.py` | Defines the source-adapter protocol and normalized fetch result contract. |
| `app/sources/cli.py` | Provides source registry inspection and dry-run CLI output. |
| `app/sources/crosscheck.py` | Performs deterministic Decimal rule evaluation and primary/secondary mismatch checks. |
| `app/sources/registry.py` | Registers the generic dummy source and the existing SportScore source definitions. |
| `app/sources/runner.py` | Implements SSRF-safe fetch, job leases, and immutable first-published observation vintages. |
| `app/sources/sportscore.py` | Implements the existing SportScore basketball connector and normalization helpers. |

No file in `app/sources/` contains a CPI, BNR, or RPL market adapter.

## Database and Redis conclusions

- SQLite is the production target for now.
- PostgreSQL is documented as schema parity only and is not supported for
  serving requests.
- `DB_BACKEND=postgres` now fails at startup with a clear error.
- Redis is not required by Slice 1. The app uses an in-memory fallback and
  completed health/worker checks with `REDIS_URL=""`.

## Remaining NOT RUN

- Historical 27-file diff review: NOT RUN because commit
  `05d79985fca49cb68b2429079d86064b8e8f6dac` is absent from this clone.
- Linux CI/runtime matrix: NOT RUN; verification was performed on Windows.
- Public-domain HTTPS/ACME issuance: NOT RUN.
- Real-money provider or legal-signoff checks: NOT RUN and outside Slice 1.

## Remaining failures

- Clean `npm ci`: FAIL in this Windows environment because a native
  `lightningcss` file was locked by another process. The lockfile-based
  `npm install` restore succeeded, and the build/test/lint commands passed
  afterward.

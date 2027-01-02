# F. Testing Strategy

## 1. Current Testing Pain Points `[Verified]`

- **High Coupling & Slow Suite Feedback:** `tests/conftest.py` defaults `ISOKO_SEED_DEMO=1`, and backend pytest suites (`327 passed` taking **216s / 3m36s**) repeatedly boot the full `create_app()` FastAPI closure and write to SQLite just to test domain validation, matching math, or RBAC rules.
- **Closure-Bound Testability Blocker:** Because 159 endpoints and helpers live inside `create_app()` (`app/main.py:1304–8998`), tests cannot mount an isolated slice or swap fake payment/LLM/clock adapters via `app.dependency_overrides` cleanly.
- **Single-Dialect CI Coverage Gap:** Fast CI exercises SQLite almost exclusively, leaving PostgreSQL-specific concurrency (`SELECT ... FOR UPDATE`), `pg.py` schema parity, and `db_adapter.translate_sql` edge behaviors under-tested.

---

## 2. Target 5-Layer Test Pyramid

| Layer | Share & Speed Target | Scope | Isolation & Doubles |
|---|---|---|---|
| **1. Domain Unit Tests** | ~55% (<1s total) | Matching priority/netting, `PAYOUT = 100` invariants, cashout quoting, market state transitions, 2A maker != checker rules, observation revision detection, alert triggers. | Zero DB, zero FastAPI, zero network; pure inputs/outputs + `FrozenClock`. |
| **2. Application Use-Case Tests** | ~25% (<5s total) | `PlaceOrder`, `SettleMarket`, `ProposeDetermination`, `InitiateDeposit`, `RunAiJobStep`, `EvaluateAlerts` transaction boundaries and emitted `OutboxRecord`s. | `InMemoryUnitOfWork` + `FakePaymentRail`, `FakeChatAdapter`, `FakeClock`. |
| **3. Dual-Dialect DB & Concurrency Tests** | ~12% | Real SQLite (WAL) **and** PostgreSQL (`psycopg_pool`) tests: append-only `ledger`/`audit` triggers, `CHECK (balance >= 0)`, concurrent double-spend races under `SELECT ... FOR UPDATE`, `worker_leases`, Alembic upgrades. | Parameterized fixture running critical repository & race suites on both SQLite and PostgreSQL. |
| **4. Contract & External Adapter Tests** | ~5% | Backend FastAPI OpenAPI schema vs. `frontend/src/api/contracts`, `MockAdapter` parity, SSRF IP/DNS blocking, MoMo/Airtel/SportScore/LLM parsing & retry/backoff behavior. | FastAPI `TestClient` with `dependency_overrides`; `httpx.MockTransport` with recorded fixtures (zero live network calls). |
| **5. Worker & E2E Tests** | ~3% | `WorkerRuntime` multi-loop isolation, crash-lease expiry recovery, and critical user/operator journeys in Chromium (Auth, Trade, Cash-out, Wallet, Discovery, 2A Resolution). | Existing `scripts/run-e2e.mjs` + Playwright against built frontend and isolated DB. |

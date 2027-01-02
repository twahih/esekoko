# B. Architecture Research and Decisions

This section evaluates architectural alternatives against authoritative engineering practice—Martin Fowler (*Monolith First*, *Patterns of Enterprise Application Architecture*), Eric Evans & Vaughn Vernon (*Domain-Driven Design*), Alistair Cockburn (*Hexagonal Architecture*), Robert C. Martin (*Clean Architecture*), Percival & Gregory (*Architecture Patterns with Python* — Repository & Unit of Work), Shopify’s Modular Monolith architecture, and Chris Richardson (*Transactional Outbox*).

---

## 1. Architectural Decision Matrix

| Decision Area | Options Evaluated | Chosen Approach | Rationale & Rejected Alternatives |
|---|---|---|---|
| **System Topology** | 1. Current closure monolith<br>2. **Modular Monolith**<br>3. Microservices now | **Modular Monolith** | Trading, collateral reservation, netting, and settlement must execute in one atomic database transaction (`ledger_sum == 0`, `balance >= 0`). Microservices now would turn 3ms in-process fills into fragile distributed sagas and break the single-process SQLite pilot. Modular monolith gives team/module isolation at near-zero ops cost (Fowler *Monolith First*, Shopify model). |
| **Internal Module Style** | 1. Horizontal technical layers (`routes/`, `models/`, `crud/`)<br>2. Rigid 5-layer Clean/Onion everywhere<br>3. **Bounded Context Vertical Slices + Hexagonal Ports + Functional Core** | **Vertical Context Slices + Hexagonal Hybrid** | Horizontal technical layers scatter a single feature across global folders and recreate `main.py`/`crud` bottlenecks. Heavy Onion boilerplate over-engineers simple read endpoints. Grouping by **Bounded Context** with a **Functional Core** for domain math and **CQRS-lite** read queries balances rigor with pragmatism. |
| **Object & Domain Modeling** | 1. Raw SQL dicts everywhere<br>2. ActiveRecord ORM entities<br>3. **Pure Value Objects (`@dataclass(frozen=True)`) + Entities with Invariant Methods + Protocol/ABC Adapters** | **Pure Domain Models + Selective OOP** | Raw `sqlite3.Row`/`CompatRow` leaks schema details into routes and views. ActiveRecord mixes matching logic with SQL sessions. Pure dataclasses/entities enforce invariants in memory without DB coupling, while ABC/`Protocol` polymorphism cleanly models payment rails, LLM providers, and source connectors. |
| **Database Abstraction (SQLite + PostgreSQL)** | 1. Keep `db_adapter.translate_sql` regexes + split DDL (`db.py`/`pg.py`)<br>2. Full SQLAlchemy ORM<br>3. **Explicit `UnitOfWork` + Dialect-Clean Repositories + Unified Alembic Migrations** | **UoW + Explicit Repositories + Alembic** | Regex translation hides concurrency gaps (`READ COMMITTED` vs `BEGIN IMMEDIATE`) and drifts from `pg.py`. Full ORM fights bulk upserts and append-only triggers. Explicit `UnitOfWork` + SQLAlchemy Core (or curated dialect queries) + one Alembic migration chain keeps SQLite and PostgreSQL strictly aligned. |
| **Async & Cross-Module Events** | 1. Inline HTTP/direct writes across modules<br>2. External Kafka/RabbitMQ cluster<br>3. **In-Process Ports (sync invariants) + DB Transactional Outbox + DB-Leased Worker** | **In-Process Ports + DB Outbox** | Reuses eSokoko’s existing DB worker/lease design (`app/push.py`) without adding Redis/Kafka as hard single-node dependencies. Prevents dual-write bugs by recording outbox events in the same ACID transaction as state changes. |
| **API & Frontend Organization** | 1. Closure-bound routes + `App.tsx`/`controlApi.ts` monoliths<br>2. **Stateless FastAPI `APIRouter`s + `Depends()`; Frontend Feature Slices + Unified `api/` SDK** | **Router Slices + Feature Slices** | Replaces 218 nested closures in `create_app()` with standard FastAPI routers testable via `dependency_overrides`. Scales the existing `frontend/src/api/` and `components/portfolio/` patterns across all views and Control Centre workspaces. |

---

## 2. The Eight Bounded Contexts of eSokoko

Derived from existing tables, workflows, and RBAC roles (`app/rbac.py`), eSokoko naturally partitions into **8 Bounded Contexts** plus a small **Platform Kernel**:

1. **`identity`:** Authentication, sessions, phone OTP, password resets, TOTP 2FA & admin step-up, KYC/NID uniqueness, self-exclusion, RBAC capability enforcement.
2. **`markets`:** Events, mutually exclusive groups, trilingual market definitions/clarifications, lifecycle state machine (`draft -> scheduled -> open -> paused -> closed -> determined -> disputed -> settled/voided`), determinations, disputes, suggestions, watchlists.
3. **`trading`:** Binary CLOB order validation (`1..99` RWF, `GTC`/`IOC`/`FOK`, `post_only`), price-time matching, YES/NO netting (`PAYOUT = 100`), cashout quoting, combo legs, risk limits, emergency stop, automated liquidity bots.
4. **`clearing`:** Append-only double-entry `ledger`, `system_accounts` (`collateral`, `fees`), user balances & collateral reserves, payment rails (`MoMo`, `AirtelMoney`, `Bank`, `Card`, `Fake`), payment webhooks, portfolio snapshots, market settlement payouts, 2A settlement adjustments.
5. **`discovery`:** Story clusters, content items, soft content links, editorial review/conflict states, Watch queue, `agent_jobs`, `ai_usage_ledger`, `BaseChatAdapter` LLM integration.
6. **`ingestion`:** Data sources, scheduled sync jobs, raw payloads, immutable `first_published`/`revised` observations, sports tables (`teams`, `games`, `standings`), domain connectors (`SportScore`, `RPL`, `NISR CPI`, `BNR FX`, `Open-Meteo`, `RSE`, `RSS`, `YouTube`, `X`, `Generic HTTP`), automation gates.
7. **`social`:** Community posts, comments, reports/moderation, chat/messages, price alerts, user notifications, Web Push subscriptions & outbox.
8. **`control`:** Control Centre BFF/composition endpoints (global admin search, 2A approvals orchestrator, platform health diagnostics, webhooks/API key governance, `admin_audit`).

# eSokoko — Architecture & Software Design Evaluation

**Status:** Stages 0–5 implemented and verified (modular monolith boundaries, `APIRouter` extraction, pure domain cores & transactional outbox, unified SQLite/PostgreSQL Alembic baseline & schema parity, unified frontend API domains & release-stubbed `App.tsx` isolation, and extraction-ready service boundaries with profile-scoped `worker_main.py`).  
**Scope:** Full-stack assessment, target architecture, and staged migration roadmap for the eSokoko prediction market backend, background workers, SQLite/PostgreSQL persistence, consumer SPA, and Control Centre SPA.

---

## Documents in This Directory

| Document | Deliverable | Focus |
|---|---|---|
| [`01_CURRENT_ARCHITECTURE_ASSESSMENT.md`](./01_CURRENT_ARCHITECTURE_ASSESSMENT.md) | **Section A** | Verified component inventory, AST dependency cycles, mega-closures, persistence/concurrency risks, and strengths to preserve |
| [`02_RESEARCH_AND_ARCHITECTURE_DECISIONS.md`](./02_RESEARCH_AND_ARCHITECTURE_DECISIONS.md) | **Section B** | Architecture pattern evaluation, bounded contexts, OOP vs. functional core, SQLite/PostgreSQL parity, and rejected alternatives |
| [`03_TARGET_ARCHITECTURE.md`](./03_TARGET_ARCHITECTURE.md) | **Section C** | Target Modular Monolith diagram, dependency & data-access rules, transactional outbox, and API/worker/frontend boundaries |
| [`04_PROPOSED_FOLDER_AND_MODULE_STRUCTURE.md`](./04_PROPOSED_FOLDER_AND_MODULE_STRUCTURE.md) | **Section D** | Concrete backend and frontend folder trees, naming conventions, and placement rules |
| [`05_OO_AND_DESIGN_GUIDELINES.md`](./05_OO_AND_DESIGN_GUIDELINES.md) | **Section E** | Practical SOLID, value objects vs. entities vs. protocols, FastAPI DI, transaction hygiene, and CI boundary guardrails |
| [`06_TESTING_STRATEGY.md`](./06_TESTING_STRATEGY.md) | **Section F** | Current testing pain points and target 5-layer test pyramid (pure unit through dual-dialect DB & E2E) |
| [`07_EVOLUTION_ROADMAP.md`](./07_EVOLUTION_ROADMAP.md) | **Section G** | Staged zero-rewrite migration roadmap (Stages 0–5), future service extraction triggers, and migration risks |

---

## Executive Answers to the Three Core Questions

1. **What architecture should eSokoko adopt today, and why?**  
   A **Modular Monolith organized around 8 Domain Bounded Contexts**, combining **Functional Core / Imperative Shell** (for deterministic CLOB matching, collateral math, pricing, and lifecycle rules) with **Ports & Adapters (Hexagonal) + Unit of Work / Repository** at I/O boundaries. eSokoko’s primary pain comes from structural entanglement inside one mega-closure (`app/main.py` `create_app()` = 7,695 lines / 218 nested closures), circular imports, dual-schema drift, and oversized UI files—not single-process throughput limits. A modular monolith restores clear boundaries without breaking the strict ACID invariants required across order matching, collateral reservation, and ledger settlement.

2. **How should the codebase, modules, classes, and dependencies be structured?**  
   - **Backend:** Decompose `app/` into self-contained bounded-context modules (`identity`, `markets`, `trading`, `clearing`, `discovery`, `ingestion`, `social`, `control`) over a minimal `platform/` kernel. Replace closure-injected `register_*_routes` factories with stateless FastAPI `APIRouter`s wired via `Depends()` from a thin composition root (`app/container.py` + `app/main.py`).
   - **Frontend:** Keep the two Vite entrypoints (`index.html` consumer app and `control.html` Control Centre), consolidate all HTTP transport under `frontend/src/api/`, decompose `App.tsx`, `HomeView.tsx`, `BetTicket.tsx`, and `controlApi.ts` into domain feature slices (mirroring `components/portfolio/`), and stop duplicating server matching math inside production bundles.

3. **How does this architecture scale cleanly without blocking a future transition to microservices?**  
   Every cross-context interaction crosses either a narrow **Port interface** or the **Transactional Outbox (`outbox_events`)**, never cross-context table joins or internal imports. When scale or team autonomy warrants extraction, `discovery` (AI/curation), `ingestion` (external sources/connectors), and `social` can be carved out into independent processes/services simply by replacing their in-process port/outbox relay with remote transport—while `trading` + `clearing` remain co-located to protect ACID financial correctness.

---

## Implementation Status (Evaluated Against Roadmap)

| Stage | Scope | Status | Verification Guardrail |
|---|---|---|---|
| **0** | DB connection routing, tx hygiene, `RateLimiter` port, boundary checks | Implemented | `scripts/check-architecture.py` |
| **1** | `app/container.py`, cycle removal, stateless `APIRouter` extraction (`app/main.py` -> 335 LOC) | Implemented | `scripts/check-architecture.py` (0 circular SCCs) |
| **2** | Pure `domain/` cores (`trading`, `clearing`, `markets`), `UnitOfWork`, `outbox_events` + relay | Implemented | `tests/test_stage2_domain_and_outbox.py` |
| **3** | Unified Alembic baseline (`0001_esekoko_baseline`), `app/platform/db/` dialect helpers, PG `FOR UPDATE`, SQLite/PG parity | Implemented | `scripts/check-schema-parity.py` (80 = 80 tables) |
| **4** | Unified `frontend/src/api/domains/`, `shared/stateSelectors.ts`, release-stubbed `localExchangeFallback`, zero direct `engine.ts` imports in UI | Implemented | `scripts/check-frontend-boundaries.mjs` + `npm run build` |
| **5** | `app/platform/service_boundaries.py`, ACID core lock (`trading` + `clearing`), versioned `EventEnvelope` v1, profile-scoped `app/worker_main.py` | Extraction-ready (split deferred until triggers fire) | `scripts/check-extraction-readiness.py` |

**Iterative Follow-Up Backlog (Report-Only Warnings):** Blocking CI guardrails are wired in `.github/workflows/ci.yml` and `npm run check:boundaries`. Remaining oversized legacy files (>600 LOC) are tracked by `scripts/check-architecture.py` (22 backend warnings; `app/trading_ops.py` split into `app/modules/trading/ops/`) and `scripts/check-frontend-boundaries.mjs` (53 frontend warnings; `ComboBuilderModal.tsx` split into `frontend/src/features/combos/`).


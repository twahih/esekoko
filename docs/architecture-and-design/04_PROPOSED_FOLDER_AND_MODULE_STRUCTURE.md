# D. Proposed Folder and Module Structure

## 1. Backend Directory Layout (`app/`)

```text
app/
├── main.py                         # Thin composition root (~100 LOC): lifespan, middleware, include_router
├── container.py                    # AppContainer wiring Settings, DB pools, RateLimiter, Outbox, Adapters
├── worker_main.py                  # Standalone & embedded WorkerRuntime entry (depends on container only)
│
├── platform/                       # Shared kernel (zero domain business rules)
│   ├── config.py                   # Settings & mode invariants
│   ├── money.py                    # Money(int RWF), LimitPrice(1..99), PAYOUT=100
│   ├── clock.py                    # Clock Protocol + SystemClock / FrozenClock
│   ├── http_errors.py              # DomainError -> JSON status mapping
│   ├── rate_limit.py               # RateLimiter Protocol (InMemory / Redis)
│   ├── security/                   # Password hash, TOTP, Fernet crypto, SSRF validator, HMAC
│   ├── db/
│   │   ├── sqlite.py               # WAL setup, BEGIN IMMEDIATE tx, retry helper
│   │   ├── postgres.py             # psycopg_pool, FOR UPDATE locking helpers
│   │   ├── uow.py                  # UnitOfWork Protocol + dialect implementations
│   │   └── migrations/             # Single Alembic migration history (SQLite + PostgreSQL)
│   └── outbox/
│       ├── models.py               # DomainEvent + OutboxRecord
│       ├── store.py                # Enqueue inside UoW + batch claim/ack
│       └── relay.py                # Worker event dispatcher
│
├── modules/                        # 8 Bounded Contexts
│   ├── identity/                   # domain/, ports/, application/, infrastructure/, api/
│   ├── markets/                    # domain/, ports/, application/, infrastructure/, api/
│   ├── trading/                    # domain/, ports/, application/, infrastructure/, api/
│   ├── clearing/                   # domain/, ports/, application/, infrastructure/ (ledger + payment_rails/), api/
│   ├── discovery/                  # domain/, ports/, application/, infrastructure/ (llm/ BaseChatAdapter), api/
│   ├── ingestion/                  # domain/, ports/, application/, infrastructure/ (connectors/ + evidence), api/
│   ├── social/                     # domain/, ports/, application/, infrastructure/ (social + alerts + webpush), api/
│   └── control/                    # application/, infrastructure/ (read models/audit), api/ (RBAC-gated BFF)
│
└── tests/
    ├── unit/                       # Pure domain math & entities (zero DB)
    ├── application/                # Use cases with InMemoryUnitOfWork & fake ports
    ├── integration/                # Dual-dialect SQLite + PostgreSQL repo, lock, & trigger tests
    ├── contract/                   # OpenAPI / TS contract parity & HTTP MockTransport adapter tests
    └── e2e/                        # Playwright browser suites
```

---

## 2. Frontend Directory Layout (`frontend/src/`)

```text
frontend/src/
├── shared/                         # Design tokens, i18n, formatting, feedback/, ui/, useAbortableQuery
├── api/                            # Single unified API & Realtime layer
│   ├── client/httpClient.ts        # Retries, CSRF, AbortSignal, ApiError
│   ├── realtime/realtimeClient.ts  # Auth-aware SSE + fallback polling
│   ├── contracts/                  # Shared DTOs aligned with FastAPI Pydantic schemas
│   ├── domains/                    # exchange.ts, portfolio.ts, wallet.ts, discovery.ts, social.ts, control.ts
│   └── adapters/                   # backendAdapter.ts (prod), mock/ (dev-only, excluded from release build)
├── features/                       # Cohesive UI + feature state hooks
│   ├── auth/                       # AuthView, AuthModal, useAuthSession
│   ├── markets/                    # HomeFeed, FeaturedCarousel, MarketDetail, SportsHub, MarketCard
│   ├── trading/                    # BetTicket, ComboBuilder, OrderConfirmation, useOrderQuote
│   ├── portfolio/                  # Existing modular model: PortfolioView, PositionDetail, CashBreakdown, SellSheet, Activity
│   ├── wallet/                     # WalletView, DepositModal, WithdrawModal
│   ├── discovery/                  # TodayView, WatchView, StoryDetail, FollowingView, CommentsSheet
│   ├── social/                     # SocialHub, RequestMarketModal, PriceAlerts
│   └── account/                    # AccountView, AccountDrawer, HelpView, LegalView
├── apps/
│   ├── consumer/                   # Thin ConsumerApp.tsx (~250 LOC), routes.ts, DesktopShell, MobileShell
│   └── control/                    # ControlApp.tsx, roles.ts, routes.ts, workspaces/*
└── __tests__/                      # Unit, feature-hook, and API contract tests
```

---

## 3. Naming & Placement Guide

- **Python Module Naming:** Use descriptive domain/role names (`matcher.py`, `lifecycle.py`, `commands.py`, `queries.py`, `ports.py`, `sql_repo.py`, `router.py`, `schemas.py`). Avoid catch-all names (`utils.py`, `helpers.py`, `ops.py`).
- **Placement Rules for New Changes:**
  1. New matching, pricing, fee, settlement, or state-transition rules -> `modules/<context>/domain/`.
  2. New multi-step transactional workflow -> `modules/<context>/application/` (injected with `UnitOfWork` + `ports`).
  3. New SQL table/query or third-party HTTP integration -> `modules/<context>/infrastructure/` + `platform/db/migrations/`.
  4. New HTTP endpoint -> `modules/<context>/api/` using `APIRouter` and `Depends()`, never nested inside `create_app()`.
  5. New UI workflow -> `frontend/src/features/<feature>/` + typed methods in `frontend/src/api/domains/<domain>.ts`.

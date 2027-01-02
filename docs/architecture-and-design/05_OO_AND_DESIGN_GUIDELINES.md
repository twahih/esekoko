# E. Object-Oriented and Design Guidelines

## 1. Choosing the Right Paradigm per Layer

1. **Functional Core for Pure Calculations:**  
   Order-book price-time matching, YES/NO netting (`PAYOUT = 100`), cashout quoting, fee computation, and portfolio P/L math (`app/engine.py`) should remain **pure, deterministic functions** operating on immutable `@dataclass(frozen=True)` Value Objects (`Money`, `LimitPrice`, `OrderQuote`, `FillAllocation`). Avoid artificial class hierarchies around stateless math.
2. **Rich Domain Entities for Stateful Invariants:**  
   Use mutable `@dataclass` Entities where lifecycle invariants matter (`Market.open()`, `Market.close()`, `Market.settle()`, `Determination.approve(checker_id)`, `Position.apply_fill()`). Invalid transitions must raise typed `DomainError` subclasses inside entity methods rather than relying on scattered SQL `WHERE status=...` checks.
3. **Polymorphism (`Protocol` / `ABC`) + Strategy/Adapter Only at Real Extension Seams:**  
   - **`PaymentRailPort`** (`MoMo`, `AirtelMoney`, `BankTransfer`, `CardPayment`, `Fake`): Formalize `app/payments.py` behind a strict interface with shared `httpx.Client` pooling and token caching.
   - **`ChatProviderPort`** (`OpenAICompatibleAdapter`, `AnthropicAdapter`, `GeminiAdapter`): Preserve `app/ai_pipeline.py`’s clean adapter hierarchy.
   - **`SourceConnectorPort`** (`SportScore`, `Rpl`, `NisrCpi`, `BnrFx`, `OpenMeteo`, `Rse`, `RssAtom`, `YouTube`, `X`, `GenericHttp`): Enforce separate `fetch()` (network I/O) and `persist()` (short DB tx) phases across every data source.

---

## 2. Practical SOLID & Dependency Rules

- **Single Responsibility:** Keep modules focused (~250–400 LOC max). Route functions should be <30 lines: parse DTO, enforce auth/RBAC dependency, invoke one application handler, return response DTO.
- **Dependency Inversion:** Application services depend only on `ports/` (`Protocol`s), never directly on `sqlite3`, `psycopg`, `httpx`, or FastAPI `Request`.
- **Composition Over Inheritance:** Assemble use cases (`PlaceOrderCommand(uow, clearing_port, clock, risk_policy)`) and React UIs (`PortfolioView` composing `PortfolioValueChart`, `CashBreakdownSheet`, etc.) explicitly rather than through deep base-class inheritance.
- **Lean Dependency Injection:** Use FastAPI `Depends()` wired to `app.state.container` for HTTP handlers and constructor injection for `WorkerRuntime` and unit tests—avoid heavy external IoC frameworks.

---

## 3. Structural & Concurrency Guardrails

- **No External I/O Inside DB Transactions:** Keep `assert_not_in_transaction()` enforced at all HTTP and filesystem boundaries. Every external call (LLM, SportScore, X, YouTube, MoMo/Airtel, webhooks, WebPush) executes strictly between short `UnitOfWork` transactions (`claim -> release -> I/O -> commit`).
- **Automated Architecture Linting in CI:**
  - **Python (`import-linter`):**
    1. Zero circular imports across `app/modules/*` and `app/platform/*`.
    2. `modules/*/domain/` cannot import `infrastructure/`, `fastapi`, `sqlite3`, or `psycopg`.
    3. Cross-context imports allowed only via declared `ports/` or `platform/outbox/`.
  - **TypeScript (`eslint-plugin-boundaries`):**
    1. `features/*` cannot import internals of another feature slice.
    2. Production consumer UI cannot import raw `engine.ts` matching rules (`mock/` adapter stays isolated behind `api/`).
- **File-Size Budgets:** Flag `.py`/`.tsx` files exceeding 400 LOC in code review and prohibit >600 LOC monoliths without an explicit split plan.

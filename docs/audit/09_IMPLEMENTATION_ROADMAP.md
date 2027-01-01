# 09 — Phased Implementation Roadmap (Prioritized & Dependency-Driven)

> **Scope & Constraints:** No invented budgets, monetary estimates, or arbitrary calendar deadlines. Priorities (`P0`–`P3`), relative engineering complexity (`S`, `M`, `L`, `XL`), dependencies, exact affected files, build type (**Fix / Improvement** vs **New**), and verifiable acceptance criteria are specified for each work item.

---

## Phase 1 — Core Exchange Hardening & Trust Baseline
*Goal: Eliminate silent accounting bugs, lock contention, security gaps, broken webhooks, and fake trading flows; establish verified CI across backend and frontend.*

| ID | Work Item | Prio | Size | Type | Dependencies | Target Files / Modules | Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| **P1-01** | **Verify & Green Backend CI (`pytest`)** | P0 | S | Fix | None | `requirements.txt`, `tests/test_*.py`, CI workflow (New) | Install `requirements.txt` in clean Python 3.11+ venv; all 10 Python test files (`tests/test_*.py`) pass with 0 failures alongside `bun test` and `npm run lint`. |
| **P1-02** | **Fix Outbound Webhook `POST` + Payload** | P0 | S | Fix | P1-01 | `app/connectors.py` (`fetch_safe`, `process_webhook_deliveries`), `tests/test_integrations.py` | `fetch_safe` supports `method="POST"` and `content=payload`; test asserts HTTP `POST`, JSON body, and valid `X-Esekoko-Signature` HMAC-SHA256. |
| **P1-03** | **Decouple Network I/O from SQLite `db.tx`** | P0 | M | Improvement | P1-01 | `app/main.py` (`lifecycle_worker`), `app/connectors.py`, `app/payments.py` | `lifecycle_worker` never holds `BEGIN IMMEDIATE` across `httpx` requests; simulated 8s SportScore/MoMo timeout keeps `POST /api/orders` P99 `< 100ms` (`FIN-12`). |
| **P1-04** | **Include Liquidity Bot in `db.health()` + Immutable `ledger` Triggers** | P0 | S | Fix | P1-01 | `app/db.py` (`health()`, DDL migration `9`) | Remove `WHERE is_bot=0` filter in `db.health()`; add `BEFORE UPDATE`/`DELETE` SQLite triggers on `ledger`; add tests `FIN-08` & `FIN-09`. |
| **P1-05** | **Store Position Cost Basis & Fix Portfolio P&L + Trade Tape** | P0 | M | Improvement | P1-01 | `app/db.py`/`migrations.py`, `app/engine.py`, `app/main.py` (`/api/me`, `/api/portfolio`, `/api/markets/{id}`), `frontend/src/api/syncBackendState.ts`, `MarketDetailView.tsx` | Add `yes_cost_total`/`no_cost_total` to `positions`; unrealized P&L persists accurately across browser reloads; `/api/portfolio` includes settled & `settlement-adjustment` P&L; `/api/markets/{id}` returns `recent_trades`. |
| **P1-06** | **Unblock Risk-Reducing Cashouts & Fix Pause Order Wipe** | P0 | S | Fix | P1-01 | `app/main.py` (`enforce_position_limit`, `close_or_pause_game_market`) | Exempt opposite-side `rebalance`-netting orders/cashouts from `enforce_position_limit` (`FIN-07`); game live pauses stop matching (`status='paused'`) without cancelling resting limit orders. |
| **P1-07** | **Revoke Sessions on Password Reset & Admin Suspension** | P0 | S | Fix | P1-01 | `app/main.py` (`/api/password-reset/confirm`, `/api/admin/users/{id}/suspend`) | Both routes delete all `sessions` rows for `user_id`; `/suspend` cancels all open orders via `engine.cancel()`. Regression test added to `test_phase6.py` & `test_admin_portal.py`. |
| **P1-08** | **Eliminate Silent Mock Trading in Backend Mode (`NbaGameDetailView`, `NbaTradeTicket`, Hubs)** | P0 | M | Improvement | None | `NbaGameDetailView.tsx`, `NbaTradeTicket.tsx`, `WeatherHubView.tsx`, `FinanceHubView.tsx`, `CompaniesHubView.tsx`, `LeagueHubView.tsx` | Map NBA Away win to `side: 'no'` on `game.backendMarketId`; block or explicitly mark non-backed props, combos, and static hub cards as `"Preview (Not Live)"` when `backendMarketId` is missing—zero fake `"Order submitted"` toasts; remove unsupported FOK/Post-Only toggles or implement them in Phase 2; fix hardcoded `"Dec 30, 2026"` dates. |
| **P1-09** | **Concurrency & Double-Spend Test Matrix** | P1 | M | New | P1-03 | `tests/test_concurrency.py` (New) | Automated multi-threaded tests covering `FIN-05` (20 concurrent orders on shared balance), `FIN-06` (cashout vs settlement race), and `FIN-12` (slow HTTP vs orders). |

---

## Phase 2 — Real Product Completeness & Operational Readiness
*Goal: Deliver complete, honest, multi-device trader & operator workflows ready for controlled live beta (plus parallel regulatory licensing workstream).*

| ID | Work Item | Prio | Size | Type | Dependencies | Target Files / Modules | Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| **P2-01** | **Resting GTC Sell-to-Close + `FOK` & `post_only` Matching** | P1 | M | Improvement | P1-05, P1-06 | `app/engine.py`, `app/main.py`, `BetTicket.tsx`, `NbaTradeTicket.tsx` | Users holding `YES` can place a resting GTC sell limit (converted internally to reduce-only contra order requiring zero extra cash collateral); `fok` cancels whole order if full qty unfillable; `post_only` rejects if order would cross spread. |
| **P2-02** | **Gate Play-Demo Artifacts & Show Real Sessions** | P1 | S | Improvement | P1-07 | `AuthView.tsx`, `AccountView.tsx`, `app/main.py` (`GET/DELETE /api/sessions`) | Hide demo account switcher & `"Reset demo data"` when `mode === 'backend'`; add active session list & `"Log out all devices"` in `AccountView`. |
| **P2-03** | **Backend Persistence for Suggestions, Watchlist & Price Alerts** | P1 | M | New | P1-01 | `app/db.py`/`migrations.py`, `app/main.py` (`/api/suggestions*`, `/api/alerts*`, `/api/watchlist`), `BackendAdapter.ts`, `SuggestionsView.tsx`, `AdminSuggestionsView.tsx`, `NotificationsDrawer.tsx` | Suggestions, interest votes, watchlist, and price alerts persist in SQLite and trigger real server notifications when market prices cross alert thresholds (`liveSuggestions: true`). |
| **P2-04** | **Server-Side Market Search, Filtering & Pagination** | P1 | M | Improvement | P1-01 | `app/main.py` (`GET /api/markets`), `BackendAdapter.ts`, `HomeView.tsx` | `/api/markets` supports `q`, `category`, `status`, `sort`, `limit`, `offset`, plus 24h volume/price deltas for real `"Trending"`. |
| **P2-05** | **Real Rwanda SMS OTP Provider (`Africa's Talking` / `Pindo`)** | P1 | M | New | P1-01 | `app/sms.py`, `app/config.py`, `tests/test_integrations.py` | Implement verified SMS adapter sending 6-digit OTPs & password reset codes to `+250` numbers with retry/rate-limit protection and delivery logs. |
| **P2-06** | **Asynchronous MTN MoMo Callbacks & Sandbox End-to-End** | P1 | L | New/Fix | P1-03, P2-05 | `app/payments.py`, `app/main.py` (`/api/webhooks/momo/collection`, `/disbursement`), `DepositModal.tsx`, `WalletView.tsx` | Inbound signed webhook callbacks update `payments` idempotently; worker polling reconciles missed one-shot MTN callbacks; hide unbuilt Airtel/Bank/Card tabs in `backend` mode until integrated. |
| **P2-07** | **Proxy-Aware Rate Limiting, Automated Backups & Non-Root Docker** | P1 | M | Improvement | P1-03 | `app/main.py`, `app/backups.py`, `Dockerfile`, `Caddyfile` | Parse trusted proxy `X-Forwarded-For` from Caddy; schedule periodic SQLite online `backup()` + retention pruning; run Docker container as non-root `USER`; expose `/metrics`. |
| **P2-08** | **Fix SportScore NBA Date Filter & League Configurability** | P2 | S | Fix | P1-03 | `app/main.py` (`/api/nba/games`, SportScore cron), `app/sources/sportscore.py` | Normalize `games.start_time` cleanly to UTC ISO/epoch for accurate `?date=` queries; allow multiple `competition_slug` entries per data-source instance. |
| **P2-BIZ** | **Regulatory & Real-Money Compliance Track *(External Business Workstream)*** | P0 (Real Money) | XL | External | Legal counsel | Out of codebase scope (CMA Rwanda / BNR / MINICT / RDB) | Obtain formal legal opinion & required licenses/approvals before enabling `ISOKO_MODE=real`. |

---

## Phase 3 — Rwanda-Aware Markets & Automated Data Infrastructure
*Goal: Turn the mocked Weather, Finance, Companies, and Regional Sports hubs into live, auto-fed, auditable Rwanda & EAC prediction markets.*

| ID | Work Item | Prio | Size | Type | Dependencies | Target Files / Modules | Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| **P3-01** | **Immutable Evidence Snapshot Vault (`SHA-256` Archival)** | P1 | M | New | P1-03 | `app/connectors.py`, `app/evidence.py` (New), `MarketDetailView.tsx`, `AdminOpsView.tsx` | Every connector/source run archives raw JSON/PDF/HTML bytes with `SHA-256`, UTC timestamp, and URL; admins & disputing users can inspect archived snapshot hash in UI. |
| **P3-02** | **BNR Macro & FX Ingestion Connector (FX, CBR, T-Bills)** | P1 | L | New | P3-01 | `app/sources/bnr.py` (New), `app/sources/registry.py`, `FinanceHubView.tsx`, `/api/markets` | Scheduled collector parses daily BNR FX mid-rates (`USD/RWF`, `EUR/RWF`, `KES/RWF`), MPC CBR, and Thursday 364d T-bill yields -> stores evidence -> opens Finance Hub real DB markets (`#02, #03, #05, #06, #30`). |
| **P3-03** | **NISR CPI & RSE Market Feeds (Semi-Automated)** | P2 | L | New | P3-01 | `app/sources/nisr.py`, `app/sources/rse.py` (New), `FinanceHubView.tsx`, `CompaniesHubView.tsx` | Monthly NISR CPI bulletin fetcher + RSE market summary parser feed draft resolution proposals for two-admin sign-off; `FinanceHubView` & `CompaniesHubView` trade real DB markets. |
| **P3-04** | **Rwanda Weather Connector (Open-Meteo Commercial + Meteo Rwanda)** | P2 | M | New | P3-01 | `app/sources/weather.py` (New), `WeatherHubView.tsx` | Automated daily Kigali/Musanze/Rubavu/Huye temperature & rain feeds power real Weather Hub markets with clear source attribution (`Open-Meteo` vs `Meteo Rwanda`). |
| **P3-05** | **Regional Sports & NBA Props Feeds (`API-Sports` + `Balldontlie`)** | P2 | L | New | P3-01, P2-08 | `app/sources/apisports.py`, `app/sources/balldontlie.py` (New), `LeagueHubView.tsx`, `NbaGameDetailView.tsx` | Add Rwanda Premier League / BAL / EPL / NBA Spreads, Totals & Player Props backed by real `markets` + `market_links` rows; cross-check SportScore against API-Sports. |
| **P3-06** | **Automated Market Maker Quoting Policies for Local Markets** | P2 | M | Improvement | P1-04, P3-02 | `app/engine.py` (`bot_tick`), `AdminOpsView.tsx` | Dynamic inventory-skewed quoting with configurable spread/fair-price updates from macro/weather/odds feeds and strict per-market `max_loss` circuit breakers. |

---

## Phase 4 — Scale, Real-Time Latency & Regional Expansion
*Goal: Remove single-node SQLite scaling limits, achieve sub-second orderbook updates, and expand across EAC markets.*

| ID | Work Item | Prio | Size | Type | Dependencies | Target Files / Modules | Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| **P4-01** | **PostgreSQL Migration & Separate Worker Deployment** | P2 | XL | Improvement | P1-03, P1-05 | `app/db.py`, `migrations/`, `docker-compose.yml` | Replace SQLite driver with async/pooled PostgreSQL (`SELECT ... FOR UPDATE` per market); run stateless multi-worker FastAPI + dedicated worker processes; load test `>= 200` orders/sec without lock stalls. |
| **P4-02** | **Redis Pub/Sub & True WebSocket Orderbook Deltas (`/ws/exchange`)** | P2 | L | New | P4-01 | `app/main.py` (`/ws/exchange`), `frontend/src/api/realtime/realtimeClient.ts` | Push granular L2 orderbook deltas, user fill events, and live sports ticks over WebSockets with sequence IDs & snapshot resync. |
| **P4-03** | **EAC Regional Data & Multi-Rail Payments (Kenya, Uganda, Tanzania)** | P3 | XL | New | P2-06, P3-02 | `app/sources/eac.py`, `app/payments.py` (Airtel Money / M-Pesa / Card), `frontend` | Ingest CBK, BoU, KNBS, UBOS series for EAC regional markets (#28–#31); activate Airtel Money & Card rails post-licensing. |
| **P4-04** | **Email Notifications, Multi-Leg Combo Engine & Analytics** | P3 | L | New | P2-03, P4-01 | `app/email.py`, `app/engine.py`, `NbaTradeTicket.tsx` | Transactional email alerts/statements, true multi-leg correlated RFQ/parlay pricing, and full trader P&L leaderboard analytics. |

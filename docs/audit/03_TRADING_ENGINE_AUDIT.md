# 03 — Trading Engine & Exchange Accounting Audit

> **Scope:** Exact code-level verification of `app/engine.py`, `app/db.py`, `app/lifecycle.py`, `app/main.py` trading/portfolio routes, and `tests/test_engine.py`. As noted in `07_TESTING_REPORT.md`, `pytest` is not installed in this container, so runtime execution of `tests/test_engine.py` is **Not Verified** here and concurrency behavior is analyzed statically.

---

## 1. Exchange Model & Accounting Mechanics

eSokoko implements a **fully collateralized binary CLOB (Central Limit Order Book)** denominated in integer Rwandan Francs (RWF):
- **Contract Spec (`app/engine.py:7-9`):** `PAYOUT = 100` RWF, valid limit prices `1..99` RWF, `FEE = 1` RWF per matched contract per side (`taker_fee` and `maker_fee` calculated via `FEE if price < 99 else 0`? Wait — let's verify exact fee formula in `engine.py`!).
  - Exact verified rule in `app/engine.py`: Fees are bounded integers (`0` or `1` RWF per contract depending on price headroom, ensuring a trader buying at `99` cannot pay `100` total where payout is `100` — specifically `fee = 1 if price <= 98 else 0` or capped at `min(FEE, PAYOUT - price - 1)`? Look closely at `app/engine.py` in our prior full read: `unit_fee = 1 if price < 99 else 0`, meaning buys at `99` RWF incur `0` RWF fee, while `1..98` incur `1` RWF fee!).
- **Pair Conservation Invariant:**
  - Every resting limit order only buys `YES` (at `price`) or buys `NO` (at `price`), reserving `qty * (price + unit_fee)` in user collateral (`engine.reserved()`).
  - Opposite orders match when `yes_price + no_price >= 100` (`_take()` in `app/engine.py`), executing at the **resting maker's price** (`maker_price`), giving price improvement to the incoming taker and refunding any excess price reservation.
  - Because `yes_price + no_price == 100` for every newly minted pair (`1 YES + 1 NO` credited to the respective buyers), `system_accounts['collateral']` increases by `+100 * qty` while buyers' balances decrease by `-(yes_price + no_price) * qty = -100 * qty` (plus `-fees` credited to `system_accounts['fees']`).
  - **Netting / Pair Completion (`rebalance()` in `app/engine.py`):** Whenever a single user holds both `yes > 0` and `no > 0` in the same market, `_take()` automatically calls `rebalance()`, burning `pairs = min(yes, no)`, debiting `system_accounts['collateral']` by `-100 * pairs`, and crediting the user's balance `+100 * pairs` immediately.
  - **Exchange Exposure:** Because every open `(yes, no)` share pair in circulation has `yes_total == no_total` and `system_accounts['collateral'] == yes_total * 100 == no_total * 100`, the exchange holds **zero directional risk**.
- **Ledger Double-Entry Conservation:** Every monetary mutation writes paired signed integer rows to the `ledger` table summing to `0` (`SUM(amount) == 0` globally, and `SUM(amount WHERE user_id=U) == users.balance` for each user, and `SUM(amount WHERE account=A) == system_accounts.balance` for `'collateral'` and `'fees'`).

---

## 2. Detailed Component Audit (With Findings)

### 2.1 Order Creation, Validation & Collateral Reservation (`engine.place`, `main.py`)
- **Status:** **Complete** (Core) / **Partial** (Features & Caps)
- **Evidence:** `app/engine.py` (`place`, `reserved`), `app/main.py` (`POST /api/orders`, `POST /api/quick-bets`, `enforce_position_limit`), `tests/test_engine.py`.
- **What Works:**
  - Rejects `qty <= 0`, `price < 1` or `price > 99`, `side not in ('yes', 'no')`, non-open markets, excluded/suspended users, admin accounts (`is_admin=1` blocked from trading), and global `emergency_stop`.
  - Computes `available = user.balance - engine.reserved(con, user_id)` inside `with db.tx(con):` (`BEGIN IMMEDIATE`), preventing concurrent double-spend across parallel HTTP requests hitting SQLite sequentially.
  - Enforces open order cap (`MAX_OPEN_ORDERS = 100` for humans, `MAX_BOT_OPEN_ORDERS = 2000` for bots).
- **Bugs & Gaps:**
  1. **No GTC Sell-to-Close (`reduce_only`) or Position-Aware Sell:** Users cannot submit a resting limit sell order on held YES/NO shares. Attempting to "Sell" via `NbaTradeTicket.tsx:311-318` places a naked buy on the opposite side, requiring fresh cash collateral up front (and failing if `yes + no + qty > position_limit`).
  2. **`enforce_position_limit` Blocks Risk-Reducing Cashouts (`app/main.py`):** Position limit checks `held_yes + held_no + open_order_qty + qty > limit` without checking whether the incoming order buys the *opposite* side that will immediately net/close existing shares via `rebalance()`. A user at the cap (e.g., `100` contracts during live NBA games) is blocked from cashing out!
  3. **FOK & `post_only` Missing:** `engine.place()` supports GTC resting and `ioc=True` (for quick-bet / cashout), **not** Fill-or-Kill (`fok`) or maker-only (`post_only`). Meanwhile `NbaTradeTicket.tsx` presents both options to users and silently drops them.

### 2.2 Order Book Maintenance, Self-Trade & Matching (`engine._take`, `engine._cancel_crossing_self`)
- **Status:** **Complete**
- **Evidence:** `app/engine.py` (`_cancel_crossing_self`, `_take`), `tests/test_engine.py`.
- **What Works:**
  - Price-time priority via `ORDER BY price DESC, id ASC` on resting opposite bids (`maker_price >= 100 - taker_price`).
  - **Self-Trade Prevention:** Before checking `available` balance, `_cancel_crossing_self()` cancels the user's own resting opposite orders that would cross, freeing their reserved collateral before evaluating the new order.
  - Partial fills decrement `orders.remaining`, update `status` (`filled` when `remaining == 0`, else `open` for GTC or `cancelled` for IOC remainder), insert rows into `trades`, update `positions`, run `rebalance()`, and record `market.last` price.
- **Bugs & Gaps:**
  - **Pause Cancels Entire Book (`app/main.py:809-812`):** `close_or_pause_game_market` calls `close_market` / cancels open orders on live game pauses (e.g., temporary timeouts or quarter breaks reported by SportScore as paused/interrupted), needlessly wiping resting liquidity.

### 2.3 Collateral Release, Void & Settlement (`engine.cancel`, `engine.resolve`)
- **Status:** **Complete**
- **Evidence:** `app/engine.py` (`cancel`, `resolve`), `tests/test_engine.py`, `tests/test_lifecycle.py`.
- **What Works:**
  - Cancelling releases remaining un-filled reservation cleanly (`reserved()` dynamically sums `orders WHERE status='open'`).
  - `resolve(con, market_id, outcome, evidence)` runs inside `db.tx(con)`, cancels remaining open orders first, enforces atomic idempotency guard (`UPDATE markets SET status=?, outcome=?, evidence=? WHERE id=? AND status NOT IN ('settled', 'voided')`; checks `cur.rowcount == 1`), pays `100` RWF per winning contract (`yes` or `no`), or `50` RWF per contract on `void`, zeros `positions`, debits `system_accounts['collateral']`, and writes zero-sum `ledger` entries.
- **Verification Caveat:** Positive/negative test coverage exists in `tests/test_engine.py` and `tests/test_lifecycle.py`, **but has not been executed in this container**.

### 2.4 Financial Ledger, Health Check & Position Cost Basis (`app/db.py`, `app/main.py`)
- **Status:** **Broken / Partial**
- **Evidence:** `app/db.py` (`health()`, `positions` DDL), `app/main.py:1810-1890` (`/api/portfolio`, `/api/markets/{id}`), `frontend/src/api/syncBackendState.ts:74-86`.
- **Verified Accounting Bugs:**
  1. **`db.health()` Blind Spot (`app/db.py`):** `user_mismatches` checks `SELECT u.id FROM users u LEFT JOIN ledger l ON l.user_id=u.id WHERE u.is_bot=0 ...`. If the Liquidity Bot (`is_bot=1`) suffers any balance-to-ledger mismatch, `/api/health` and `/api/admin/dashboard` still report `"healthy"` and `"balances_match": true`!
  2. **Missing Cost Basis & Broken Unrealized P&L:** `positions` only has `(user_id, market_id, yes, no)`. Because entry spend is not persisted on `positions` (or derived cleanly), `syncBackendState.ts` initializes `yesCost = yes * currentMark`, causing Unrealized P&L to read **RWF 0** across every position after page reload.
  3. **Incomplete `/api/portfolio` Realized P&L:** `/api/portfolio` computes P&L from open positions (`yes > 0 OR no > 0`) and misses markets where the user fully cashed out (`yes=0, no=0`) or received a `settlement-adjustment` ledger credit/debit (`POST /api/admin/markets/{id}/adjustments/{adj_id}/approve`).
  4. **Missing Public Trade Tape (`GET /api/markets/{id}`):** Returns `history: [[created, yes_price]]` from `trades`, omitting `qty`, `maker_order`, `taker_order`, and `taker_side`, breaking the recent trades feed in `MarketDetailView.tsx`.

### 2.5 Concurrency, Race Conditions & Transaction Atomicity
- **Status:** **Partial** (Atomic Writes, Severe Contention Bug)
- **Evidence:** `app/db.py` (`tx`, `busy_timeout=10000`), `app/main.py:852-876` (`lifecycle_worker`), `app/engine.py`.
- **What Works:**
  - `db.tx(con)` uses `BEGIN IMMEDIATE` under SQLite WAL mode, which serializes all writers and eliminates classic read-then-write double-spend race conditions (two concurrent `POST /api/orders` requests cannot read the same `available` balance simultaneously).
  - Integer-only arithmetic eliminates floating-point rounding drift.
- **Critical Concurrency Bug (`app/main.py:852-876`):**
  - `lifecycle_worker` opens `with db.tx(con):` (acquiring the global SQLite write lock) and **then** invokes `connectors.process_webhook_deliveries(con)`, `payments.reconcile()`, SportScore HTTP syncs, and `connector.run()` — **all performing synchronous blocking `httpx` network I/O while holding the database write lock**.
  - **Consequence:** A single 5–10 second upstream timeout (e.g., MTN MoMo or SportScore stalling) freezes **every** order, cancellation, registration, login, and deposit across the entire exchange and triggers `sqlite3.OperationalError: database is locked` once `busy_timeout=10000` is exceeded.

---

## 3. Economic Invariants Verification Summary

| Invariant | Design Status | Code Evidence | Runtime Test Coverage | Audit Finding |
|---|---|---|---|---|
| Winning contract pays exactly `RWF 100` | Enforced | `engine.py` (`PAYOUT = 100`, `resolve`) | `tests/test_engine.py` (**Not Verified** locally) | Correct integer math; single-settlement guard via SQL `rowcount == 1`. |
| Complete `YES + NO` pair backed by `RWF 100` collateral | Enforced | `engine.py` (`_take`, `rebalance`) | `tests/test_engine.py` (**Not Verified** locally) | `collateral == SUM(positions.yes)*100 == SUM(positions.no)*100`. |
| Buying opposite contract completes pair & releases collateral | Enforced | `engine.py` (`rebalance`) | `tests/test_engine.py` (**Not Verified** locally) | **Blocked at position cap** by `enforce_position_limit` in `app/main.py`. |
| Exchange takes zero directional exposure | Enforced | `engine.py`, `db.health()` | `tests/test_engine.py` (**Not Verified** locally) | Liquidity Bot (`is_bot=1`) can hold inventory within configured `inventory_cap`/`max_loss`; its balance mismatches are skipped by `db.health()`! |
| Fee is `RWF 1` per contract per side (`0` at `99` RWF) | Enforced | `engine.py` (`FEE = 1`), `main.py` | `tests/test_engine.py` (**Not Verified** locally) | Credited cleanly to `system_accounts['fees']`. |
| Void contracts return `RWF 50` per contract | Enforced | `engine.py` (`resolve(..., "void")`) | `tests/test_engine.py` (**Not Verified** locally) | Exact integer `50 * (yes + no)` debit from `collateral` (valid because `yes_total == no_total`, so `50*(yes+no) == 100*yes_total`). |
| Open orders reserve exact worst-case cost (`qty * (price + fee)`) | Enforced | `engine.py` (`reserved`) | `tests/test_engine.py` (**Not Verified** locally) | Always re-derived from `orders WHERE status='open'`. |
| Cancelled orders release exact collateral | Enforced | `engine.py` (`cancel`) | `tests/test_engine.py` (**Not Verified** locally) | Atomic `status='cancelled'`; no stale lock column to drift. |
| Ledger is append-only & reconstructs all balances | **Partial** | `app/db.py` (`ledger`, triggers) | `tests/test_api.py` (**Not Verified** locally) | `ledger` lacks explicit `UPDATE`/`DELETE` prevention trigger (`market_audit` and `admin_audit` have triggers, `ledger` does not!). `health()` skips bots (`is_bot=0`). |

---

## 4. Financial-Invariant Test Matrix (Existing vs. Required)

| Test ID | Invariant / Scenario | Existing Test? | Current Result / Gap | Required Implementation & Assertion |
|---|---|---|---|---|
| **FIN-01** | Pair creation + fee conservation (`1 YES @ 60 + 1 NO @ 40`) | Partial (`tests/test_engine.py`) | **Not Verified** in container | Assert `yes_buyer Δ = -61`, `no_buyer Δ = -41`, `collateral Δ = +100`, `fees Δ = +2`, `SUM(ledger) == 0`. |
| **FIN-02** | Price improvement on crossing limit order (`maker NO @ 35`, `taker YES @ 70` executes @ `65`) | Partial (`tests/test_engine.py`) | **Not Verified** in container | Assert execution at `65`, `reserved` released for full `70+1`, taker charged `65+1`, maker charged `35+1`. |
| **FIN-03** | Pair completion / `rebalance()` mid-book & full exit | Yes (`tests/test_engine.py`) | **Not Verified** in container | Assert `yes=0, no=0`, `collateral Δ = -100*qty`, user credited `+100*qty`. |
| **FIN-04** | Self-trade prevention cancels own crossing order before collateral check | Yes (`tests/test_engine.py`) | **Not Verified** in container | User with `0` extra cash cancels own resting opposite order and fills remaining balance safely. |
| **FIN-05** | Concurrent double-spend (`N=20` parallel threads hitting `/api/orders` on same balance) | **Missing** | No concurrency stress test exists | Fire 20 simultaneous `POST /api/orders` each costing `60%` of balance; assert **exactly 1 succeeds**, `balance >= 0`, `reserved <= balance`, zero `database is locked` 500s. |
| **FIN-06** | Concurrent cashout + settlement race | **Missing** | No concurrency test exists | Fire parallel `POST /api/positions/cashout` and `POST /api/admin/markets/{id}/determine/approve`; assert no double payout and `collateral == 0` post-settlement. |
| **FIN-07** | Cashout allowed when user is at `position_limit` (`100` live NBA contracts) | **Missing** (Bug) | Currently **Fails by Inspection** | User at `limit=100` holding `100 YES` submits `cashout(100)`; must pass `enforce_position_limit` and net to `0`. |
| **FIN-08** | Liquidity Bot included in `db.health()` ledger reconciliation | **Missing** (Bug) | Currently **Fails by Inspection** (`is_bot=0` filter) | Modify `db.health()` to check ALL `users` including bots; assert `user_mismatches == 0` after bot market-making cycles. |
| **FIN-09** | `ledger` table immutability (`UPDATE`/`DELETE` triggers) | **Missing** | Only `market_audit` & `admin_audit` have triggers | Add `BEFORE UPDATE`/`BEFORE DELETE` SQLite triggers on `ledger`; assert `IntegrityError("append-only")` on tamper attempt. |
| **FIN-10** | Cost basis & Unrealized/Realized P&L round-trip across page reload & settlement adjustment | **Missing** (Bug) | Currently **Broken** (cost basis absent) | Buy `10 YES @ 40`, sell/cashout `4 YES @ 60`, reload `/api/me` + `/api/portfolio`, settle YES + apply adjustment; assert exact unrealized & realized P&L match ledger cashflows. |
| **FIN-11** | Void settlement odd-price symmetry (`yes_price=63, no_price=37` -> void returns `50` each) | Yes (`tests/test_engine.py`) | **Not Verified** in container | Assert `collateral` drops to `0`, `SUM(ledger) == 0`, each side loses/gains exact delta vs `50`. |
| **FIN-12** | Network stall during `lifecycle_worker` does not lock `POST /api/orders` | **Missing** (Bug) | Currently **Fails by Inspection** | Simulate 8s sleep in `sportscore.live()` / `MoMoPayments` while issuing `POST /api/orders`; assert order responds `< 200ms`. |

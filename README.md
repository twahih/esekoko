# Isoko / Esekoko — Full-Stack Prediction Market (Play Money)

This workspace bundles both the **FastAPI Python backend** (`app/`) and the **React + Vite frontend** (`frontend/`) so you can run the complete stack immediately after exporting the ZIP.

---

## Option 1: Single-Server Stack (FastAPI serves API + built UI on port 8000)

```bash
# 1. Install Python & Node dependencies
pip install -r requirements.txt
npm install

# 2. Optional: seed demo traders & sample play-money markets
python -m app.admin demo

# 3. Build the current UI wired for the live FastAPI API
npm run build:backend

# 4. Run the FastAPI server (serves API + built UI at http://localhost:8000)
uvicorn --factory app.main:create_app --port 8000
```

Open **http://localhost:8000** in your browser.

---

## Option 2: Two-Terminal Dev Mode (Hot Vite UI on `:3000` proxied to FastAPI `:8000`)

**Terminal 1 — FastAPI backend (`:8000`):**
```bash
uvicorn --factory app.main:create_app --reload --port 8000
```

**Terminal 2 — Frontend dev server (`:3000` with live `/api` proxy):**
```bash
npm run dev:fullstack
```

Open **http://localhost:3000** in your browser (all `/api/*`, SSE `/api/markets/stream`, and brand asset requests proxy seamlessly to `http://127.0.0.1:8000` with same-origin session cookies and CSRF protection).

---

## Option 3: Docker Compose

```bash
docker compose up --build
```

---

## Admin Setup & Two-Admin Settlement Demo

1. Register two admin user accounts in the UI, then promote each from the same SQLite database (`ISOKO_DB`, defaults to `isoko.db`):
   ```bash
   python -m app.admin make-admin 0781234567
   python -m app.admin make-admin 0787654321
   ```
2. Sign in via **Admin Ops**, enable 2FA TOTP, and manage markets, two-admin determinations, disputes, liquidity bots, NBA SportScore sync, connectors, webhooks, and API keys.

---

## Verification & Tests

- Frontend TypeScript check & build: `npm run lint && npm run build:backend`
- Frontend integration tests: `npm test` (requires Bun; use
  `npm exec --yes --package=bun@1.5.0 -- npm test` when Bun is not installed)
- Backend FastAPI tests: `python -m pytest`




# Isoko: a prediction market for Rwanda

Yes/No contracts that pay RWF 100 if correct. Traders trade with each other; the exchange takes
no side and charges RWF 1 per contract per side.

## Run it (play money)

    pip install -r requirements.txt
    python -m app.admin demo          # optional: sample traders, INVENTED prices
    uvicorn --factory app.main:create_app --port 8000

Open http://localhost:8000. To get two independent admin accounts, register each in
the app, then promote each from the same play database:

    python -m app.admin make-admin 0781234567
    python -m app.admin make-admin 0787654321

Keep both admin accounts separate from trading accounts. The first admin proposes a
result; the second approves it.
Tests: `python -m pytest`

### Generate a development TOTP code

For local development only, this command reads the existing TOTP secret for an admin
from the SQLite database and prints the current six-digit code. Replace the phone
number with the exact value stored for that admin:

```powershell
python -c "import sqlite3, os; from app.main import totp_code; p=os.getenv('ISOKO_DB','isoko.db'); c=sqlite3.connect(p); row=c.execute('SELECT totp_secret FROM users WHERE phone=?', ('250781234567',)).fetchone(); print(totp_code(row[0]) if row and row[0] else 'NO SECRET')"
```

If the running app uses a non-default database, set `ISOKO_DB` to that same path
before running the command, for example:

```powershell
$env:ISOKO_DB="C:\path\to\your.db"
```

The admin must already have a TOTP secret configured. Codes change every 30 seconds.
This is a development convenience; for normal use, use an authenticator app and
never expose the database secret or generated codes.

## How trading works
- Every order buys Yes or No. A Yes at 60 matches a No at 40 or more.
- The waiting order sets the price.
- To sell, buy the other side: a Yes plus a No is paid back as RWF 100 at once.
- Each pair of contracts is backed by RWF 100 held as collateral.
- `void` pays RWF 50 per contract.

## Events, quick bets, and liquidity
- Related outcomes can be grouped into an event. Only events explicitly marked
  mutually exclusive settle sibling markets No when one is settled Yes.
- Quick bets quote the visible book depth by amount, show estimated cost and payout,
  and execute as immediate-or-cancel at the submitted maximum price. The quote is
  indicative; the max price is enforced by the matcher.
- Cash-out buys the opposite contract against available bids and reports the net
  amount after the RWF 1 fee. Any unfilled quantity does not become an open order.
- An admin can configure and enable a play-money market maker in the account page.
  It uses the normal order book and a funded demo account. Its per-market risk cap
  uses worst-case net loss after returns and guaranteed position value; open-order
  risk is shown as remaining headroom. The global kill switch cancels its open
  orders. The bot cannot be enabled in real mode.

## NBA game markets
- SportScore sync creates one Yes/No winner market per eligible game. Future
  scheduled games auto-publish at a fair price of RWF 50; games first seen after
  tip-off are never auto-published.
- The play-money market maker provides quotes only while its global switch is on.
  Admins can update an open game's fair price from the NBA market list; updates are
  blocked when the live-data or game-clock trading gates are closed.
- The market's Yes outcome is the home team winning, including overtime. The API
  enforces the live-game trading limits regardless of the interface.

## Market lifecycle and settlement

- New admin markets start as drafts. Schedule them with an opening and closing time;
  the worker opens scheduled markets and closes trading at the closing time.
- Rules, exact Yes conditions, official sources, expected publication, latest
  determination date, and delay/revision/cancellation policies are shown with the
  market. Append clarifications rather than editing the original rules.
- A resolver closes the market, records Yes/No/Void, the observed value, a source
  URL, and a saved evidence copy. A different admin must approve. Both admins must
  be free of positions and trade history for the market (and the full event if
  mutually exclusive).
- Users who traded can dispute during the default 24-hour window. For a short demo,
  start with `DISPUTE_WINDOW_SECONDS=120`. Dismissal restarts the window; upheld
  disputes return the market to closed for a new proposal. Settlement runs
  automatically once the window expires and is idempotent.
- Correct Yes/No contracts pay RWF 100; a Void pays RWF 50 per contract on either
  side. Post-settlement ledger adjustments require a reason and a second admin.
- Every lifecycle action is recorded in an append-only audit history. Existing open
  markets remain open during schema migration; legacy resolved outcomes become
  settled (or voided for a prior Void), preserving evidence and ledger entries.

### Run a full two-admin play-money settlement demo

1. Start with a play database and a short dispute window (PowerShell):
   `$env:DISPUTE_WINDOW_SECONDS="120"; uvicorn --factory app.main:create_app --port 8000`.
   Set `ISOKO_DB` in that same shell too if you are using a non-default database; use
   the same database setting when running the admin promotion command.
2. Register one trader and two admin accounts. Promote both admins with
   `python -m app.admin make-admin <phone>`. Do not trade with either admin account.
3. Sign in as an admin, create an event and market, then open the draft and schedule
   it. Open it for trading; sign in as the trader and place a limit order or quick
   bet (configure the play liquidity bot if the book is empty).
4. Return to the market as an admin and close trading. Propose Yes, No, or Void with
   the observed value, official URL, and a saved evidence excerpt.
5. Sign in as the other admin to approve. A user who traded can file a dispute during
   the displayed countdown. An admin dismisses it to restart the window, or upholds
   it to return the market to closed for a revised proposal.
6. After the configured window expires, refresh the market. The background worker
   settles it once and records the payout and audit entry.

## Layout
    app/engine.py    matching, collateral, settlement
    app/main.py      API, accounts, ID checks, payments flow, admin
    app/payments.py  fake provider and MTN MoMo
    app/db.py        schema and money ledger
    app/seed.py      launch markets
    frontend/        React/TypeScript production client

## Frontend build and FastAPI serving

The active client is the static Vite build in `frontend/`; FastAPI serves
`frontend/dist` at `/`. It does not require a Node/Express production server.
Backend mode is the default and uses same-origin API requests, CSRF protection,
session cookies, and the market SSE stream. For local Vite development, the
`/api`, `/brand-logo`, and `/brand-assets` paths proxy to `http://127.0.0.1:8000`.

Copy `frontend/.env.example` to `frontend/.env.local` only when local overrides
are needed. Keep `VITE_API_MODE=backend` and `VITE_REALTIME_TRANSPORT=sse` for
FastAPI integration; `VITE_API_BASE_URL` may stay blank for same-origin requests.
Build and check the client from `frontend/` with `npm run lint` and `npm run build`.
`VITE_API_MODE=mock` is for an explicit local-only mock session; it never enables
real-money operations.

## MoMo sandbox
Set PAYMENT_PROVIDER=momo, and for each of COLLECTION and DISBURSEMENT set
MOMO_<PRODUCT>_SUBSCRIPTION_KEY, MOMO_<PRODUCT>_API_USER and MOMO_<PRODUCT>_API_KEY.
This adapter has NOT been run against MTN. Airtel Money is not included.

## Phase 6 operations

- `python -m app.demo seed --db <db>` creates a play-only demo.
- `python -m app.demo reset --db <db>` recreates a play-only demo database.
- `python -m app.backups backup --db <db> --dir <dir>` creates a SQLite backup.
- `python -m app.backups restore --backup <file> --db <db>` restores one.
- `GET /api/health` reports database and ledger invariant health.
- `docker compose up --build` starts the React app behind Caddy HTTPS.

See `docs/DEMO.md` and `docs/DEPLOYMENT.md`.

## Real money: do not switch on yet
`ISOKO_MODE=real` refuses to start without LICENCE_REFERENCE, a live MoMo environment,
MOMO_CURRENCY=RWF, COOKIE_SECURE=1 and a secret ID_PEPPER. Those checks cannot tell whether
a licence is genuine. Before real money:

1. **Licence.** Gaming is licensed by RDB under Law 58/2011. I found no rule saying whether an
   event-contract exchange counts as gaming or as a capital-markets product. Ask RDB, and ask
   the Capital Market Authority too.
2. **Tax.** Get advice. Industry sites report 40% tax on gross gaming revenue and 25%
   withholding on winnings (not verified). The app calculates neither.
3. **Identity.** ID checks only test format, birth year and age; a person approves them in real
   mode. Connect an official verification service.
4. **Phone ownership.** There is no SMS code at sign-up, and no password reset.
5. **Data protection.** Register and comply under Law 058/2021.
6. **Anti-money-laundering.** No transaction monitoring or reporting.
7. **Market integrity.** No insider rules or surveillance; players and officials could trade
   on matches they influence. Settlement is by one admin.
8. **Operations.** One SQLite server. Add backups, PostgreSQL if you grow, shared rate
   limiting, HTTPS, and scheduled payment reconciliation (today it is a button).
9. **Money safety.** Customer funds in a separate account, reconciled with the ledger, and an
   independent security review.

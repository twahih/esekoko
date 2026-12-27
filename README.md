# Isoko: a prediction market for Rwanda

Yes/No contracts that pay RWF 100 if correct. Traders trade with each other; the exchange takes
no side and charges RWF 1 per contract per side.

## Run it (play money)

    pip install -r requirements.txt
    python -m app.admin demo          # optional: sample traders, INVENTED prices
    uvicorn --factory app.main:create_app --port 8000

Open http://localhost:8000. To get an admin account, register in the app, then:

    python -m app.admin make-admin 0781234567

Use a separate admin account that never trades.
Tests: `python -m pytest`

## How trading works
- Every order buys Yes or No. A Yes at 60 matches a No at 40 or more.
- The waiting order sets the price.
- To sell, buy the other side: a Yes plus a No is paid back as RWF 100 at once.
- Each pair of contracts is backed by RWF 100 held as collateral.
- `void` pays RWF 50 per contract.

## Events, quick bets, and liquidity
- Related outcomes can be grouped into an event. When an event market is settled Yes,
  its open sibling markets settle No in the same transaction.
- Quick bets quote the visible book depth by amount, show estimated cost and payout,
  and execute as immediate-or-cancel at the submitted maximum price. The quote is
  indicative; the max price is enforced by the matcher.
- Cash-out buys the opposite contract against available bids and reports the net
  amount after the RWF 1 fee. Any unfilled quantity does not become an open order.
- An admin can configure and enable a play-money market maker in the account page.
  It uses the normal order book and a funded demo account. Its per-market risk cap
  conservatively counts cumulative contract spend plus fees; it is not a live P&L
  measure. The global kill switch cancels its open orders. The bot cannot be enabled
  in real mode.

## Layout
    app/engine.py    matching, collateral, settlement
    app/main.py      API, accounts, ID checks, payments flow, admin
    app/payments.py  fake provider and MTN MoMo
    app/db.py        schema and money ledger
    app/seed.py      launch markets
    static/          web app

## MoMo sandbox
Set PAYMENT_PROVIDER=momo, and for each of COLLECTION and DISBURSEMENT set
MOMO_<PRODUCT>_SUBSCRIPTION_KEY, MOMO_<PRODUCT>_API_USER and MOMO_<PRODUCT>_API_KEY.
This adapter has NOT been run against MTN. Airtel Money is not included.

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

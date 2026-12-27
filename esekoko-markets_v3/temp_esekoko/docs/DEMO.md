# Five-minute Esekoko demo

This walkthrough uses play money only. The demo source and evidence are synthetic
and clearly labelled.

## 1. Reset and start (30 seconds)

```powershell
$env:ISOKO_MODE="play"
$env:ISOKO_DB="$PWD\demo.db"
$env:DISPUTE_WINDOW_SECONDS="120"
$env:CONNECTOR_SECRET_KEY="demo-only-connector-secret-at-least-32"
.\\.venv\\Scripts\\python.exe -m app.demo reset --db $env:ISOKO_DB
.\\.venv\\Scripts\\python.exe -m uvicorn --factory app.main:create_app --host 127.0.0.1 --port 8000
```

The reset creates:

- Demo Admin One: `0781111001`, password `demo-password`
- Demo Admin Two: `0781111002`, password `demo-password`
- Demo Trader (simulated): `0781111003`, password `demo-password`

## 2. Place and cash out a quick bet (60 seconds)

1. Sign in as the demo trader.
2. Open a market and select Yes or No.
3. Enter RWF 500, review the average price, fee, payout and profit, then confirm.
4. Open Portfolio and use Cash out to receive the quoted amount.

The demo maker supplies both sides. Quick bets are immediate-or-cancel.

## 3. Place a limit order (30 seconds)

1. Open a market, select Advanced, enter a limit price and quantity.
2. Confirm the order.
3. Open Portfolio and cancel the order if it remains open.

## 4. Propose and approve (60 seconds)

1. Sign out and sign in as Demo Admin One.
2. Open `/admin/resolution`.
3. Select the `Demo: Will the simulated value exceed 21.5%?` market.
4. Review the synthetic evidence and propose Yes.
5. Sign out and sign in as Demo Admin Two.
6. Approve the proposal. The dispute countdown starts.

## 5. Dispute and payout (90 seconds)

1. Sign out and sign in as the demo trader.
2. Open the demo market and file a dispute with a reason.
3. Leave the server running. The background worker expires the dispute window
   and settles once without a page visit.
4. Refresh Portfolio to see the payout and settled history.

The demo evidence is synthetic. It is not an official NISR publication.

# Decisions

## Initial implementation choices

- Keep all currency as integer RWF and reuse the existing ledger and transaction
  boundaries for new trading flows.
- Keep the current database in play mode and out of version control. Back up the
  existing SQLite database before schema or application changes.
- Preserve the existing API and limit-order behavior where possible; add new
  user-facing quick-bet flows alongside them rather than changing their semantics.
- Treat a quote as indicative until the corresponding immediate-or-cancel order is
  committed. Enforce its maximum price in the matching engine, not only in the UI.
- Keep liquidity provision disabled by default and impossible to enable in real mode.
- Only events explicitly marked mutually exclusive settle sibling markets No.
- The demo maker's per-market cap measures net worst-case loss from the ledger:
  contract cash spent less netting/settlement cash returned and guaranteed held
  value. Open orders reserve only the risk they can add; the admin view shows both
  current worst-case loss and remaining headroom.
- Do not claim MTN MoMo, data-source, SMS, identity, or legal verification that has not
  been checked against primary documentation or actually exercised.

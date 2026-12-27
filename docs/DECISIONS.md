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
- For the first demo maker, use cumulative gross contract spend plus fees as a
  conservative per-market loss cap. This intentionally does not offset proceeds or
  claim to be a mark-to-market P&L calculation.
- Do not claim MTN MoMo, data-source, SMS, identity, or legal verification that has not
  been checked against primary documentation or actually exercised.

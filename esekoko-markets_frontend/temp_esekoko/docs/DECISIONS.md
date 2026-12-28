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
- New markets start as drafts and move through explicit lifecycle endpoints. Market
  terms are immutable in this phase; clarifications are timestamped append-only rows.
- Determination evidence is saved as a bounded text copy/excerpt alongside its source
  URL. File uploads and evidence storage management remain out of scope for Phase 2.
- Settlement approval is a two-admin workflow with conflict checks across the complete
  exclusive event. A 24-hour dispute window is the default; `DISPUTE_WINDOW_SECONDS`
  shortens it for an isolated demo.
- Lifecycle work is performed by a one-second background worker and also processed
  synchronously on market reads and trading actions, so due closes and payouts are
  not dependent on a browser being open.
- Existing SQLite data is migrated in place: open markets remain open; legacy
  `resolved` outcomes become `settled`, except `void` outcomes become `voided`.
  Existing rules and evidence are preserved and receive a migration audit baseline.

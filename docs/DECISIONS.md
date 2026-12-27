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

## Phase 3 brand and completion choices

- `esekoko-brand/brand.json` is the brand/locale configuration source; the requested
  brand assets and token file are used without renaming databases, environment
  variables, or Python packages.
- Kinyarwanda (`rw`) is the default locale. English and French use the same keyed
  locale structure; new Kinyarwanda and French copy remains explicitly marked for
  fluent-speaker review.
- The new React client is served at `/`; the existing static client stays available
  at `/legacy` until the replacement completes the same bet, cash-out, dispute, and
  payout walkthrough.
- The React client uses real API event/market data, including quotes and prices.
  Seed titles and rules use the supplied locale files, while existing database
  content is backfilled and preserved by a migration.
- Database-localized event/market titles, rules and clarifications are published only
  when all three locales are complete. The CSV tool records review state separately
  from content completeness.
- The React client is served at `/`, while `/legacy` remains available for the
  existing static client and admin screens until a later release removes it.
- Desktop and 360px phone layouts were checked for all three locales, both themes,
  home, event, bet-sheet and portfolio screens. The isolated two-admin demo also
  passed quick bet, cash-out, limit order, propose, approve, dispute, background
  expiry and payout. The full Phase 3 suite has 76 passing tests.

## Phase 4 admin portal choices

- The React admin portal is served at `/admin`; `/legacy` remains available for
  the existing static client and is not removed in this phase.
- Existing `is_admin` accounts migrate to the `owner` role, preserving existing
  operator access. New role checks are server-side and owner always retains full
  access. `read_only` is intentionally view-only.
- Admin login is separate from normal user login. Admin accounts are blocked from
  the normal login and trading paths. TOTP is optional for existing accounts,
  but once enabled it is required by the admin login.
- TOTP uses a standard-library SHA-1 implementation and six-digit codes with a
  one-step clock window. The setup secret is returned once and stored in SQLite;
  environment-key encryption for connector secrets remains Phase 5 work.
- Admin actions, role changes, user control changes and emergency-stop changes
  are appended to a database audit table with update/delete triggers.
- Per-market position limits are enforced before an order is placed. The emergency
  stop blocks every trading path through the existing `may_play` gate.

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
- The React client uses real API event/market data, including quotes and prices.
  Seed titles and rules use the supplied locale files, while existing database
  content is backfilled and preserved by a migration.
- Database-localized event/market titles, rules and clarifications are published only
  when all three locales are complete. The CSV tool records review state separately
  from content completeness.
- The React client is the only client and is served at `/`. `/legacy` and the
  obsolete static-client assets are removed.
- Desktop and 360px phone layouts were checked for all three locales, both themes,
  home, event, bet-sheet and portfolio screens. The isolated two-admin demo also
  passed quick bet, cash-out, limit order, propose, approve, dispute, background
  expiry and payout. The full Phase 3 suite has 76 passing tests.

## Phase 4 admin portal choices

- The React admin portal is served at `/admin`; it is the only admin UI.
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

## Phase 5 integration choices

- Connector definitions live in `app/connectors.py`; the React integration page
  renders their schema rather than owning connector-specific forms.
- `CONNECTOR_SECRET_KEY` derives the Fernet key. Play mode uses a development
  fallback, while real mode requires a 32+ character environment secret.
- Connector configuration is encrypted at rest. API responses redact secret fields
  with `********`; secret values are never logged or returned after saving.
- Generic HTTP JSON sources only create proposal records. They never mutate a
  market determination or bypass the existing two-admin approval workflow.
- Private, loopback, link-local, multicast, reserved and unspecified addresses are
  rejected during save and before every HTTP request. Redirect targets are checked
  before following.
- MTN MoMo and real SMS remain explicitly unverified. The current code provides
  interfaces and fake adapters, but provider behavior has not been verified against
  primary documentation or exercised against a live provider.
- Airtel Money is reserved as a planned connector and is not presented as working.
- Partner API keys default to `markets:read`, are stored only as hashes, and are
  rate limited per minute. The full key is returned once at creation.

## Phase 6 production-readiness choices

- SQLite migrations are ordered and recorded in `schema_migrations`. Existing
  databases are upgraded in place; the migration test preserves an existing
  balance and adds phone/reset fields.
- Play-mode phone verification uses a visible fixed demo code. Real mode refuses
  to provide a code and requires a real SMS provider before production use.
- Password reset tokens are shown only in play mode. Real mode does not claim to
  send SMS because the provider interface remains unverified.
- CSRF protection is enabled by default and uses a same-site cookie plus
  `X-CSRF-Token`. Test settings disable it only inside the test suite.
- Structured logs contain request method, path, status, duration and request ID;
  cookies, passwords, connector secrets and API keys are never logged.
- SQLite backups use the Python backup API. Scheduled backups are written to
  `BACKUP_DIRECTORY`; restore is a separate CLI command and is tested.
- Docker Compose uses Caddy for HTTPS, a named data volume and a named backup
  volume. `DOMAIN=localhost` is suitable for local HTTPS; public DNS and certificate
  handling remain deployment decisions.
- Demo seed/reset are play-only and create synthetic accounts and evidence. They
  must never run against a real database.

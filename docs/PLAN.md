# Isoko production-quality play-money demo plan

## Verified starting point

- The project is a FastAPI application with SQLite, a double-entry-style ledger,
  binary-order matching, collateral reservation, fake and MTN MoMo payment adapters,
  seeded markets, and a vanilla JavaScript/CSS/HTML client.
- `python -m pytest` passes: 37 tests on the initial checkout.
- Trading tests cover matching, netting, cancellation, settlement, random order flows,
  non-negative balances, ledger balance, and collateral equality.
- The current product is materially smaller than the requested demo: markets are
  standalone, orders are limit-only, settlement is a one-admin action, and the UI and
  admin controls are minimal.
- The existing `isoko.db` is in `play` mode. A SQLite-consistent pre-work backup is
  saved as `isoko.db.pre-work.bak`; runtime databases and backups are excluded from git.
- The workspace did not have a git repository. Git history will be started before
  implementation, then updated after each completed phase.

## Phases

### Phase 1 — Events, easy betting, and liquidity — complete

- Added grouped events; sibling auto-settlement applies only to events explicitly
  marked mutually exclusive.
- Added a ledger-safe amount quote API that calculates filled contracts, average price,
  fees, payout, and profit from available book depth.
- Added max-price, immediate-or-cancel quick orders; sell/cash-out quotes and execute
  the opposite-side trade without unexpectedly resting an order.
- Kept existing limit orders available as advanced trading.
- Added an opt-in, play-mode-only liquidity maker that uses a funded house account and
  the regular order engine, with per-market risk bounds and a global kill switch.
- Extended random-money-flow tests and added focused API and engine coverage for
  quotes, IOC orders, cash-outs, event settlement, and maker fills.
- The maker risk cap uses net worst-case market cash loss after returns and guaranteed
  value, while reserving incremental exposure from open orders; the admin UI displays
  current loss and remaining headroom.
- Initial Phase 1 closeout passed 42 tests. Pre-Phase-2 hardening expanded the suite
  to 55 passing tests, including random quick bets, cash-outs, bot requotes, and
  event settlement with invariants checked after every step.
- Browser validation covered sign-up, quick bet, and cash-out on desktop, plus the
  360px quick-bet UI on mobile.

### Phase 2 — Contract lifecycle and settlement

- Added draft, scheduled, open, paused, closed, determined, disputed, settled, and
  voided lifecycle states. The worker opens scheduled markets, closes at close time,
  flags missed determination dates, and settles after the configured dispute window.
- Market terms, exact Yes condition, official source, expected publication, latest
  determination date, and delay/revision/cancellation policies are shown to users.
  Terms are not editable; append-only clarifications preserve later context.
- Added evidence-backed Yes/No/Void proposals and different-admin approvals.
  Proposers and approvers are blocked for positions or trade history in the market,
  including any sibling of an explicitly exclusive event.
- Added traded-user disputes, admin decisions, countdown display, idempotent payouts,
  append-only audit history, and two-admin reasoned ledger adjustments.
- SQLite upgrades preserve existing balances, ledger rows, open markets, outcomes,
  and evidence; legacy resolved outcomes map to settled or voided. The migration
  baseline is recorded in market audit history.
- Tests cover lifecycle transitions, dispute and approval boundaries,
  payout/adjustment invariants, exclusive and independent events, and legacy data
  migration. Browser validation exercised the two-admin proposal/approval/dispute
  flow at desktop and 360px phone width.

### Phase 3 — User interface — complete

- Complete: built the branded Vite, React, TypeScript, Tailwind, and TanStack Query
  client shell with the Esekoko logo, tokens, Schibsted Grotesk, locale/theme
  switchers, persistent play-money label, icons, and web manifest.
- Added API-backed home and event pages, actual market prices, outcomes, chart,
  collapsible order book, rules/source, lifecycle timeline, activity, desktop ticket,
  and mobile quick/advanced bet sheet.
- Added portfolio, wallet, sign-up/sign-in, responsible-play limits/self-exclusion,
  disputes, notifications, and account/logout flows.
- Added live server-sent market snapshots and stable API error codes translated by
  the client.
- Added localized event/market titles, rules and clarifications in the database,
  preserving migrations, publish validation, and reviewed-status CSV export/import.
- Added RW/EN/FR UI strings and lifecycle labels. New Kinyarwanda and French copy is
  marked for fluent-speaker review.
- The React client is the only client and is served at `/`; unknown `/api` paths
  return JSON rather than falling through to the SPA. `/legacy` and the obsolete
  static client assets have been removed.
- Browser validation covered 360px phone and desktop layouts, all three locales,
  both themes, home/event/bet-sheet/portfolio and the current admin portal.
  The isolated two-admin walkthrough exercised quick bet, cash-out, limit order,
  propose, approve, dispute, background expiry, and payout. No horizontal overflow
  was observed in the checked layouts.
- The full suite now passes 79 tests. The React production build and translation
  CLI help check also pass.

### Phase 4 — Admin portal — complete

- Added a separate `/admin/login` and responsive `/admin` React portal. The React
  client is now the only user and admin UI.
- Added server-enforced roles: owner, market creator, resolver, support, finance,
  and read-only. Existing admin accounts migrate to owner; admin accounts cannot
  use the normal user login or trade.
- Added TOTP setup and verification using a standard-library SHA-1 implementation,
  with separate admin login and TOTP setup/enable controls.
- Added dashboard metrics, market create/edit/clone/import/schedule/pause/close,
  resolution queue propose/approve/reject/dispute actions, user search/profile,
  limit changes, suspension, finance ledger/payment explorer and CSV export,
  risk alerts, per-market position limits, emergency stop, liquidity controls,
  role assignment, runtime settings and append-only admin/market audit views.
- Added focused tests for role permissions, TOTP login, role assignment, dashboard
  invariants, user controls, per-market position limits, emergency stop, market
  edit/clone/import, and append-only audit access.
- Browser validation exercised separate admin login, dashboard, every portal route,
  market create/schedule/close, and two-admin propose/approve from the new portal.
  Desktop and phone layouts were inspected with no horizontal overflow.
- The full suite now passes 79 tests. The React production build passes.

### Phase 5 — Integrations — complete

- Added a Python connector registry with schema-driven React configuration forms.
  A new connector type can be added by one Python registry/module entry and needs no
  frontend form changes.
- Added generic HTTP JSON data sources with URL, authorization header, JSON path,
  comparison, threshold, market and schedule fields. Runs create proposal-only
  records with the observed value, source URL and raw response; existing two-admin
  determination approval remains required.
- Added fake payment and SMS connectors, an unverified MTN MoMo sandbox interface,
  an unverified real-SMS interface, manual identity review, and a reserved Airtel
  Money entry.
- Added connector enable/disable, test connection, run history and last-error
  display. Scheduled generic sources run from the background worker.
- Added encrypted connector and webhook secrets from `CONNECTOR_SECRET_KEY`,
  secret redaction, private/local URL blocking, DNS validation and redirect
  destination checks.
- Added signed HMAC-SHA256 outbound webhooks with five-attempt retries and test
  delivery. Added read-only partner API keys, scoped to `markets:read`, rate
  limited, revocable and exposed through `/api/v1/markets` in the OpenAPI docs.
- Added focused tests for secret redaction, private URL rejection, proposal raw
  response, unverified status, signed webhook delivery, API-key rate limiting and
  revocation. The full suite now passes 82 tests.

### Phase 6 — Demo and production readiness — complete

- Added ordered SQLite migrations with `schema_migrations`, preserving existing
  users and balances. Phase 6 auth fields migrate in place.
- Added demo phone verification with a visible fake code, password reset request/
  confirmation, CSRF tokens, API write rate limiting, CSP/HSTS/security headers,
  structured JSON request logs and request IDs.
- Added `/api/health` database/ledger/schema checks and SQLite-consistent scheduled
  backups with a tested restore round trip.
- Added `python -m app.demo seed/reset`, play-only demo accounts and a closed
  synthetic market ready for a two-admin determination.
- Added Dockerfile, Docker Compose, Caddy HTTPS reverse proxy, `.env.example`,
  deployment guide and five-minute demo walkthrough.
- Added draft Terms, Market Rules, Privacy and Responsible Play pages marked for
  legal review.
- Full suite now passes 87 tests. The React production build and
  `docker compose config` validation pass.

## SportScore NBA connector work

Inspection and approval status: approved 27 December 2026. Work proceeds in
four review gates: (A) reusable source framework and dummy connector/admin page,
(B) NBA synchronization and backend API, (C) NBA frontend screens, and (D) NBA
draft-market integration.

### Pre-code findings

- Baseline backend pytest passes 87 tests.
- Baseline frontend production build passes and 10 integration tests pass.
- SportScore's current terms do not explicitly prohibit this play-money
  integration, but require visible “Powered by SportScore” attribution, lawful
  use, and prohibit use for match-fixing or illegal gambling jurisdictions.
- The terms require commercial/SLA review for deployments that cannot display
  attribution or exceed public limits.
- Real terms reviewed state approximately 10,000 requests/24h/IP; until a
  deployed limit is confirmed, the implementation conservatively assumes 1,000
  requests/day and enables only below an 80% budget.
- Provider logos are not enabled initially because the reviewed terms do not
  grant a clear separate logo right.
- SportScore live data is polled, not pushed.

### A — framework design and migration plan

Create `app/sources/` with a connector contract/registry and Pydantic-style
configuration. Fetching/storing/scheduling remain framework responsibilities;
`normalize(payload)` is pure. Add migrations for source configuration/health,
sync jobs/runs/leases, raw payload deduplication, sports teams/games/
standings, external IDs, observations and market links. Reuse `app/lifecycle.py`
or the existing lifespan scheduling loop with database leases. HTTP calls must
not occur inside SQLite write transactions.

No sports provider is enabled by default. A dummy connector will exercise
schema-generated admin settings, test/sync controls, run history and secret
redaction without provider network calls. Frontend form components must not
need a code change for a later connector type.

Stop at gate A for review. Gate B adds NBA sync/API, gate C adds NBA screens,
and gate D is separate draft-market work.

## Execution and acceptance

- Work in phase order. Before closing each implementation phase, run the full test
  suite and exercise the relevant desktop and phone flows in a browser, inspect the
  screenshots, update this plan and `docs/DECISIONS.md`, and commit the phase. Phase 3
  is complete and ready to commit; Phase 4 must remain separate.
- Preserve the real-mode startup safeguards and the database's immutable play/real
  mode separation.
- Never bypass ledger transactions for money movement; verify zero-sum ledger,
  ledger-to-balance equality, non-negative balances, order coverage, and collateral
  invariants for new money paths.
- Do not invent provider endpoints. Mark inaccessible or unverified provider
  integrations as such.

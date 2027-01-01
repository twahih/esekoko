# eSokoko Product-Readiness Implementation Roadmap

**Derived from:** [Product completeness audit](./18_PRODUCT_COMPLETENESS_AUDIT.md) and [data-source inventory](./18_DATA_SOURCE_INVENTORY.md).
**Scope:** Build a reliable play-money Rwanda-first product. Real-money mode, new external categories, and broad redesign are intentionally excluded.

## Sequencing and sizing

Priorities are risk-based: **P1** blocks a safe, understandable public play-money launch; **P2** materially limits usability or truthfulness; **P3** improves scale or polish. Estimates are rough single-engineer effort, not calendar promises:

- **S:** 1-3 engineering days.
- **M:** 1-2 weeks.
- **L:** 3-6 weeks.

Do not begin later stages by accumulating more mock categories. Make the release mode, user promises, data evidence, and operational boundary explicit first.

## Stage A - Make a public play-money release safe and reproducible

| Priority | Work item | Size | Acceptance criteria |
|---|---|---:|---|
| P1 | Make backend mode an explicit release invariant. Add a CI/release check around `npm run build:backend` and fail if a production artifact uses the mock adapter. Add a non-mutating smoke that proves `/api/config`, `/api/health`, `/openapi.json`, login/me failure states, and market listing against the built app. | S | Release pipeline identifies adapter mode; backend build reaches FastAPI; ordinary preview cannot be mistaken for a connected exchange; no fallback to fake core state when backend mode is selected. |
| P1 | Select and document one supported deployment. For the initial pilot, prefer one application process, persistent SQLite, TLS reverse proxy, `COOKIE_SECURE=1`, one lifecycle worker, and off-host backups. Either make the Compose image build and database adapter truthful or remove/disable the unsupported Postgres path. | M | Fresh host can build/start from documented commands; app reads and writes the declared database; health and OpenAPI pass; restart preserves session/account/ledger; backup is stored off-host; a restore drill reconciles ledger/system accounts. |
| P1 | Close the account-recovery gap and correct account copy. Configure and test a real SMS/email delivery route or remove recovery/verification promises from the pilot UI. Require ownership verification before awarding any signup benefit if duplicate phone identities matter. | M | A synthetic user requests and completes reset through a delivered sandbox message; prior sessions are invalidated; delivery failure is explicit; default configuration never displays a success state without delivery. Registration clearly states whether phone ownership is verified. |
| P1 | Clarify KYC and play-money status. Separate age/ID format validation from identity verification. In play mode do not claim “identity verified” when no identity provider or manual review occurred. Keep real-money eligibility disabled. | S | UI labels distinguish “ID submitted,” “format checked,” “manual review,” and actual verified state; automated tests prove default play configuration cannot claim external verification. |
| P2 | Fix mobile auth overflow and validate the primary journey. | S | At 360, 390, and 414 CSS px, document width is no greater than viewport width; sign-in, signup, reset, and admin entry controls remain visible and keyboard accessible. |
| P2 | Reconcile runtime and source versions. Stop treating a long-lived older server as current; show build/commit/schema identity in diagnostics and restart the exact checked-out artifact before release. | S | Health identifies build/version and schema; fresh process reports expected migration 16; automated smoke fails on source/runtime mismatch. |

**Stage A exit gate:** no launch if the frontend is in mock mode, database target is ambiguous, account reset returns a default 503 without clear UX, or a deployment restore has not been tested.

## Stage B - Make the existing product honest and useful

| Priority | Work item | Size | Acceptance criteria |
|---|---|---:|---|
| P1 | Publish an initial curated market catalog and a market-operations runbook. Start with two or three sourced, binary publication-based markets (for example NISR monthly CPI and an official RPL season outcome only after rules are explicit). | M | Each market has a source owner, exact URL/metric, unit/time zone, close time, first-publication/revision rule, evidence capture, delay/void policy, and two-admin resolution; every active market is reviewed on a daily checklist. |
| P2 | Fix the NBA standings response/parser contract and add a regression using the actual nested provider payload. Keep sample fallback clearly labeled when data are unavailable. | S | Backend fixture shaped exactly like stored SportScore response produces East/West rows; malformed, empty, stale and provider-error cases remain explicit; UI never labels sample data live. |
| P2 | Disable or implement the NBA social/report/help interactions. Do not claim a comment reached a live feed or content was reported if it only changed React state/toasted. | M | Either persistent, authenticated, abuse-moderated APIs are tested across accounts, or controls are removed/disabled and notifications say the action is unavailable; refresh does not erase any feature still described as posted. |
| P2 | Keep weather/finance/company/non-NBA league hubs sample-only until source and product are ready. Replace placeholder outcomes only together with real source rules and a working market linkage. | M | No sample card can create an order; every sample probability/volume is visibly marked; every enabled control maps to a backend market ID and executable quote. |
| P2 | Disclose liquidity-bot behavior in market activity. Separate user volume from bot-involved trades or label the aggregate as total executed contracts; do not advertise bot-supported turnover as organic demand. | M | API and UI define exact volume units and inclusion; bot-involved trade tests prove the breakdown sums to total volume; no synthetic volume is counted. |
| P2 | Verify Price Alert and FOK/post-only controls in the browser. Keep push delivery claims conditional until a real test provider and device are used. | S | Chromium tests set/cancel an alert, execute threshold crossing from a real test trade, and confirm persisted notification; live-market order tests prove IOC/FOK and post-only GTC behavior, including a rejected crossing post-only order. |
| P3 | Add guest market discovery before signup. Preserve authentication for trading and personal state. | M | Anonymous user can read market rules/source/status and see that no account is signed in; write actions route to sign-up/login; private data remains inaccessible. |

**Stage B exit gate:** only markets with verified sources and resolution procedures are open; every visible “success” action is persistent or explicitly sample/disabled; user-facing activity figures distinguish supported system liquidity.

## Stage C - Build Rwanda source operations, not a brittle scraper collection

| Priority | Work item | Size | Acceptance criteria |
|---|---|---:|---|
| P1 | Establish human source verification and evidence archival for NISR, BNR and FERWAFA/RPL pilot markets. | M | For each settlement, two admins can independently review the official document/page, publication date, precise value/outcome, and archived evidence hash; disputes can reconstruct the exact source snapshot. |
| P2 | Add one fixture-backed NISR parser only if repeated manual CPI resolution justifies it. | M | Parser validates series/geography/period/unit, handles missing and revised releases, stores the original source response/document and hash, emits a proposal only, and never settles automatically. |
| P2 | Prototype BNR retrieval after direct confirmation of the correct official endpoint, use rights, and revision semantics. | M | A documented acceptance test matches a manually checked BNR business-day table; missing/holiday/revised rows produce an explicit “unavailable,” never a default quote. |
| P2 | Use official Meteo Rwanda materials for any initial weather-market resolution; defer rainfall-station automation. | M | Market rules cite an official bulletin/station/period and exact category; if the official feed is not available, no station-value market is opened. Open-Meteo is considered only for a separately labeled model forecast under its commercial license/attribution. |
| P2 | Verify SportScore service terms and current reliability, or replace/augment it with a licensed NBA feed. | M | Contract/terms, API key behavior, rate limits, attribution, outage handling and provider status are recorded; a live data freshness alert and official NBA settlement evidence are tested. |
| P3 | Evaluate World Bank/IMF feeds for annual slow-cycle markets. | S | A named indicator ID, vintage, data period, revision policy, and terms are reviewed; frontend conveys release lag and does not imply real-time data. |

**Stage C exit gate:** every active market has a resolvable official source and retained evidence; connector failures pause/surface stale markets rather than silently publishing guessed values; two-admin approval remains mandatory.

## Stage D - Operate and scale only when usage justifies it

| Priority | Work item | Size | Acceptance criteria |
|---|---|---:|---|
| P2 | Add operational monitoring for backups, restore age, source freshness, lifecycle worker, payment sandbox, and push queue. | M | Alerts are exercised in a tabletop/drill; dashboard distinguishes healthy application process from healthy data sources and provider delivery. |
| P2 | Measure real device/mobile and low-bandwidth usability. | M | Browser-tested primary journeys on representative Android/mobile viewports; no horizontal clipping; realtime has an accessible polling fallback and clear stale indication. |
| P3 | Assess database scaling from measured load. Implement a true PostgreSQL adapter before claiming Postgres support or adding application workers. | L | Concurrency, migration, backup/restore and settlement idempotency tests run against the actual adapter; health reports the database used for reads/writes. |
| P3 | Reduce frontend bundle cost after measuring route-level usage. | M | Production bundles are split by route; cold-load performance is measured on a low-end mobile profile; changes preserve existing screens and do not load mock data in backend mode. |
| P3 | Build source-specific automation only for feeds with stable rights and recurring ops value. | M-L | Each connector has contract, budget, freshness, parser fixtures, source snapshots, attribution, and proposal-only governance; no generic “connect everything” milestone. |

Real-money payments, automated settlement, market-maker expansion, and legal authorization are explicitly **not Stage D**. They require a separate regulatory, security, provider, accounting, and operational review.

## Launch scorecard

Qualitative 1-5 readiness rating; it is not a weighted average and does not replace acceptance tests.

| Dimension | Current | Reason |
|---|---:|---|
| Core play-money trading/accounting | 4/5 | Strong backend regressions and recorded browser reconciliation. |
| Governance and settlement | 4/5 | Dual-admin workflow and browser settlement are covered; production source evidence remains operational work. |
| Onboarding/account recovery | 2/5 | Registration/login work; default recovery and phone verification do not deliver codes. |
| Market catalog and source operations | 1/5 | Thin manual Rwanda set, sample-only hubs, one source-specific integration, no demonstrated evidence-vault process. |
| Discovery and mobile | 2/5 | Sign-in gate blocks guest discovery; observed auth-screen horizontal overflow. |
| Trust and transparency | 2/5 | Simulated wallet is labeled, but KYC wording, local social actions, bot-volume attribution, and backend-vs-local session copy need work. |
| Deployment and recovery | 1/5 | Fresh E2E exists, but Compose build target is missing, Postgres is not the app DB adapter, and off-host restore is not demonstrated. |
| Live providers / real-money readiness | 0/5 | No provider delivery, licensing, regulatory approval, or real-money workflow was verified; remain disabled. |

## Cost and operating assumptions

For an invite-only play-money pilot, a single 2-vCPU/4-GB/40-GB EU VM is a reasonable **budgetary starting point**, not a performance guarantee. Hetzner's public cost-optimized page listed CX23 at **EUR 5.99/month before VAT** and 20 TB included traffic when checked; the same page marked that SKU unavailable at retrieval time. Backblaze B2 listed **USD 6.95/TB/month**; 50 GB of off-host backup storage is approximately **USD 0.35/month** at that unit rate.

Budget roughly **EUR 10-20/month plus about USD 0.35/month for 50 GB of backups**, before VAT, domain, extra monitoring, email/SMS, paid data APIs, backups beyond 50 GB, or provider fees. The range is an operating allowance, not a quote: server availability and regional pricing can change. One process and SQLite are assumed; do not start multiple app workers against an unverified database deployment.

Official pricing references:

- [Hetzner cost-optimized cloud plans](https://www.hetzner.com/cloud/cost-optimized/)
- [Backblaze B2 pricing](https://www.backblaze.com/cloud-storage/pricing)
- [Open-Meteo commercial pricing/licensing](https://open-meteo.com/en/pricing) (commercial plan pricing was not present in the retrieved page text)
- [BALLDONTLIE NBA API tiers](https://docs.balldontlie.io/) (per-league prices and endpoint differences)

No hosted environment was provisioned and no pricing page was used as evidence that the application is deployed or ready to deploy.

# Esekoko Feature & Readiness Backlog

This document lists every disabled, sample, mocked, or local-only feature in the repository as of commit `7ebbfab`, along with what is required to make each fully production-ready.

**Standing rule:** Do not disable or hide features. Build them completely up to an adapter with a test/local provider when an external account or paid data source is required, clearly document what the operator must supply, and never display success for an action that did not actually succeed.

---

## Part 1 — Social, Moderation & Help (Building Now)

| Feature | Previous State | Location | What It Needs to Work Fully |
|---|---|---|---|
| Market & event comments / replies | Component-local React state in NBA view only; missing on regular markets | `src/components/nba/NbaGameDetailView.tsx`, `src/components/MarketDetailView.tsx` | Shared reusable `SocialFeed` component, backend DB tables (`social_posts`), API endpoints, live SSE/polling updates |
| Comment likes & saves (bookmarks) | Component-local React state; lost on reload | `src/components/nba/NbaGameDetailView.tsx` | `social_likes` & `social_saves` tables and toggle APIs |
| Watchlist sync | Backend `/api/watchlist` existed; mock mode local-only | `src/App.tsx`, `app/main.py` | Keep backend authoritative; ensure watchlist toggles show real API errors and persist consistently |
| Share links | Toast-only `"Comment link copied"` without clipboard fallback or real deep link | `src/components/nba/NbaGameDetailView.tsx` | Real deep-link URLs with clipboard API + selectable fallback |
| Report / flag content & moderation queue | Toast-only `"Flagged for market ops review"` | `src/components/nba/NbaGameDetailView.tsx`, `src/components/AdminOpsView.tsx` | `social_reports` table, report reason dialog, Admin Moderation Queue (`hide`, `restore`, `dismiss`, `suspend user`, audit log) |
| Block user | Not implemented | — | `social_blocks` table, server-side and client-side feed filtering |
| Optional position badge attachment | Toggle hard-coded `Yes · {home.code}` without checking real positions | `src/components/nba/NbaGameDetailView.tsx` | "Your positions" picker modal (`Open`/`Closed`, up to 5), server verifies ownership before storing badge |
| GIF picker & rendering | Toast-only `"GIF picker coming soon"` | `src/components/nba/NbaGameDetailView.tsx` | GIF adapter (`app/gifs.py`) with curated local/test GIFs + optional `GIPHY_API_KEY` or `TENOR_API_KEY` for live search |
| Live chat drawer | Header pill scrolled to comment box | `src/components/nba/NbaGameDetailView.tsx` | `social_chat_messages` table, room switcher, live updates, position badge & GIF support |
| Trader profiles & follow graph | Not implemented | — | `social_follows` table, `/api/social/profiles/{handle}`, tabs (`Posts`, `Replies`, `Likes`, `Trades`, `Stats`, `Positions`), recommended traders |
| Activity tab filters | Static mock tape in NBA view only | `src/components/nba/NbaGameDetailView.tsx` | Shared `/api/social/activity` endpoint with `This event` / `All` and `Minimum amount` filter |
| Rate limits, length limits, safe text | None for social posts | — | Server + client 800-char limit, per-user/IP rate limits, React plain-text escaping (no raw HTML injection) |
| Help center (EN / FR / RW) | Toast-only `"Help center opened"` | `src/components/nba/NbaGameDetailView.tsx`, `src/App.tsx` | Dedicated `HelpView` in 3 languages with FAQs, trading rules, safety guidelines |
| Support message -> Admin | Not implemented | — | `support_messages` table, `POST /api/support/messages`, Admin Support Inbox with status & audit notes |

---

## Part 2 — Pilot Fixes (Completed & Verified)

| Feature | Status | Location | Notes / Operator Env Vars |
|---|---|---|---|
| Default frontend build mode | ✅ Completed | `package.json`, `vite.config.ts`, `src/api/adapters/mockStub.ts`, `scripts/verify-release-build.mjs` | `npm run build:release` builds with `VITE_API_MODE=backend`, aliases `mockAdapter` to `mockStub`, and fails if any mock marker appears in `dist/`. |
| Single-process SQLite deployment & Dockerfile | ✅ Completed | `Dockerfile`, `docker-compose.yml` | Multi-stage `Dockerfile` runs single-worker `uvicorn` with SQLite + `HEALTHCHECK`. `docker-compose.yml` defaults to `app` + `caddy` (HTTPS); `postgres`/`redis` moved to `profiles: ["scale"]`. |
| Off-server backups & restore drill | ✅ Completed | `app/backups.py`, `.env.example` | Added `PRAGMA integrity_check`, `.sha256` sidecars, off-server upload adapter (`none`/`http`/`s3`), and `drill` CLI. Supply `BACKUP_OFFSITE_PROVIDER=http|s3` + credentials (`BACKUP_OFFSITE_URL`/`BACKUP_OFFSITE_TOKEN` or `BACKUP_S3_BUCKET` + AWS creds + `boto3`). |
| SportScore request cap | ✅ Completed | `app/sources/registry.py`, `src/api/adapters/mockAdapter.ts` | Default daily SportScore request cap set to `3000`. |
| Password reset & phone verification | ✅ Completed | `app/sms.py`, `app/main.py`, `src/components/AuthView.tsx`, `src/components/AccountView.tsx` | Removed silent fallback to `FakeSms`; unconfigured real providers raise HTTP 503 honestly. Supply `PINDO_API_KEY` or `AT_USERNAME` + `AT_API_KEY` with `SMS_PROVIDER=pindo|africastalking`. |
| KYC manual review queue | ✅ Completed | `app/config.py`, `app/main.py`, `src/components/AccountView.tsx`, `src/components/AdminOpsView.tsx`, `src/api/adapters/mockAdapter.ts` | Default `KYC_AUTO_APPROVE=0`; submissions remain `pending` until Admin approves; rejections write an `admin_audit` entry with reason; UI shows `"Verified"` only after manual review. |
| NBA standings parsing | ✅ Completed | `src/sports/nbaBackendBridge.ts` | Recursive parser supports flat & nested `tables`, `data.tables`, `stats` arrays/objects, `record` strings (`"20-10"`), and team abbreviations with deduplication. |
| Mobile sign-in / registration overflow | ✅ Completed | `src/components/AuthView.tsx`, `src/components/AuthModal.tsx` | Added `overflow-x-hidden`, `min-w-0`, wrapping headers, `truncate` labels, and `break-words` error banners. |
| Bot volume separation | ✅ Completed | `app/main.py`, `src/api/contracts/index.ts`, `src/api/adapters/backendAdapter.ts`, `src/components/MarketDetailView.tsx`, `src/components/AdminOpsView.tsx` | Exposes and displays `human_volume` and `bot_volume` separately from total volume. |

---

## Part 3 — Rest of Backlog (Awaiting Approval Before Implementation)

| Feature | Current State | Location | What It Needs to Work Fully |
|---|---|---|---|
| Sports spreads, totals & player props | Sample-only non-tradable UI; only moneyline auto-created from SportScore | `src/components/nba/NbaGameDetailView.tsx`, `app/sources/` | Call SportScore detail/odds endpoints or licensed odds feed; operator supplies commercial API key & contract terms |
| Multi-leg combos (parlays) | Partial backend schema (`combos`, `combo_legs`) & `ComboBuilderModal.tsx` | `src/components/ComboBuilderModal.tsx`, `app/main.py` | Full quote/settlement/void rules, correlated-leg checks, browser E2E verification |
| NBA playoff bracket | Toast `"coming soon"` | `src/components/nba/NbaHubView.tsx` | Provider-backed bracket feed or curated bracket editor in Admin |
| Non-NBA sports league hubs | Static sample-only (`LeagueHubView.tsx`) | `src/components/sports/LeagueHubView.tsx`, `src/sports/leaguesData.ts` | League data source adapters (football, BAL, etc.) + operator API keys (`API_SPORTS_KEY`, etc.) |
| Weather & farming hub | Static sample-only (`WeatherHubView.tsx`) | `src/components/hubs/WeatherHubView.tsx`, `src/hubs/weatherData.ts` | Meteo Rwanda / Open-Meteo adapter with station IDs & official resolution rules |
| Finance & economics hub | Static sample-only (`FinanceHubView.tsx`) | `src/components/hubs/FinanceHubView.tsx`, `src/hubs/financeData.ts` | BNR / AlphaVantage / Finnhub adapter + operator API keys |
| Companies hub | Static sample-only (`CompaniesHubView.tsx`) | `src/components/hubs/CompaniesHubView.tsx`, `src/hubs/companiesData.ts` | Official filings/RSE/press-release connector + curated market templates |
| Real payment rails (MTN MoMo, Airtel Money, Bank, Card) | `PAYMENT_PROVIDER=fake` simulated success; adapter skeletons exist | `app/payments.py`, `src/components/DepositModal.tsx`, `src/components/WalletView.tsx` | Operator credentials & live webhook verification: `MOMO_*`, `AIRTEL_*`, `BANK_TRANSFER_*`, `CARD_*`, `PAYMENT_WEBHOOK_SECRET`, plus regulatory licensing sign-off |
| Web Push real-device delivery | Outbox table & VAPID client exist; unverified on real devices | `app/push.py`, `src/pushClient.ts` | Operator VAPID keypair (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) + real-device E2E test |
| Real WebSocket transport | Client has WS path; backend provides SSE `/api/markets/stream` + polling | `src/api/realtime/realtimeClient.ts`, `app/main.py` | Either add FastAPI WebSocket endpoint with Redis pub/sub or standardize on SSE |
| Guest (signed-out) market discovery | App gates browsing behind sign-in | `src/App.tsx` | Public read-only market catalog route with auth prompt only on trade/social actions |
| Live news / Breaking News on event detail | Not backed by news API | — | RSS/news adapter + curation in Admin |
| PostgreSQL runtime adapter | `app/pg.py` supports health/migration checks only; request handlers use SQLite | `app/pg.py`, `app/db.py`, `app/main.py` | Only needed once scale exceeds single-process SQLite |
| Redis shared rate limits & SSE pub/sub | Optional env var; unused in single-process pilot | `app/cache.py` | Only needed for multi-worker horizontal scaling |
| Email/SMS notifications for moderation & support replies | Not implemented | — | Reuse SMS adapter + optional SMTP/Resend adapter; operator supplies credentials |
| Automated unit/E2E coverage for every Admin screen | Partial coverage in `tests/` and Playwright specs | `tests/`, `scripts/` | Expand Playwright/pytest coverage across moderation, support, KYC queue, combo, and mobile viewports |

# 01 — Current-State Assessment

All findings below are verified against **both** repository source files/schemas **and** a live read-only inspection of the running dev server (`http://127.0.0.1:3000`, `/api/health`, `/api/*`, SQLite `isoko.db`, and headless Chromium screenshots at `1440×900` desktop & `390×844` mobile). We intentionally did **not** create accounts or mutate `isoko.db`, so authenticated inner screens are assessed from source code and tests only.

---

## 0. Live Runtime Snapshot & Stage 1–2 Progress

### `/api/health` Baseline & Schema Progression
- **Stage 1 Baseline (`schema_version: 34`):** `ok: true`, `ledger_sum: 0`, `user_mismatches: 0`, `system_mismatches: 0`.
- **Stage 2 Migration (`schema_version: 35`):** Adds all 12 Discovery tables + `world_event_id` columns on SQLite (`app/migrations.py`) and PostgreSQL (`app/pg.py`), and seeds initial entities (`teams`, leagues, `NISR`, `BNR`, `FERWAFA`, `RDB`, `Meteo Rwanda`, `RSE`, RSE issuers, macro metrics).
- **Active DB Backend:** **SQLite** (`isoko.db`) — `postgres.configured: false` (full PostgreSQL DDL parity maintained in `app/pg.py` & `app/db_adapter.py`).
- **Cache Backend:** **`memory`** (`redis` driver installed, `configured: false`).
- **Background Worker:** `worker_embedded: true`.
- **Live Capabilities:** `sms_provider: "fake"`, `sms_mode: "unconfigured"`, **`password_reset_enabled: false`**, **`phone_verification_enabled: false`**, `demo_codes_exposed: false` *(phone verification intentionally on hold while SMS delivery is unconfigured)*.

### Live `isoko.db` Open Mutually Exclusive Events (Stage 1 Seeded)
Balanced maker quotes were seeded onto existing open `mutually_exclusive = 1` events in `isoko.db`:
- **Event #2** (*NISR Urban CPI YoY Dec 2026*, 3 outcomes): **`34 / 33 / 33`**
- **Event #3** (*RPL: Al Hilal SC vs Gorilla FC*, 3 outcomes): **`34 / 33 / 33`**
- **Event #4** (*RPL: Kiyovu Sports vs Mukura VS*, 3 outcomes): **`34 / 33 / 33`**
- **Event #5** (*Oscar Winner: Best Picture — 99th Academy Awards*, 4 outcomes): **`25 / 25 / 25 / 25`**
- **Event #9** (*TIME's Person of the Year 2027*, 2 outcomes): **`50 / 50`**

### Auth & UI Fixes Resolved in Stage 1 (**Implemented**)
- **Read routes gated behind auth:** `/api/markets`, `/api/events`, `/api/nba/games`, and `/api/social/posts` now enforce authenticated sessions and strip private fields, while signed-out visitors see only the minimal 3-row `/api/public/preview` teaser.
- **UI vs live capability alignment:** Signed-out landing card respects `password_reset_enabled` / `phone_verification_enabled` from `/api/health`, fixes `"Continue with Google"` mobile layout truncation (`390×844`), and compacts the Control Centre mobile hero so 2FA + Sign In remain accessible.

---

## 1. Reusable Platform Foundations (**Existing**)

| Layer | Existing Implementation | Reuse Assessment |
|---|---|---|
| **Database & Dual Backend** | SQLite (`app/db.py`, `app/migrations.py`) + PostgreSQL compatibility layer (`app/pg.py`, `app/db_adapter.py`) with `CompatRow`, SQL translation, and advisory locks (`_PG_WRITE_LOCK_KEY`). | **High.** Add all Discovery tables to both `app/migrations.py` and `app/pg.py` (plus `TABLES_WITH_ID_PK` in `app/db_adapter.py`). |
| **Events & Markets** | `events` (trilingual `title_{rw,en,fr}`, `description_*`, `event_kind`, `external_ref`, `starts_at`, `metadata_json`), `markets`, `market_links`, `market_templates`. | **High.** Keep `events` as market groups so trading endpoints stay untouched; anchor cross-domain links to a new canonical `world_events` table. |
| **Ingestion & Provenance** | `data_sources`, `sync_jobs`, `sync_runs`, `raw_payloads`, `observations` (immutable `first_published` vs `revised` vintages in `app/sources/runner.py`), `app/evidence.py` (SHA-256 disk archive, 10 MB limit), SSRF-safe `connectors.fetch_safe`, `source_automation_gates`. | **Very High.** Strongest existing foundation. Extend this exact pipeline for news/press ingestion rather than creating a parallel scraper stack. |
| **Worker, Cache & Realtime** | `app/worker.py` (`worker_leases` DB locking; embedded or standalone), `app/cache.py` (Redis with in-memory fallback for KV, rate limits, pub/sub), SSE streams (`/api/markets/stream`, `/api/social/stream`, control stream). | **High.** Supports scheduled feed polling, agent job queues, feed caching, and live Discovery push events. |
| **Social, Watchlist & Alerts** | `app/social.py`: `social_posts` (`target_type`: `market \| event \| nba_game \| global`), likes, saves, blocks, `social_follows` (user-to-user), `social_chat_rooms`, `social_reports`, `watchlist` (markets), `price_alerts`, Web Push outbox (`pywebpush`). | **Medium.** Reused for event/story discussions, saved items, and alerts. Does not yet support following entities, topics, teams, or companies. |
| **Control Centre & RBAC** | `app/rbac.py` (10 institutional roles + legacy `resolver`, TOTP step-up), append-only `admin_audit` & `market_audit`, `suggestions` state machine, `connector_proposals`, `MarketBuilderStudio`, `UnifiedEventsView`, `UnifiedSourcesView`, `ResolutionsWorkspace` (2-admin maker/checker). | **Very High.** Existing proposal/approval patterns map directly onto editorial review, link curation, and AI-assisted market drafting. |
| **Frontend Shell & Taxonomy** | 7 categories in `frontend/src/categoryConfig.ts` (`Sports`, `Culture`, `Economy`, `Weather & farming`, `Finance`, `Companies`, `Tech & business`), trilingual i18n (`en / fr / rw`), `MobileScrollChrome`, bottom sheets, `MobileBottomDock`. | **High.** Retain design tokens (`#08140F` dark forest, `#00875F` / `#2EE6A6` emerald, Schibsted Grotesk, CAT timezone). |

---

## 2. Existing Authentication & Verification State (**Existing**)

From `app/db.py`, `app/pg.py`, and `README.md`:
- `users` table currently enforces **`phone TEXT UNIQUE NOT NULL`** alongside `pw_hash`, `phone_verified` (0/1), `verification_code_hash`, `verification_expires`, `password_reset_token_hash`, `password_reset_expires`, `kyc_status` (`none` default), `nid_hash`, `nid_last4`, `balance`, `deposit_limit`, `excluded_until`.
- **Current gap noted in `README.md`:** There is **no live SMS OTP delivery** wired yet at sign-up or password reset (`app/sms.py` exists as a module stub/helper; real-world SMS verification is still listed as a pre-real-money blocker), and **Google OAuth is disabled** (`VITE_GOOGLE_AUTH_ENABLED=false`).
- **Implication for the updated requirement:**
  - Because `users.phone` is currently `UNIQUE NOT NULL`, supporting *mandatory sign-up/sign-in with lightweight Discovery entry followed by phone linking + verification on Markets* requires choosing between two clean schema/onboarding paths (documented in `02_PRODUCT_VISION_AND_UX.md` and `05_BACKEND_ARCHITECTURE.md`).

---

## 3. Data Sources Audit: Real vs. Flagged / Manual / Test (**Existing**)

From `app/sources/registry.py` and source adapter modules:

| Category | Source Key | Actual Current State |
|---|---|---|
| **Sports** | `sportscore` | Live/fixtures/standings for NBA & RPL. Attribution required (`Powered by SportScore`). |
| **Sports** | `rpl_official` | HTML fixtures & standings parser for `rwandapremierleague.rw` / `ferwafa.rw` (manual trigger). |
| **Sports** | `api_football` | **Flagged** secondary cross-check; requires API key. |
| **Economy** | `nisr_cpi` | Operator-triggered only. Canonical non-www `https://statistics.gov.rw`, checks `robots.txt`, HTML↔PDF parity cross-check. |
| **Economy** | `worldbank` | Annual macro JSON (`RWA.WB.CPI.YOY`), CC BY 4.0 attribution required. |
| **Finance** | `bnr_fx` | **Flagged** endpoint + API key, includes FX outlier check. |
| **Finance** | `bnr_cbr` | HTML parser, operator-triggered. |
| **Weather & farming** | `open_meteo` | Allowlisted Open-Meteo API + `meteorwanda.gov.rw`. |
| **Companies & Tech** | `rse` | HTML parser for `www.rse.rw`. |
| **Companies & Tech** | `rdb` | **Manual snapshot only** — live TLS chain issues; TLS verification is never disabled. |
| **Culture** | `culture_feed` | Allowlisted HTTPS JSON feed structure; currently relies on **manual JSON / test snapshots** (`is_test_data=True`) because commercial entertainment APIs are not provisioned. |

> **Do not confuse static frontend data with live feeds:** `frontend/src/hubs/companiesData.ts`, `financeData.ts`, and `weatherData.ts` hold curated frontend metadata/sample cards, not live news ingestion streams.

---

## 4. Python Dependencies (`requirements.txt`) (**Existing**)

Only 9 runtime/test packages are installed:
`fastapi`, `uvicorn`, `httpx`, `cryptography`, `pywebpush`, `redis`, `psycopg[binary,pool]`, `pytest`, `pypdf`.

There are **no** RSS/Atom parser libraries, **no** LLM/AI SDKs, and **no** vector/search libraries installed yet.

---

## 5. Remaining Gaps After Stages 1–2

Resolved in Stage 1:
- **3-outcome pricing sum-to-100% fix (`Implemented`):** Mutually exclusive maker quoting (`app/liquidity.py`) now seeds balanced priors (`34/33/33` for 3-way, `25/25/25/25` for 4-way, `50/50` for 2-way) and passes strict no-arbitrage tests including fees.
- **Auth gating & mobile login (`Implemented`):** Public market/event/game/social endpoints require authentication; mobile auth truncation resolved.

Resolved in Stage 2:
- **Dual-DB Discovery schema & entities (`Implemented`):** Migration 35 + `app/pg.py` add all 12 Discovery tables and seed initial teams/institutions/companies/metrics.
- **Zero-AI RSS/Official/YouTube ingestion & Control Centre Desk (`Implemented`):** `app/sources/rss_atom.py`, `app/discovery_ops.py`, `content_operator` RBAC (`app/rbac.py`), and `DiscoveryWorkspace.tsx` (`/control/discovery`) are live with `AI off — manual review active`.

Remaining for Stages 3–7:
1. **Mobile-first reader & Watch UI (Stage 3):** `Today`, `Story page`, finite `Watch` feed (`You're all caught up`), and plain-language Prediction Card (`"Who do you think will win?"`, `"about 1 in 2"`).
2. **X (Twitter) API connector (Stage 4):** Deferred until explicit monthly credit budget approval.
3. **Manual Split & Merge UI + boundary clustering tuning (Stage 5):** Extend `Discovery Desk` with manual cluster split/merge controls (`cluster_lock=1`) and token-overlap clustering.
4. **Built-in FTS5 / `tsvector` search & neutral ranking (Stage 6):** Freshness + followed entities/topics + source variety + diversity cap (zero betting volume weights).
5. **AI Assistance Pipeline (Stage 7):** Evaluate Kinyarwanda quality on 50 real items under a `$10/month` hard cap; keep full no-key fallback intact.

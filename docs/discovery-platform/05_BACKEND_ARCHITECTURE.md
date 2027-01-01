# 05 — Backend & Data Architecture

**Guiding constraint:** Extend the existing FastAPI monolith, dual SQLite/PostgreSQL layer (`app/db.py`, `app/migrations.py`, `app/pg.py`, `app/db_adapter.py`), and `app/worker.py`. **No microservices, Kafka, or dedicated vector database cluster are needed for V1.**

---

## 1. Authentication, Phone Linking & Stepped Markets Verification

### Current Schema & Runtime Constraint (**Stages 1–2 Implemented**)
- `users.phone` remains **`TEXT UNIQUE NOT NULL`** alongside `phone_verified`, `kyc_status`, `balance`, `deposit_limit`, and `excluded_until`.
- **Stage 1 Implemented:** `/api/markets`, `/api/events`, `/api/nba/games`, and `/api/social/posts` enforce authenticated sessions and strip private data; signed-out landing previews use minimal `/api/public/preview`. Phone OTP verification remains **on hold** while `/api/health` reports `sms_mode: "unconfigured"` / `phone_verification_enabled: false`.
- **Stage 2 Implemented:** Migration `35` (`app/migrations.py`) + PostgreSQL parity DDL (`app/pg.py`) + `TABLES_WITH_ID_PK` (`app/db_adapter.py`) add all 12 Discovery tables and idempotently seed NBA/RPL teams, leagues, Rwanda institutions, RSE companies, and macro metrics.

---

## 2. Discovery Tables (**Implemented in Migration `35` & `app/pg.py`**)

All 12 new tables and nullable `world_event_id` columns on `events` and `markets` are implemented across both SQLite and PostgreSQL:

| # | Table | Purpose & Key Columns |
|---|---|---|
| 1 | `entities` | Canonical graph nodes: `id`, `entity_type` (`team \| league \| company \| institution \| person \| place \| festival \| metric`), `slug` (UNIQUE), `name_{en,fr,rw}`, `category`, `logo_url`, `external_ref`, `metadata_json`, `status`, `created_at`, `updated_at`. |
| 2 | `entity_aliases` | Deterministic matching aliases: `(entity_id, alias, locale)` PK/index (e.g., `"BOK"`, `"BK"`, `"Bank of Kigali"`). |
| 3 | `world_events` | Real-world event anchor (decoupled from tradable `events`): `id`, `category`, `title_{en,fr,rw}`, `summary_{en,fr,rw}`, `external_ref`, `starts_at`, `ends_at`, `status`, `metadata_json`. Plus nullable **`world_event_id`** column added to existing `events` and `markets`. |
| 4 | `story_clusters` | Deduplicated narrative cards: `id`, `world_event_id`, `category`, `title_{en,fr,rw}`, `summary_{en,fr,rw}`, `summary_origin` (`editorial \| ai_assisted`), `status` (`draft \| in_review \| conflict \| published \| retracted`), `lead_source_id`, `source_count`, `merged_into_cluster_id` (nullable, supports manual merge redirects), `first_seen_at`, `last_updated_at`, `published_at`, `reviewed_by`, `reviewed_at`. |
| 5 | `content_items` | Individual ingested items across all 4 formats: `id`, `item_type` (`article \| official_data \| youtube_video \| x_post`), `data_source_id`, `raw_payload_id` (FK `raw_payloads`), `canonical_url` (UNIQUE), `external_id` (YouTube `video_id` or X `post_id`), `content_hash` (SHA-256), `title`, `excerpt` (≤300 chars; copyright-safe), `language`, `publisher_name`, `author`, `channel_id` (YouTube), `duration_seconds` (YouTube), `thumbnail_url`, `published_at`, `fetched_at`, `cluster_id`, `cluster_lock` (0/1 so manual split/merge isn't overwritten by auto-matching), `ai_confidence`, `deleted_upstream` (0/1 for X deletion sync), `is_test_data`, `status`. |
| 6 | `content_links` | **Soft editorial links** (strictly separate from settlement `market_links`): `id`, `source_type` (`cluster \| content_item \| observation`), `source_id`, `target_type` (`entity \| world_event \| market \| event`), `target_id`, `link_kind` (`about \| official_release \| prediction_card`), `confidence`, `origin` (`rule \| ai_suggested \| human`), `approved_by`, `approved_at`, `status` (`suggested \| approved \| rejected`). **Prediction Card renders ONLY when `status='approved'` AND target market is `open`.** |
| 7 | `user_follows` | Non-user following graph: `(user_id, target_type ['entity' \| 'category' \| 'world_event'], target_id, created_at)` PK. *(Keep existing `social_follows` intact for user-to-user follows.)* |
| 8 | `watch_queue_items` | Curated finite **Watch** feed batches: `id`, `content_item_id` (FK `content_items` where `item_type='youtube_video'`), `batch_date` (`YYYY-MM-DD` CAT), `position`, `status` (`scheduled \| published \| archived`), `curated_by`, `created_at`. |
| 9 | `user_watch_progress` | Tracks which Watch items a user has seen/completed so the finite feed knows when to show *"You're all caught up"*: `(user_id, watch_queue_item_id, completed_at, skipped)` PK. |
| 10 | `agent_jobs` | DB-backed task queue using `worker_leases`: `id`, `job_type` (`collect \| process \| cluster \| link_suggest \| conflict_check \| x_sync_deletes`), `payload_json`, `status`, `attempts`, `max_attempts`, `run_after`, `error`, `provider`, `model_version`, `created_at`, `updated_at`. |
| 11 | `ai_usage_ledger` | Append-only AI & paid-API cost meter for budget caps and kill-switches: `id`, `service` (`gemini \| openai \| anthropic \| x_api`), `model_or_endpoint`, `input_tokens_or_units`, `output_tokens`, `estimated_usd`, `job_id`, `created_at`. |
| 12 | `content_revisions` | Append-only audit trail for edits, AI drafts, **manual cluster splits/merges**, approvals, and retractions: `id`, `target_type`, `target_id`, `action` (`draft \| edit \| split \| merge \| approve \| reject \| retract`), `actor_type` (`human \| agent \| system`), `actor_id`, `before_json`, `after_json`, `reason`, `created_at`. |

*(Plus dual-backend search index objects: SQLite `discovery_fts` FTS5 virtual table + triggers, and PostgreSQL generated `tsvector` + GIN / `pg_trgm` indexes on `story_clusters` and `content_items`.)*

---

## 3. Search, Clustering & Neutral Ranking (Built Into Current DB)

### Dual Full-Text Search (`app/discovery_search.py`)
- **PostgreSQL:** Generated `tsvector` column weighted `A` (title) / `B` (excerpt/summary) with GIN index + `pg_trgm` GIN index for typo tolerance (`title % :q`).
- **SQLite:** `FTS5` virtual table (`unicode61` tokenizer) synchronized via `AFTER INSERT / UPDATE / DELETE` triggers, using `bm25()`.
- Single Python query layer switches syntax cleanly on `db_adapter` dialect while returning identical normalized scores and cursor pagination.

### Story Clustering (Simple Matching First + Manual Split/Merge)
1. **Canonical URL normalization** (lowercase host, strip `utm_*` / tracking params, normalize trailing slashes).
2. **Exact hash match** (`content_hash` SHA-256).
3. **Simple deterministic matching (always works without AI):** Token overlap (title/headline Jaccard similarity after stop-word removal) + overlapping `entity_id`s + `±48h` publication window.
4. **Optional AI tie-breaker (when API key is set):** Invoked *only* for borderline candidates where rule score falls in the gray zone; proposes a join for human approval.
5. **Manual Split & Merge:** Control Centre editors can **split** any `content_item` into a new `story_cluster` or **merge** cluster A into cluster B (`merged_into_cluster_id` preserves permalinks). Sets `cluster_lock=1` on moved items so future auto-runs never undo an editor's decision. Logged in `content_revisions`.

### Neutral Feed Ranking (**Zero Betting-Engagement Signals**)
$$\text{Score} = \bigl(w_1 \cdot \text{FollowMatch} + w_2 \cdot \text{SourceVarietyBonus}\bigr) + w_3 \cdot e^{-\lambda \cdot \text{age\_hours}}$$

- **Inputs strictly limited to:**
  1. **Freshness** ($e^{-\lambda \cdot \text{age\_hours}}$)
  2. **Followed topics/entities** (`user_follows` match)
  3. **Source variety** (boosts clusters with multiple independent sources & feeds a **Greedy Diversity Pass** capping consecutive items from the same category, publisher, or cluster)
- **Explicitly excluded:** **NO** `MarketActivity`, **NO** trading volume, **NO** price volatility, **NO** clickbait dwell/bet-conversion weights. Ranking never optimizes for making people bet more.
- Cache general feed pages (`Latest`) in Redis/memory (`app/cache.py`, 60–120s TTL) with invalidation on publish/retract/split/merge.

---

## 4. Content Connectors, Verified Source Terms & X API Costs *(Verified `2026-12-31`)*

| Source Category | Initial Sources (V1 Cap) | Ingestion Method | Verified Terms & Compliance Requirements | Ongoing Cost |
|---|---|---|---|---|
| **News RSS (up to 3)** | *The New Times*, *IGIHE*, *KT Press* | Stdlib `xml.etree.ElementTree` via SSRF-safe `connectors.fetch_safe` + `robots.txt` check | Copyright-protected journalism. **Store metadata, short attributed excerpts (≤300 chars), and canonical outbound links only.** Reach out to each outlet for written syndication / commercial aggregation permission before broad launch. | **$0** (API) |
| **Official Sources (2)** | **NISR** (`statistics.gov.rw`) & **BNR** (`bnr.rw`) | Existing `nisr_cpi`, `bnr_cbr`, `bnr_fx` connectors + press announcement RSS/HTML | Both publish official statistics under **Creative Commons Attribution 4.0 (CC BY 4.0)** — commercial reuse & redistribution allowed with mandatory attribution (*"National Institute of Statistics of Rwanda"* / *"Source: National Bank of Rwanda"* + link) and revision-vintage tracking. Exclude third-party logos/images embedded in PDFs. *(Note: `Open-Meteo` free tier is **non-commercial only** — upgrade before monetized/real-money commercial launch.)* | **$0** |
| **YouTube Channels** | Selected approved channels (e.g., official sports/press/institution channels) | Channel Atom feed `https://www.youtube.com/feeds/videos.xml?channel_id=UC...` (**15 latest uploads, zero quota**) + **official YouTube IFrame Player** (**zero quota**) | YouTube ToS: **no ad injection or overlays on the player**, **no downloading or caching video/audio files**, preserve YouTube branding and link back to original YouTube URLs. Data API v3 only if playlists/extra metadata needed (`10,000 units/day` general pool; `search.list` capped at `100 calls/day`; audits required for quota increases). | **$0** |
| **X (Twitter) Posts** | Selected approved official handles | Official **X API v2 pay-per-use credits** (old Basic `$200/mo` & Pro `$5,000/mo` plans retired; free tier discontinued for new general accounts) | **Strict X Developer Agreement rules:** **Bans third-party AI/LLM training or fine-tuning on X API data**; requires real-time sync of deletions/suspensions/edits; strict display & attribution compliance linking to `x.com`; bulk scraping strictly forbidden. Confirm with legal before passing X post bodies to an LLM even for summarization. | **Pay-per-use (see below)** |

### X API Official Pay-Per-Use Pricing *(Verified `2026-12-31`)*
- **Read a post:** **`$0.005`** per resource returned *(same resource deduped inside a 24h UTC window)*
- **Read a user profile / followers / DMs:** **`$0.010`** per resource returned
- **Read likes / mutes / blocks:** **`$0.001`** per resource returned
- **Create a post:** `$0.015` (text only) / **`$0.200`** (with URL) — *not needed for read-only V1 ingestion*
- **Cap:** Up to **3 million post reads/month** on pay-per-use (higher requires Enterprise).

**Estimated V1 Monthly X Running Cost (using `since_id` pagination so posts aren't re-fetched):**
| Scenario | Accounts Followed | Est. New Posts / Month | Read Posts Cost | Profile Lookups (~1×/day) | **Est. Monthly Total** |
|---|---|---|---|---|---|
| **Small pilot** | 10 accounts | ~1,500 posts | `$7.50` | `~$3.00` | **`~$10–$12 / mo`** |
| **Standard V1** | 20 accounts | ~6,000 posts | `$30.00` | `~$6.00` | **`~$36–$40 / mo`** |
| **Heavy V1** | 50 accounts | ~30,000 posts | `$150.00` | `~$15.00` | **`~$165 / mo`** |

*(Warning: Without `since_id` cursoring and daily cache dedup, polling loops can multiply read costs quickly. Store a hard monthly budget cap in `ai_usage_ledger` before activating X ingestion.)*

---

## 5. AI Provider Options, Running Costs & No-Key Fallback *(Verified `2026-12-31`)*

**Rule:** `app/ai_pipeline.py` reads API keys strictly from server-side `.env`. **If no key is set (or the monthly cap is hit), the app runs normally** with deterministic clustering, verbatim excerpts, manual EN/FR/RW editing, and manual market linking (`ai_status: unavailable`).

**Assumption for V1 monthly cost estimates:**
Each ingested non-X item triggers ~`1,200` input tokens + ~`500` output tokens (covering headline/excerpt, EN/FR/RW summary draft, topic tags, link suggestions, and occasional borderline cluster check).

| Provider / Model (Paid Tier) | Input / 1M Tokens | Output / 1M Tokens | Batch Discount | **1,500 items/mo** *(~1.8M in / 0.75M out)* | **5,000 items/mo** *(~6M in / 2.5M out)* | Notes for eSokoko |
|---|---|---|---|---|---|---|
| **Anthropic Claude Haiku 5.5** *(≤100K ctx)* | `$0.10` | `$0.50` | 50% off | **`~$0.56 / mo`** | **`~$1.85 / mo`** | Lowest cost + strong structured JSON & cautious editorial tone. *(Note: older Haiku 4.5 is `$1.00/$5.00` → ~$5.55–$18.50/mo.)* |
| **OpenAI GPT-4o mini** | `$0.15` | `$0.60` | 50% off | **`~$0.72 / mo`** | **`~$2.40 / mo`** | Very cheap, predictable JSON schemas, fast latency. |
| **Google Gemini 3.1 / 3.5 Flash-Lite** | `$0.25–$0.30` | `$1.50–$2.50` | 50% off | **`~$1.58–$2.42 / mo`** | **`~$5.25–$8.05 / mo`** | Strong multilingual support including Kinyarwanda/French/English at low cost. |
| **Google Gemini 3.8 Flash** *(std from Jan 1, 2027)* | `$1.50` *(intro `$0.75` thru Dec 31, 2026)* | `$7.50` *(intro `$3.75`)* | 50% off | **`~$8.33 / mo`** *(intro `$4.16`)* | **`~$27.75 / mo`** *(intro `$13.88`)* | Higher quality reasoning for tough trilingual nuance & conflict checks; use selectively if needed. |
| **No AI key (Deterministic fallback)** | `$0` | `$0` | — | **`$0 / mo`** | **`$0 / mo`** | App stays 100% functional using rules + human Control Centre review. |

*(Add a ~25–40% safety buffer for retries, conflict checks, and re-runs; enforce a hard monthly spend limit in `.env` + `ai_usage_ledger`. Exact provider pricing changes frequently — re-verify before activating billing.)*

---

## 6. Realtime, Privacy & Security
- New authenticated `/api/discovery/stream` SSE endpoint using `app/cache.py` pub/sub (`discovery` channel) to push published clusters, Watch updates, and revised observations.
- Reuse `push_outbox` / `pywebpush` for opt-in alerts on followed entities and watched market updates (never push-spamming trading prompts).
- Privacy (**Rwanda Law 058/2021**): reading/following/watch profiles stay private by default; phone/NID PII stays strictly restricted to `users_pii` roles.

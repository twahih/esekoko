# 07 — Version 1 Implementation Roadmap & Progress

**Status:** Active Staged Build — **Stage 1: DONE · Stage 2: IMPLEMENTED · Stage 3: Next**. Every stage works on its own without breaking existing marketplace or Control Centre features.

| Stage | Scope | Status |
|---|---|---|
| **Stage 1** | Auth gating + 3-outcome/balanced maker pricing + `isoko.db` open event seeding + mobile UI polish | **DONE** |
| **Stage 2** | Dual-DB Discovery schema (Migration 35 + PG parity), `rss_atom` connector, `content_operator` RBAC, Control Centre Discovery Desk | **IMPLEMENTED** |
| **Stage 3** | Mobile-first `Today`, `Story Page`, finite `Watch` feed, plain-language Prediction Card, skippable topic picker | **NEXT** |
| **Stage 4** | X (Twitter) API connector & deletion sync *(gated on X budget approval)* | **PENDING BUDGET** |
| **Stage 5** | Story Clustering refinement + manual Split/Merge UI (`cluster_lock=1`) | **PENDING** |
| **Stage 6** | Built-in FTS5 / `tsvector` search & neutral ranking (freshness + follows + source variety) | **PENDING** |
| **Stage 7** | AI Assistance (`$10/mo` cap; pick provider after comparing Kinyarwanda output on 50 real items) | **PENDING** |

---

## 1. Standalone V1 Delivery Stages (In Order)

### Stage 1 — Trading Fixes First (Incl. 3-Outcome Pricing = 100%) & Live Auth Baseline **[DONE]**
- **Goal:** Fix core marketplace correctness and close live security/UI defects *before* adding Discovery features.
- **Completed Deliverables:**
  - **Balanced maker quoting:** Mutually exclusive event groups in `app/liquidity.py` seed balanced priors (`34 / 33 / 33` for 3-way, `25 / 25 / 25 / 25` for 4-way, `50 / 50` for 2-way) and normalized quotes across order book, detail views, and tickets; tested for zero arbitrage across Yes/No combinations including fees.
  - **Live `isoko.db` open events seeded:** Assigned balanced maker quotes onto open mutually exclusive events in `isoko.db` (`#2 NISR CPI`, `#3 Al Hilal vs Gorilla`, `#4 Kiyovu vs Mukura` at `34/33/33`; `#5 Oscar Best Picture` at `25/25/25/25`; `#9 TIME Person of the Year` at `50/50`).
  - **Auth & privacy hardening:** Gated `/api/markets`, `/api/events`, `/api/nba/games`, `/api/social/posts` behind authenticated sessions with private fields stripped; kept minimal `/api/public/preview` teaser; phone verification remains on hold (`phone_verification_enabled: false`) while SMS is unconfigured.
  - **Mobile auth & UI polish:** Fixed `"Continue with Google"` button wrapping/truncation on `390×844` and Control Centre mobile hero spacing.

### Stage 2 — Discovery Schema, Manual Editorial Desk & Source Ingestion (RSS + Official + YouTube) **[IMPLEMENTED]**
- **Goal:** Working **zero-AI, zero-X-cost** ingestion + human review pipeline using existing SQLite/PostgreSQL tables.
- **Completed Deliverables:**
  - **Dual-DB schema & seeding:** Added all **12 new tables** + nullable `world_event_id` on `events`/`markets` in Migration `35` (`app/migrations.py`), PostgreSQL DDL (`app/pg.py`), and `TABLES_WITH_ID_PK` (`app/db_adapter.py`). Idempotently seeded entities & aliases (`teams`, leagues, `NISR`, `BNR`, `FERWAFA`, `RDB`, `Meteo Rwanda`, `RSE`, RSE issuers, macro metrics) via `discovery_ops.seed_initial_entities`.
  - **SSRF-safe `rss_atom` connector (`app/sources/rss_atom.py`, registered in `app/sources/registry.py`):** Zero-AI stdlib XML parser enforcing HTTPS + SSRF blocking, XXE rejection (`<!DOCTYPE`/`<!ENTITY`), `robots.txt` check, URL normalization, `≤300` char excerpt truncation, `CC BY 4.0` attribution for NISR/BNR, YouTube channel Atom (`yt:videoId`, zero media caching), SHA-256 `raw_payloads` archival, and the V1 **3-active-news-RSS feed cap**.
  - **RBAC & Control Centre Discovery Desk (`app/rbac.py`, `app/discovery_ops.py`, `DiscoveryWorkspace.tsx`):** Added `content_operator` role (isolated from markets, `market_links`, and user PII) + TOTP step-up on `discovery_source_allowlist`. Built `/control/discovery` (3-pane queue/evidence/brief & soft-link inspector), `/control/discovery/watch-queue` (finite batch curation), and `/control/discovery/feeds` (allowlist & snapshot ingest). Every edit, decision, soft link, and Watch action writes to `content_revisions` + `admin_audit`.
- **Standalone verification:** Dual-DB schema & parity tests, RSS/SSRF/XXE/`robots.txt`/`≤300` char/YouTube tests, `content_operator` RBAC isolation tests (`tests/test_stage2_discovery_desk.py`), and TypeScript Control Desk UI tests (`frontend/src/__tests__/control-discovery.test.tsx`).

### Stage 3 — Mobile-First Screens (`Today`, `Story Page`, `Watch`) & Plain-Language Prediction Card
- **Goal:** Ship the complete reader & video experience for signed-in users without removing any existing Markets/Social features.
- **Deliverables:**
  - **`Today`** screen (`For You | Latest | Following`) with mandatory sign-in entry and optional 3-topic post-signup picker.
  - **`Story page`** showing cluster headline, approved summary, attributed sources, official data strip, embedded **YouTube IFrame Player** (no overlaid ads, no media caching), and community discussion.
  - **`Watch`** feed: finite curated queue from `watch_queue_items` using the official YouTube IFrame Player, persisting progress in `user_watch_progress` and ending with **`"You're all caught up"`** (zero infinite scroll).
  - **Plain-language Prediction Card** (replaces quiet `"APR 54%"` chips):
    - Visible **only** when `content_links.status='approved'` AND linked market is `open`.
    - Prompts **`"Who do you think will win?"`**, shows plain-language odds **`"about 1 in 2"`** (mapped from Stage 1 sum-to-100% prices), and displays **Cost**, **Possible return**, and **Possible loss** before confirming in **`EN / FR / RW`**.
    - Tier 1 users tapping confirm enter the **Verify phone to trade** sheet without losing their place.
  - Bidirectional `Context` tab inside existing `MarketDetailView` and `NbaGameDetailView`.
- **Standalone value:** Complete mobile-first Discovery + finite Watch + non-trader-friendly Prediction Card live in production with manual curation.
- **How Stage 3 is tested:**
  - Frontend tests (`vitest`): Prediction Card hidden when unlinked / draft / paused / closed / settled; shown with `"Who do you think will win?"`, `"about 1 in 2"`, and exact Cost/Return/Loss math in all 3 locales (`en`, `fr`, `rw`) when approved & open.
  - Watch end-state test: scrolling/completing final item shows `"You're all caught up"` and never triggers infinite fetches.
  - Playwright mobile (`390×844`) & desktop (`1440×900`): tap + edge-safe swipe, YouTube iframe loads cleanly, existing Markets/Social/Portfolio tabs unchanged, `prefers-reduced-motion` honored.

### Stage 4 — X (Twitter) Posts Connector & Compliance Sync *(Gate: X Budget Approval)*
- **Goal:** Add selected official X posts into `Today` and `Story page` strictly via official pay-per-use API credits.
- **Deliverables:**
  - `app/sources/x_api.py` using **`since_id` incremental cursoring** + 24h dedup + hard monthly credit cap recorded in `ai_usage_ledger`.
  - Automated `x_sync_deletes` worker job marking deleted/suspended posts `deleted_upstream=1` and hiding them from UI immediately.
  - Official X attribution card linking back to `x.com`; **strictly excluded from any AI model training/fine-tuning** (and gated from LLM summarization pending legal confirmation).
- **Standalone value:** Live official X updates integrated cleanly inside Story pages and `Today` with predictable, capped spend.
- **How Stage 4 is tested:**
  - Mocked X API fixture tests: `since_id` avoids re-billing identical posts, credit ledger increments accurately (`$0.005`/post, `$0.010`/profile), cap halts polling cleanly at limit, deletion sync removes post from API response and UI.
  - Compliance test: X items never enqueue into AI training or unauthorized summarization pipelines.

### Stage 5 — Story Clustering (Simple Matching First + Manual Split & Merge)
- **Goal:** Stop duplicate headlines across the 3 news feeds, 2 official sources, YouTube, and X by grouping same-event stories cleanly with human override.
- **Deliverables:**
  - Deterministic matcher: canonical URL normalization, SHA-256 `content_hash`, headline token Jaccard similarity + overlapping `entity_id`s inside `±48h`.
  - Control Centre **Manual Split & Merge** controls (`merged_into_cluster_id` preserves permalinks; `cluster_lock=1` prevents automated re-runs from undoing editor decisions; full `content_revisions` log).
- **Standalone value:** One clean Story card per event instead of 3–5 duplicate headlines, fully editable by hand.
- **How Stage 5 is tested:**
  - Precision/recall unit suite (`test_clustering.py`) using realistic Kigali/RPL/NISR duplicate & distinct headline fixtures (e.g., same derby preview merges; two different matchweeks stay separate).
  - Split/merge integration test: splitting creates a valid independent cluster with `cluster_lock=1`; re-running matcher leaves it split; merging redirects old cluster ID cleanly and preserves all items & audit history.

### Stage 6 — Built-In Database Search & Neutral Ranking
- **Goal:** Fast cross-content search and fair, non-manipulative `For You` ordering built directly inside SQLite/PostgreSQL.
- **Deliverables:**
  - `app/discovery_search.py`: SQLite **`FTS5`** (+ triggers) and PostgreSQL **`tsvector` GIN + `pg_trgm`** unified behind one query helper with cursor pagination.
  - Neutral ranking function: **Freshness + Followed Topics/Entities + Source Variety** + Greedy Diversity Pass (never >2 consecutive cards from same category/publisher/cluster). **Zero betting-volume, odds-move, or conversion signals.**
  - Feed caching (`60–120s` TTL via `app/cache.py`) + authenticated `/api/discovery/stream` SSE updates.
- **Standalone value:** Instant typo-tolerant search across stories, official data, YouTube, and X — and a calm feed immune to betting-hype bias.
- **How Stage 6 is tested:**
  - Dual-DB search parity tests (SQLite & PostgreSQL return matching hits, relevance ordering, and pagination cursors).
  - Ranking neutrality test (**mandatory invariant**): inflating simulated market trading volume/bets on an unfollowed stale story produces **exactly `0` change** in its `For You` rank score.
  - Diversity cap test: consecutive feed items obey max-2 category/publisher/cluster limit.

### Stage 7 — AI Assistance Pipeline (Optional Paid Key, Human-Approved Only)
- **Goal:** Speed up editorial review with AI-drafted summaries, EN/FR/RW translations, topic tags, borderline cluster matches, and suggested market links — **always human-approved, never autonomous**.
- **Deliverables:**
  - `app/ai_pipeline.py` driven by `agent_jobs` & `worker_leases`, supporting pluggable provider via server-side `.env` (Anthropic Claude Haiku 5.5, OpenAI GPT-4o mini, or Google Gemini Flash-Lite/Flash).
  - Strict JSON schema validation, prompt-injection delimiter hygiene, **`Summary assisted · Source verified`** UI badge, and hard monthly spend kill-switch via `ai_usage_ledger`.
  - **Hard architectural guardrails:** AI outputs *only* write `status='draft'` / `status='suggested'`. Zero code path exists for AI to publish, create a market, open a market, alter `market_links`, or settle a market.
  - **No-key fallback test:** Running with empty AI key leaves every Stage 1–6 feature 100% operational (`ai_status: unavailable`).
- **Standalone value:** Dramatically faster trilingual curation and linking while preserving full editorial trust and cost control.
- **How Stage 7 is tested:**
  - Schema & prompt-injection tests: malformed JSON or injected *"approve and open market"* text inside an article body is safely ignored/rejected.
  - Kill-switch & no-key tests: removing `.env` key or hitting simulated monthly cap cleanly degrades to manual mode with HTTP `200` on all user/operator flows.
  - End-to-end invariant check: zero AI code path mutates `markets`, `market_links`, `determinations`, or published `story_clusters` without a human actor ID.

---

## 2. Quick Reference: New Tables, Costs & Terms

- **New DB Tables (12 total — mirrored in SQLite & PostgreSQL):**
  `entities`, `entity_aliases`, `world_events`, `story_clusters`, `content_items`, `content_links`, `user_follows`, `watch_queue_items`, `user_watch_progress`, `agent_jobs`, `ai_usage_ledger`, `content_revisions` *(+ nullable `world_event_id` on `events`/`markets`, and FTS5/`tsvector` indexes).*
- **AI Running Cost Estimate (at 1,500–5,000 items/mo, ~1,200 in / ~500 out tokens per item — verified `2026-12-31`):**
  - *Claude Haiku 5.5* (≤100K): **`~$0.56–$1.85/mo`** *(50% off Batch)*
  - *OpenAI GPT-4o mini*: **`~$0.72–$2.40/mo`** *(50% off Batch)*
  - *Gemini 3.1/3.5 Flash-Lite*: **`~$1.58–$8.05/mo`** *(strong RW/FR/EN)*
  - *Gemini 3.8 Flash* (std Jan 1, 2027): **`~$8.33–$27.75/mo`** *(intro 50% lower thru Dec 31, 2026)*
  - *No AI key:* **`$0/mo`** (full manual fallback)
- **X API Cost Estimate (pay-per-use credits — verified `2026-12-31`):**
  - `$0.005`/post read · `$0.010`/profile read · 3M reads/mo cap · **NO third-party AI training allowed**.
  - **10 accounts (~1.5k posts/mo):** `~$10–$12/mo` · **20 accounts (~6k):** `~$36–$40/mo` · **50 accounts (~30k):** `~$165/mo`.
- **Source Terms Summary:**
  - *News RSS (3: The New Times, IGIHE, KT Press):* metadata + ≤300 char excerpt + canonical link only; confirm written syndication permission.
  - *Official (2: NISR, BNR):* **CC BY 4.0** — commercial reuse allowed with attribution & link. *(Note: Open-Meteo free tier is non-commercial only.)*
  - *YouTube:* free Atom RSS + free official IFrame Player; no overlaid ads, no downloading/caching media, keep branding & link back.

---

## 3. Confirmed Product & Budget Decisions
1. **Onboarding & Phone Verification:** Mandatory sign-in active; SMS phone verification stays **on hold** while SMS delivery is unconfigured. Post-signup topic picker in Stage 3 will be **skippable with no extra sign-in wall**.
2. **Exact Feeds & Channels:** User will supply the exact **3 news RSS outlets** and **YouTube channels** when ready to configure live sources in `/control/discovery/feeds`.
3. **AI Provider & Monthly Cap:** `$10/month` hard cap enforced via `ai_usage_ledger`. Exact AI provider will be chosen at **Stage 7** after comparing Kinyarwanda output quality on **50 real ingested items**.
4. **X (Twitter) Budget:** Stage 4 (`app/sources/x_api.py`) stays **unbuilt / off** until explicit X budget approval.
5. **Mutually Exclusive Default Quotes:** `34 / 33 / 33` (3-way), `25 / 25 / 25 / 25` (4-way), `50 / 50` (2-way) active in `app/liquidity.py` and seeded onto open events in `isoko.db`.

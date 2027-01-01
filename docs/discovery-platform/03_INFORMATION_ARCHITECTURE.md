# 03 — Information Architecture

The core principle (modeled after Google News, Apple News, and Bloomberg event-centric systems): **never store articles, official stats, discussions, and markets as unrelated silos. Connect everything through canonical Entities and World Events.**

---

## 1. Entity & Relationship Graph

```
                         ┌───────────────────┐
                         │     CATEGORY      │  (Existing 7 categories)
                         └─────────┬─────────┘
                                   │
                         ┌─────────▼─────────┐
                         │  ENTITY / TOPIC   │  (Team, League, Company,
                         │  (`entities` +    │   Institution, Person, Place,
                         │  `entity_aliases`)│   Festival, Metric)
                         └─────────┬─────────┘
                                   │ M:N (role: subject, host, issuer, metric)
                         ┌─────────▼─────────┐
          ┌─────────────►│    WORLD EVENT    │◄─────────────┐
          │              │ (`world_events` — │              │
          │              │ canonical anchor) │              │
          │              └─────────┬─────────┘              │
          │                        │                        │
  ┌───────┴────────┐      ┌────────▼────────┐      ┌────────▼────────┐
  │ STORY CLUSTER  │      │  MARKET GROUP   │      │   OBSERVATION   │
  │ (`story_       │      │ (Existing       │      │ (Official data  │
  │  clusters`)    │      │  `events` row)  │      │  first/revised) │
  └───────┬────────┘      └────────┬────────┘      └────────┬────────┘
          │                        │                        │
  ┌───────▼────────┐      ┌────────▼────────┐               │
  │ CONTENT ITEMS  │      │     MARKETS     ├───────────────┘
  │ (`content_     │      │  & CONTRACTS    │  (Existing `market_links`
  │  items`)       │      │ (Binary Yes/No) │   for settlement rules)
  └───────┬────────┘      └────────┬────────┘
          │                        │
          └───────► ┌──────────────▼──────────────┐
                    │   SOURCE & RAW PROVENANCE   │
                    │ (`data_sources`, SHA-256    │
                    │  `raw_payloads`, evidence)  │
                    └─────────────────────────────┘
```

### Why Separate `world_events` from Existing `events`?
- **Existing `events`** rows represent tradable **market groups** (e.g., `mutually_exclusive=1` settlement sets). Existing trading, API, and UI code assumes every row in `events` is a market container.
- **Proposed `world_events`** represent **real-world occurrences** that may exist *even with zero markets attached* (e.g., a breaking tech announcement, a festival, a BNR briefing).
- Adding a nullable `world_event_id` column to existing `events`, `markets`, and `story_clusters` keeps the trading engine 100% untouched while unifying Discovery and Markets around one canonical event identity.

---

## 2. Two Distinct Relationship Layers

| **Layer** | **Table** | **Purpose** | **Who Can Modify** |
|---|---|---|---|
| **Discovery / Context Links** | `content_links` (**Proposed**) | Soft editorial links connecting stories, clusters, videos, X posts, and observations to entities, world events, and markets. **Only `status = 'approved'` links to `open` markets surface the Prediction Card.** | AI can *suggest* (`status='suggested'`); human (`content_operator` / admin) approves before anything displays. |
| **Settlement / Financial Links** | `market_links` (**Existing**) | Hard links tying a market to an official `series_code`, `game_id`, `comparison`, and `outcome` threshold used for rule evaluation. | **Strictly protected** by existing RBAC (`market_write` / `sources_config`) and audit logs. AI agents may **never** create, open, modify, or settle markets. |

### Supported Content Types in `content_items` (`item_type`)
1. `article` — attributed short excerpt (≤300 chars) + canonical link from up to **3 approved news RSS feeds**.
2. `official_data` — structured release digest linking to immutable `observations` from **2 approved official sources** (*NISR*, *BNR*).
3. `youtube_video` — metadata + `youtube_video_id` + `channel_id` from selected approved YouTube channels (rendered solely via **official YouTube IFrame Player**; no cached media files).
4. `x_post` — post ID, author handle, timestamp, deletion-sync status, and official display link back to `x.com` (subject to X API pay-per-use cost & **strict ban on LLM training/fine-tuning**).

---

## 3. Worked Examples (Zero Duplication)

### Example A: Football Match (*APR FC vs Rayon Sports*)
- **Entities:** `APR FC` (`team`), `Rayon Sports` (`team`), `Rwanda Premier League` (`league`).
- **World Event:** `APR FC vs Rayon Sports — Matchweek 16` (`external_ref: rpl:{fixture_id}`).
- **Content attached via `story_clusters` / `content_items`:**
  - *Cluster:* "Derby preview & team news" aggregating attributed news items (≤3 RSS sources) + an approved **YouTube press conference clip** (`youtube_video`) + an approved **club X announcement** (`x_post`) into **one Story page**.
  - Editors can **split** an off-topic item into a new cluster or **merge** duplicate clusters manually in the Control Centre (`cluster_actions` + `content_revisions`).
- **Official data:** Fixture status, scoreline, and standings from `rpl_official` / `sportscore` (`observations` + `games`).
- **Markets:** Existing 3-way match `events` group (`APR Win`, `Draw`, `Rayon Win` — **fixed in Stage 1 so probabilities sum to 100%**) linked via `world_event_id`.
- **Prediction Card:** Appears on the Story page **only** because `content_links.status='approved'` AND market `status='open'`. Shows **`"Who do you think will win?"`**, **`"about 1 in 2"`** plain-language odds, and **Cost / Possible return / Possible loss** in `EN / FR / RW` before confirming.
- **Discussion:** Existing `social_posts` scoped to that `event_id` / `market_id`.

### Example B: Macro Release (*NISR Urban CPI YoY*)
- **Entities:** `NISR` (`institution`), `Rwanda CPI` (`metric`).
- **World Event:** `NISR Consumer Price Index — Dec 2026 Release`.
- **Official data:** `observations` row with `release_type='first_published'` (immutable) and separate `'revised'` vintage if updated later. Attributed to NISR under **CC BY 4.0**.
- **Content attached:** Official press release link + attributed economic brief + optional YouTube briefing clip in `Watch`.
- **Markets:** Threshold markets linked via approved `content_links` show the Prediction Card only while open.

### Example C: User Account, Watch Progress & Verification Domain
- **User (`users`):** Mandatory identity for all app access.
  - **Discovery tier:** authenticated session + `user_follows` (`entity`, `category`, `world_event`, `user`) + `social_saves` + **`user_watch_progress`** (tracks completed items in the finite `Watch` queue).
  - **Markets tier:** `phone` linked + `phone_verified=1` + required `kyc_status` gate → unlocks `payments`, `orders`, `positions`, `watchlist`, and `price_alerts`.

---

## 4. Update Propagation Rules

1. **New article / official release / YouTube upload / X post ingested** → raw payload archived (`raw_payloads`, respecting X deletion-sync & YouTube no-media-cache rules) → deduplicated & assigned to a `story_cluster` using simple deterministic matching (canonical URL, hash, title tokens, overlapping entities, ±48h window).
2. **Optional AI suggestion (only when API key configured)** → drafts trilingual summaries, topic tags, borderline cluster joins, and suggested `content_links` (`status='suggested'`). **Never auto-publishes; never processes X posts for model training.**
3. **Human reviews & approves (or splits/merges cluster)** → cluster moves to `published` (and selected YouTube items can be added to `watch_queue_items`) → invalidates feed cache → emits event on `/api/discovery/stream` SSE → appears inside **`Today`**, **`Story page`**, **`Watch`**, and linked Market Detail `Context` panel.
4. **Source revision, X deletion, or retraction** → preserves `first_published` history (except **mandatory deletion sync** on deleted/suspended X posts), appends `content_revisions` entry, updates card badge (`Updated` / `Retracted`), and alerts reviewers if linked markets are open or in dispute.

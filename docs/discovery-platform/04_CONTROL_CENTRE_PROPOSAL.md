# 04 — Control Centre & AI-Assisted Back-Office Proposal

Inspired by **Associated Press, Reuters, and BBC newsroom AI governance**, the core principle is: **AI is an intake, structuring, and verification assistant — never an autonomous publisher of unverified news or settlement truth.**

---

## 1. Eight-Stage Administrative Pipeline

```
[1. Discover] → [2. Collect] → [3. Process] → [4. Validate] → [5. Review] → [6. Link] → [7. Publish] → [8. Monitor]
  (Auto/Poll)    (Auto/SSRF)    (AI Assist)    (Rules+AI)     (Human Gate)  (AI+Human)  (Human/Gate)  (Auto+Alerts)
```

| Stage | Automated / Agent Can Do | Requires Human Approval | Never Allowed Without Authorized Admin |
|---|---|---|---|
| **1. Discover** | Poll up to **3 approved news RSS feeds**, **2 official sources**, selected **YouTube channel Atom feeds** (`feeds/videos.xml`), and **X accounts** (only once X budget is approved). | Adding any new source domain, YouTube channel, or X handle to the allowlist. | Scraping non-allowlisted domains, ignoring `robots.txt` / TLS rules, or scraping X outside the official API. |
| **2. Collect** | Fetch via SSRF-safe `connectors.fetch_safe`, archive raw bytes + SHA-256 in `raw_payloads` (**no YouTube video file caching; X deletion sync mandatory**), log HTTP status & timestamps. | Manual upload/re-fetch for TLS-problem or PDF-only portals (e.g., RDB). | Storing API keys in plaintext, disabling TLS verification, or hoarding/redistributing deleted X posts. |
| **3. Process** | Strip boilerplate HTML, extract headline/date/author/language/media IDs. **When AI key is configured:** draft trilingual summaries (`en / fr / rw`), topics, and tags. **Without AI key:** deterministic extraction + verbatim excerpts only. | Editing wording/tone on summaries & translations before publishing. | Publishing raw LLM prose, feeding X content to LLM training/fine-tuning, or fabricating facts/quotes. |
| **4. Validate** | Canonical URL dedup, `content_hash`, **simple deterministic matching** (title tokens, normalized URL, overlapping entities, ±48h window) + optional AI borderline check, conflict detection, `is_test_data` tagging. | Adjudicating conflicting claims; **manually splitting or merging story clusters**. | Overwriting or deleting `first_published` observation vintages. |
| **5. Review** | Calculate confidence scores, attach exact source-quote excerpts, route items into urgency queues (`Conflicts`, `AI Suggestions`, `Watch Candidates`, `Needs Review`, `Ready`). | **Mandatory human sign-off** before *anything* is published, translated live, or linked. | Auto-publishing any AI-drafted summary, translation, news cluster, or X post without approval. |
| **6. Link** | Suggest Entity matches, World Event cluster joins, and existing Market context links (`content_links` with `status='suggested'`). | Approving/rejecting soft `content_links` (**only approved links to open markets render the Prediction Card**). | **AI never creates, opens, modifies, or settles a market** or touches `market_links`. |
| **7. Publish** | Publish pre-approved Tier-1 official data cards (e.g., `NISR` / `BNR` CC BY 4.0) *only* when the source's explicit `source_automation_gates` flag is enabled. | Publishing editorial clusters, **Watch feed** YouTube selections, X posts, and AI-assisted items. | Auto-settling or proposing 2-admin determinations without human verification. |
| **8. Monitor** | Monitor source health, dead links, YouTube embed availability, **X deletion/edit sync**, **AI spend meter & hard monthly cap kill-switch**, schema drift, and retractions. | Issuing corrections, retractions, or disabling degraded sources permanently. | Editing or deleting append-only `admin_audit` / `content_revisions` / `ai_usage_ledger` logs. |

---

## 2. RBAC Extensions (**Implemented in Stage 2 — `app/rbac.py`**)

New capabilities preserve strict separation between Discovery curation and market settlement / user PII:
- **Implemented Role:** `content_operator` (Editorial Operator)
  - `discovery_read`: view intake queue, evidence provenance, clusters, entities, Watch queue, and revision history.
  - `discovery_review`: approve/reject/hold/retract `story_clusters`, edit trilingual briefs (`en / fr / rw`), approve soft `content_links`, curate `watch_queue_items`, and trigger ingestion on allowlisted feeds.
  - `discovery_escalate`: send a *Market Opportunity* note into `suggestions` for `market_creator` evaluation.
  - **Strictly denied:** Cannot create/open/modify/settle markets, cannot touch `market_links`, cannot access user PII (`users_pii`), and cannot add/modify allowlisted feeds.
- **Step-up TOTP required (`STEP_UP_ACTIONS`):** Adding allowlisted Discovery feeds (`discovery_source_allowlist`, restricted to `owner`, `platform_admin`, `system_operator`).

---

## 3. Control Centre Workspace: `Discovery Desk` (**Implemented in Stage 2**)

Built inside `frontend/src/control/components/DiscoveryWorkspace.tsx` at `/control/discovery`, `/control/discovery/watch-queue`, and `/control/discovery/feeds`:

### 3-Pane Split Inspector (`/control/discovery`)
1. **Left Pane — Queue:** Filter buckets (`Needs Review`, `Conflicts`, `Watch Candidates`, `Approved`, `Retracted`, `Rejected`), item format filter, category filter, and search. Displays format, publisher, language, CAT timestamp, source count, soft link count, and Watch status.
2. **Center Pane — Evidence & Provenance:** Verbatim excerpt (`≤300` chars), canonical outbound URL, attribution (`CC BY 4.0` / publisher attribution), YouTube thumbnail preview (zero media caching), SHA-256 archived digest reference (`raw_payloads`), and **`Add to Watch Queue`** toggle for YouTube clips.
3. **Right Pane — Summary, Soft Links & Actions:**
   - Editable trilingual titles & summaries (`EN / FR / RW`) with **`Revert to verbatim excerpt`**.
   - Soft Links manager (`content_links` — tagged: *"Prediction Card shows only while approved & market is open"*), **`Approve link`** / **`Reject`**, and quick-add entity/market linking.
   - Actions: **`Approve & Publish`**, **`Hold`**, **`Reject`**, **`Retract`**, and **`Escalate Market Opportunity`** modal (`suggestions`).
   - Immutable **`content_revisions`** history list. *(Manual Cluster **Split & Merge** controls arrive in Stage 5.)*

### Watch Queue & Allowlisted Feeds
- **`/control/discovery/watch-queue`:** Finite curated YouTube queue ordered by CAT batch date with explicit **`"You're all caught up"`** finite-batch end state preview.
- **`/control/discovery/feeds`:** Manage allowlisted `rss_atom` feeds (enforcing the 3-active-news-RSS V1 cap, HTTPS + SSRF + XXE + `robots.txt` guards, TOTP step-up on new sources, and XML snapshot preview ingest).
- **AI & X Posture Strip:** Displays **`AI off — manual review active`**, `$0.00 / $10.00` monthly spend meter, `X API: Awaiting budget approval (Stage 4)`, and active News RSS cap count.

# eSokoko — Discovery & Information Platform

**Status:** Version 1 Active Build — **Stage 1 Done · Stage 2 Implemented** (Dual-DB Schema, RSS/Official/YouTube Ingestion & Control Centre Discovery Desk)  
**Scope:** Unified **Discovery + Prediction Market** platform delivered in **standalone, independently working stages**. Version 1 includes **trading fixes first (Stage 1 — Done)**, **Discovery schema, RSS/Official/YouTube ingestion & manual Editorial Desk (Stage 2 — Implemented)**, **AI assistance** (Stage 7 — with `$10/mo` cap & no-key fallback), **story clustering** (Stage 5 — with manual split/merge), **built-in DB search & neutral ranking** (Stage 6), and mobile-first **Today**, **Story page**, and **finite Watch feed** screens (Stage 3) — preserving all existing features, Control Centre workflows, dual SQLite/PostgreSQL support, and brand identity.

---

## Core Product Correction & Confirmed V1 Decisions

1. **Mandatory Sign-Up / Sign-In for Everyone (Implemented in Stage 1):**  
   Every visitor signs up or signs in before accessing **Discover** or **Markets** data (`/api/markets`, `/api/events`, `/api/nba/games`, and `/api/social/posts` enforce authenticated sessions; signed-out visitors only see the minimal `/api/public/preview` landing teaser).
2. **Phone Verification on Hold Until SMS Is Live (Confirmed):**  
   While live `/api/health` reports `sms_mode: "unconfigured"` and `phone_verification_enabled: false`, users are **not** blocked on SMS OTP verification; first-time Markets phone-verification & KYC gates remain cleanly decoupled for activation when SMS delivery is provisioned.
3. **Other Confirmed Later-Stage Choices:**
   - **Topic picker:** Optional / skippable post-signup topic picker with no extra sign-in wall (Stage 3).
   - **Exact feeds & channels:** User will supply the exact **3 news RSS feeds** and selected **YouTube channels** when ready to wire live publishers.
   - **AI provider & cap:** AI remains **off** (`$0.00 / $10.00` monthly cap) until Stage 7, when the provider is chosen after comparing Kinyarwanda output on **50 real items** under a **`$10/month` hard cap**.
   - **X API:** Strictly deferred to **Stage 4** pending explicit budget approval.

---

## Status Legend

Throughout these documents, every capability is labeled accurately:
- **Existing / Implemented** — verified present and tested in the repository (Stages 1–2).
- **Proposed** — scheduled for upcoming standalone stages (Stages 3–7).
- **Missing** — gap not yet built.

---

## Document Index

| # | Document | Focus |
|---|---|---|
| `01` | [`01_CURRENT_STATE_ASSESSMENT.md`](./01_CURRENT_STATE_ASSESSMENT.md) | Codebase & live audit: reusable foundations, 3-outcome 150% pricing root cause, data sources, auth state, and gaps. |
| `02` | [`02_PRODUCT_VISION_AND_UX.md`](./02_PRODUCT_VISION_AND_UX.md) | Mobile-first **Today**, **Story page**, **finite Watch feed**, plain-language **Prediction Card** (`"Who do you think will win?"`, `"about 1 in 2"`), mandatory auth & Markets phone verification. |
| `03` | [`03_INFORMATION_ARCHITECTURE.md`](./03_INFORMATION_ARCHITECTURE.md) | Event-centric graph covering articles, official data, **YouTube videos**, **X posts**, Watch items, clusters (split/merge), and soft vs. settlement links. |
| `04` | [`04_CONTROL_CENTRE_PROPOSAL.md`](./04_CONTROL_CENTRE_PROPOSAL.md) | 8-stage ingestion & AI-assisted editorial workflow, manual cluster split/merge, Watch curation, AI budget kill-switch, RBAC, Discovery Desk. |
| `05` | [`05_BACKEND_ARCHITECTURE.md`](./05_BACKEND_ARCHITECTURE.md) | Dual SQLite/PostgreSQL new tables, **verified source terms & X API costs**, **AI provider options & running costs**, neutral ranking (freshness + follows + source variety), YouTube/X/RSS connectors. |
| `06` | [`06_VISUAL_AND_INTERACTION_DIRECTION.md`](./06_VISUAL_AND_INTERACTION_DIRECTION.md) | Mobile wireframes (**Today**, **Story page**, **Watch feed** ending screen, **Prediction Card** EN/FR/RW pre-confirm breakdown), desktop layout, visual rules. |
| `07` | [`07_IMPLEMENTATION_ROADMAP.md`](./07_IMPLEMENTATION_ROADMAP.md) | **Revised V1 staged plan** (Stage 1 trading fixes → Stage 7 end-to-end hardening), new tables summary, AI & X costs, source terms, and **test gate for every stage**. |

---

## Live Verification Proof (`screenshots/`)

Verified against the running dev server (`http://127.0.0.1:3000`, `/api/health`, SQLite `isoko.db`, and headless Chromium at `1440×900` desktop & `390×844` mobile) without modifying app code or creating test accounts:

| Screenshot | Viewport / Theme | What It Proves |
|---|---|---|
| [`screenshots/desktop-home.png`](./screenshots/desktop-home.png) | `1440×900` Dark | Existing split-screen auth gate, 3 live market preview rows, and disabled Google OAuth pill. |
| [`screenshots/desktop-home-light.png`](./screenshots/desktop-home-light.png) | `1440×900` Light | Crisp white light-mode parity of the existing auth gate and brand tokens. |
| [`screenshots/mobile-home.png`](./screenshots/mobile-home.png) | `390×844` Dark | Mobile auth gate (also surfaces real truncation on `Continue with Go...` + wrapped `COMING SOON`). |
| [`screenshots/desktop-control-login.png`](./screenshots/desktop-control-login.png) | `1440×900` Light/Dark | Existing `esekoko \| CONTROL` split login requiring phone, password, and 2FA TOTP code. |
| [`screenshots/mobile-control-login.png`](./screenshots/mobile-control-login.png) | `390×844` Light/Dark | Mobile Control Centre login (also shows hero banner pushing 2FA input & submit below the fold). |

*(Authenticated marketplace and Control Centre inner screens were verified from source code and automated tests — we intentionally did not create fake users or mutate `isoko.db` during this research audit.)*

---

## Guardrails

- Do **not** remove existing features, markets, Control Centre workflows, or dual SQLite/PostgreSQL support.
- Do **not** introduce microservices, Kafka, or vector DB clusters for V1.
- **AI safety:** AI may *only* suggest summaries, translations, topics, borderline cluster matches, and market links. A human must approve before anything is published or linked. AI **never** creates, opens, or settles a market. The app **must still work** without an AI API key.
- **Neutral ranking:** Rank strictly by **freshness**, **followed topics/entities**, and **source variety** — **never** by betting volume, odds moves, or what makes people bet more.
- **Prediction card discipline:** Show the plain-language prediction card (`"Who do you think will win?"`, `"about 1 in 2"`, cost / possible return / loss before confirming in EN/FR/RW) **only** when an **approved** link to an **open** market exists.
- **Copyright & platform terms:** Do not republish full copyrighted third-party news articles; store metadata, short attributed excerpts (≤300 chars), and canonical links. Use YouTube's official IFrame Player without overlaying ads or caching video files. Comply with X's pay-per-use API pricing, display/deletion rules, and ban on third-party AI training/fine-tuning on X data.
- **No infinite scroll on Watch:** The **Watch** feed is a finite curated queue that ends with a clear *"You're all caught up"* state.
- Do **not** enable `ISOKO_MODE=real` until licensing, tax, identity verification, SMS OTP, AML, and security prerequisites listed in `README.md` are met.

# 02 — Product Vision & UX Proposal

## 1. Core Positioning

**eSokoko is one account, one platform, and two closely connected lenses on the real world:**
- **Discover:** Understand what is happening — verified updates, attributed stories, official data releases, timelines, and community discussion across Rwanda and global topics. No deposits or trading required to get daily value.
- **Markets:** Explore crowd probabilities, order books, and tradable binary contracts anchored to the exact same real-world events.

Design inspiration combines the **editorial calm of Apple News**, the **event clustering of Google News**, the **structured data discipline of Bloomberg**, and the **probability-as-context integration of Kalshi/Polymarket** — tailored to Rwanda's trilingual (`EN / FR / RW`) mobile-first audience.

---

## 2. Account Access & Progressive Verification Flow (**Updated Requirement**)

Everybody must **sign up or sign in** to use eSokoko — anonymous browsing of `/api/markets`, `/api/events`, `/api/nba/games`, `/api/social/posts`, and Discovery feeds is blocked (with only the minimal landing teaser served via `/api/public/preview`).

- **Confirmed V1 Policy (While SMS Is Unconfigured):** Live `/api/health` currently reports `sms_mode: "unconfigured"` and `phone_verification_enabled: false`. Per Stage 1 approval, phone OTP verification is **on hold** and does not block signed-in users from trading play money while SMS delivery is inactive.
- **Skippable Topic Picker (Stage 3):** After sign-in, first-time Discovery users see an optional, skippable topic picker with **no extra sign-in wall**.
- **Future Tier-2 Verification Readiness:** When SMS OTP and `ISOKO_MODE=real` are activated, the server-side phone-linking and KYC checks (`phone_verified`, `kyc_status`) plug cleanly into the Markets trading & payments gate.

---

## 3. Navigation & Interaction Model

### Mobile (`<768px`) — Dual-Affordance Hybrid
Research from **Apple HIG**, **Material Design 3**, and **VoiceOver/TalkBack** accessibility studies shows that raw gesture-only horizontal swiping between feeds causes accidental triggers, iOS edge-back conflicts, and screen-reader navigation traps.

**Recommended pattern:**
- **Top header:** Explicit 2-option segmented switcher: **`Today` | `Markets`**. Tap-first, keyboard-accessible, screen-reader safe.
- **Optional horizontal swipe:** Allowed **only** on the main feed viewport, **excluded within `24px` of left/right screen edges** (protects iOS Back gesture), and **disabled inside nested horizontal carousels** (category strips, NBA ticker strips). Displays smooth drag-follow motion and fires a polite screen-reader announcement (`"Switched to Markets"`).
- **Bottom 5-tab dock:**
  1. **`Today`** *(default landing after sign-in — calm daily briefing of clusters, official data, and key updates)*
  2. **`Watch`** *(finite curated vertical/card video queue using the **official YouTube IFrame Player** — ends with **"You're all caught up"**, never infinite scroll)*
  3. **`Markets`** *(triggers first-time phone-linking/verification flow when entering trading/payments, or lets Tier 1 users inspect odds and tap *Verify to trade*)*
  4. **`Following`** *(followed topics, teams, companies, institutions, users, saved stories, and watched markets)*
  5. **`Portfolio`** *(positions, wallet, verification status & account drawer)*
  - *Note:* Community/Social posts and X embeds surface contextually inside **`Today`**, **`Story`** pages, and **`Following`**, keeping the dock calm at 5 tabs while preserving existing Social routes.

### Desktop (`≥1024px`) — Purpose-Built Layout (No Mobile Swipe Copy)
- **Top navigation bar:** `Today` | `Watch` | `Markets` | `Following` | `Portfolio` | `Social` | `Search (⌘K)` | `EN/FR/RW` | Account/Verification badge.
- **Today layout:** Calm **3-column editorial grid**:
  - *Left rail:* Category filter (`categoryConfig.ts` 7 categories) + Followed entities/topics list.
  - *Center column:* Single readable feed column (`For You | Latest | Following`) ranked strictly by **freshness, followed topics, and source variety**.
  - *Right rail:* Quiet contextual rail (max 3 compact blocks: *Key Dates*, *Latest Official Data*, *Latest Watch Clips*).
- **Story page:** Dedicated canonical event/story detail view with summary, attributed sources, official observations, embedded YouTube video / X post (when attached), community discussion, and the **Prediction Card** *(shown only when an approved link to an open market exists)*.
- **Watch page:** Finite curated video queue in the official YouTube IFrame Player with chapter/source metadata, `Save`, `Open Story`, and a hard **`"You're all caught up"`** end card.
- **Markets layout:** Existing marketplace grid, category hubs, NBA matchup views, and trading ticket preserved intact — enhanced with a compact **`Context & Updates`** panel/tab inside detail views.

---

## 4. Plain-Language Prediction Card (Replaces Quiet `"APR 54%"` Chips)

Non-traders should immediately understand what a market asks, roughly how likely it is, and exactly what they risk **before** confirming anything. Bare trader chips like `"APR 54%"` are **retired** from Discovery cards.

### Display Gate (Strict)
- Show the Prediction Card **only** when a **`content_links` row has `status = 'approved'`** pointing to a market whose status is **`open`** (and `closes_at > now`).
- If a story has no approved market link, or the market is draft/paused/closed/settled/voided, **hide the Prediction Card** completely.

### Plain-Language Copy (Trilingual: `EN` / `FR` / `RW`)
| Element | English (`EN`) | French (`FR`) | Kinyarwanda (`RW`) |
|---|---|---|---|
| **Prompt headline** | **`Who do you think will win?`** *(for 2/3-way matchups; binary yes/no uses clear question)* | **`Qui pensez-vous va gagner ?`** | **`Utekereza ko ari inde uri butsinde?`** |
| **Plain-language odds** | **`about 1 in 2`** *(secondary subtle `50%`)* | **`environ 1 sur 2`** | **`hafi 1 kuri 2`** |
| **Cost (before confirm)** | `Cost` (incl. fee) | `Coût` | `Ikiguzi` |
| **Possible return** | `Possible return` (total payout if right) | `Gain possible` | `Inyungu ishoboka` |
| **Possible loss** | `Possible loss` (full cost if wrong) | `Perte possible` | `Igihombo gishoboka` |

### Plain-Language Odds Mapping Helper
Compute from normalized, sum-to-100% probabilities (after Stage 1 pricing fixes):
- `~80%+` → `"about 4 in 5"` (or `"very likely"`)
- `~70–79%` → `"about 3 in 4"`
- `~60–69%` → `"about 2 in 3"`
- `~45–59%` → `"about 1 in 2"`
- `~30–44%` → `"about 1 in 3"`
- `~22–29%` → `"about 1 in 4"`
- `~15–21%` → `"about 1 in 5"`
- `<15%` → `"less than 1 in 6"` *(always paired with the exact normalized percentage in smaller muted type for transparency)*

### Context-Preserving Cross-Links
| Starting Point | User Action | Destination (Context Preserved) |
|---|---|---|
| **Story page** with approved open market link | Tap option on **Prediction Card** → review **Cost / Possible return / Possible loss** | Tier 2 users confirm inline or jump to trade ticket (`← Back to story`). Tier 1 users see the **Verify phone to trade** sheet without losing their place. |
| **Market / NBA detail view** | Tap **`Context`** tab or *Latest Updates* card | Shows the linked Story cluster timeline, official stats, YouTube/X clips, and attributed articles without resetting the open trade ticket. |
| **Entity page** (*BK Group*, *BNR*, *RPL*) | Tap **`Follow`** | Adds entity to `Following`; surfaces its attributed news, videos, X posts, and official releases. |
| **Official data observation** (*NISR CPI release*) | Tap observation card | Shows verified value, `first_published` vs `revised` badge, source link, plain-language digest, and linked Prediction Card (if approved & open). |

---

## 5. Three Mobile-First Screens & Content Formats

### Screen 1: `Today` (3 Tabs: `For You` | `Latest` | `Following`)
1. **`For You`**: Ranked strictly by **freshness**, **followed topics/entities**, and **source variety** — **never** by betting volume, trade activity, or what makes people bet more.
2. **`Latest`**: Chronological stream of published story clusters, official releases, YouTube videos, and X posts.
3. **`Following`**: Strictly updates from followed entities, topics, users, and watched events/markets.

### Screen 2: `Story Page` (Event Cluster Detail)
- Canonical headline + short human-approved summary (`Summary assisted · Source verified` chip when AI drafted).
- Official data release strip (`Official Data` badge + immutable vintage status).
- Attributed source list (up to 3 news RSS outlets + 2 official sources with `Read source ↗`).
- Embedded **YouTube video** (official IFrame Player, no overlaid ads) and/or **X post** (official display/attribution, deletion-synced) when attached.
- **Prediction Card** — **only** when an approved link to an open market exists (`"Who do you think will win?"`, `"about 1 in 2"`, cost / possible return / loss before confirming in EN/FR/RW).
- Community highlight / discussion scoped to that story.

### Screen 3: `Watch` (Finite Curated Video Feed That Ends)
- Curated queue of videos from **selected approved YouTube channels**, played strictly inside the **official YouTube IFrame Player**.
- Displays channel name, duration/published time (CAT), short topic tag, `Save`, and `Open Story` button.
- **Hard finite end:** Default daily batch (e.g., **8–12 videos**, max 15 latest per channel via Atom RSS). Scrolling to the bottom displays a calm **`"You're all caught up"`** card with `"Back to Today"` and `"Replay Watchlist"` buttons — **never infinite scroll or autoplay rabbit holes**.

### Six Lightweight Content Formats
1. **Event Cluster Card** (Lead / Developing): Headline, 1–2 line summary, source count & freshness (*"3 sources · updated 24m ago"*), optional thumbnail, and neutral link badge (*"Market linked"* — full Prediction Card lives inside the Story page or expanded view).
2. **Official Data Update Card**: Structured verified observation (*NISR Urban CPI YoY*), change vs prior release, `Official Data` badge, CC BY 4.0 attribution & source link.
3. **Attributed Brief Card**: Headline, publisher mark + domain, CAT timestamp, short attributed excerpt (≤300 chars), and `Read source ↗` link.
4. **YouTube Video Card**: Official IFrame Player preview/embed, channel attribution, link back to YouTube, and `Watch` / `Open Story` actions.
5. **X Post Card**: Official X attribution, handle, timestamp, verbatim post display (deletion-synced), and canonical link back to `x.com`.
6. **Community Highlight (capped at ≤1 in 6 cards)**: High-signal `social_posts` discussion clearly labeled `Community`.

### Anti-Overwhelm Rules
- **1-step post-signup interest picker:** Optional *"Pick 3 interests"* screen right after first sign-in so `For You` is useful immediately.
- **Diversity cap:** Never place >2 consecutive cards from the same category, same publisher, or same event cluster.
- **No infinite Watch scroll** and **zero engagement-bait / betting-pressure ranking**.

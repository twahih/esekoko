# 06 — Visual & Interaction Direction

Preserve eSokoko's established design language: deep forest dark surface (`#08140F`), crisp light mode, brand emerald (`#00875F` / `#2EE6A6`), `Schibsted Grotesk` typography, `tabular-nums`, and CAT (`Africa/Kigali`) timestamps.

Give **Discover** calmer editorial breathing room than the dense trading views so reading feels effortless and trustworthy.

---

## 0. Grounded Live Visual Proof (Captured `2026-12-31`)

All proposed screens extend the verified live product visual system captured in `docs/discovery-platform/screenshots/`:
- **Dark & Light Auth Gate:** [`desktop-home.png`](./screenshots/desktop-home.png) (`#08140F` forest dark) and [`desktop-home-light.png`](./screenshots/desktop-home-light.png) (`#FFFFFF` light) confirm the existing split-screen layout, lowercase `esekoko` wordmark, emerald `#00875F`/`#2EE6A6` accents, 3-row `"Open markets right now"` preview, trust pillars, and phone-first sign-in card.
- **Mobile Auth Gate:** [`mobile-home.png`](./screenshots/mobile-home.png) (`390×844`) surfaced Google button wrapping/truncation and `"Forgot your password?"` mismatch (**resolved in Stage 1** along with balanced `34/33/33` mutually exclusive market pricing).
- **Control Centre Operator Login & Discovery Desk:** [`desktop-control-login.png`](./screenshots/desktop-control-login.png) and [`mobile-control-login.png`](./screenshots/mobile-control-login.png) show the `esekoko | CONTROL` 2FA login desk (compacted hero in **Stage 1**; Control Centre **Discovery Desk** at `/control/discovery` implemented in **Stage 2**).

---

## 1. Representative Mobile Wireframes (`390px`)

### A. Mandatory Sign-In Gate (Entry for Everyone) & First-Time Markets Verification

```
[Signed-out entry — everyone]            [Tier 1 user tapping Trade / Deposit]
┌─────────────────────────────────┐      ┌─────────────────────────────────┐
│            esekoko              │      │ ×     Verify to trade           │
│                                 │      ├─────────────────────────────────┤
│   Discover what matters.        │      │ Unlock Markets & Payments       │
│   Track what happens next.      │      │                                 │
│                                 │      │ Your Discovery account is ready.│
│   • Verified news & data        │      │ First-time traders must link    │
│   • Live probability markets    │      │ and verify a phone number for   │
│                                 │      │ Mobile Money & payout security. │
│  [ Create account ]  (primary)  │      │                                 │
│  [ Sign in ]         (outline)  │      │ 1. Phone number (+250 7XX...)   │
│                                 │      │    [ Send SMS code ]            │
│  By continuing you agree to     │      │ 2. Identity check (KYC)         │
│  Terms & Privacy Policy.        │      │                                 │
└─────────────────────────────────┘      │ [ Continue to Markets ]         │
                                         │ (Back to Discovery)             │
                                         └─────────────────────────────────┘
```

### B. `Today`, `Story Page` (with Plain-Language Prediction Card) & Finite `Watch` Feed

```
[Today — 390px]                        [Story Page — 390px]
┌─────────────────────────────────┐    ┌─────────────────────────────────┐
│ ≡   [ Today | Markets ]     🔔  │    │ ←  APR FC vs Rayon Sports    ↑  │
├─────────────────────────────────┤    ├─────────────────────────────────┤
│ All  Sports  Economy  Culture … │    │ Cluster · 3 sources · 24m ago   │
├─────────────────────────────────┤    │ [Summary assisted · Verified]   │
│ For You  ·  Latest  · Following │    │ Short approved summary (EN/FR/RW│
├─────────────────────────────────┤    │                                 │
│ ┌─ DEVELOPING · SPORTS ───────┐ │    │ ┌─ Official YouTube Player ───┐ │
│ │ APR FC vs Rayon Sports:     │ │    │ │ ▶ Press conference (03:42)  │ │
│ │ Derby build-up & squad news │ │    │ │ Channel · Open on YouTube ↗ │ │
│ │ 3 sources · 24m ago         │ │    │ └─────────────────────────────┘ │
│ │ Market linked · Read story →│ │    │ ┌─ X Post (official display) ─┐ │
│ └─────────────────────────────┘ │    │ │ @APR_FC · 18m ago           │ │
│ ┌─ OFFICIAL DATA · ECONOMY ───┐ │    │ │ Squad list confirmed…  ↗    │ │
│ │ NISR Urban CPI YoY: 4.9%    │ │    │ └─────────────────────────────┘ │
│ │ CC BY 4.0 · statistics.gov.rw│ │   │ ┌─ Sources (3) ───────────────┐ │
│ └─────────────────────────────┘ │    │ │ New Times ↗  IGIHE ↗  KT ↗  │ │
│ ┌─ VIDEO · WATCH ─────────────┐ │    │ └─────────────────────────────┘ │
│ │ ▶ BNR Governor briefing     │ │    │                                 │
│ │ YouTube · 04:15     [Watch] │ │    │ ┌─ PREDICTION CARD ───────────┐ │
│ └─────────────────────────────┘ │    │ │ *(ONLY if approved link +   │ │
│ ┌─ X POST ────────────────────┐ │    │ │   market is OPEN)*          │ │
│ │ @CentralBankRw · 1h ago  ↗  │ │    │ │ Who do you think will win?  │ │
│ └─────────────────────────────┘ │    │ │ [APR FC   · about 1 in 2]   │ │
├─────────────────────────────────┤    │ │ [Draw     · about 1 in 4]   │ │
│ ◈ Today ▶ Watch ◔ Mkts ★ Fol 💼│    │ │ [Rayon    · about 1 in 4]   │ │
└─────────────────────────────────┘    │ │ ─────────────────────────── │ │
                                       │ │ Before you confirm (EN/FR/RW)│ │
                                       │ │ Cost:            RWF 1,020  │ │
                                       │ │ Possible return: RWF 2,000  │ │
                                       │ │ Possible loss:   RWF 1,020  │ │
                                       │ │ [ Confirm ]  (or Verify 📱) │ │
                                       │ └─────────────────────────────┘ │
                                       └─────────────────────────────────┘

[Watch Feed — Finite Queue, Ends!]
┌─────────────────────────────────┐
│ ←  Watch            4 of 8      │
├─────────────────────────────────┤
│ ┌─────────────────────────────┐ │
│ │ Official YouTube IFrame     │ │
│ │ Player (no overlaid ads)    │ │
│ │         [ ▶ Play ]          │ │
│ └─────────────────────────────┘ │
│ RBA Sports · 02:58 · 1h ago     │
│ [ Save ]   [ Open Story → ]     │
│  ─── scroll to end of batch ─── │
│ ┌─────────────────────────────┐ │
│ │       You're all caught up  │ │
│ │   You watched today's 8     │ │
│ │   curated clips.            │ │
│ │ [ Back to Today ] [ Replay ]│ │
│ └─────────────────────────────┘ │
├─────────────────────────────────┤
│ ◈ Today ▶ Watch ◔ Mkts ★ Fol 💼│
└─────────────────────────────────┘
```

---

## 2. Representative Desktop Wireframe (`1280px+`)

```
┌────────────────────────────────────────────────────────────────────────────┐
│ esekoko  [Today]  Watch  Markets  Following  Portfolio  [Search ⌘K] EN 👤 │
├──────────────────┬───────────────────────────────────┬─────────────────────┤
│ Categories       │  For You  ·  Latest  ·  Following │ Key Dates           │
│ • All            │ ┌───────────────────────────────┐ │ • Fri: BNR MPC      │
│ • Sports         │ │ LEAD STORY CLUSTER CARD       │ │ • Sat: RPL Derby    │
│ • Economy        │ │ Headline, summary, 3 sources  │ │                     │
│ • Culture        │ │ [Market linked · Read story]  │ │ Latest Official Data│
│ • Finance        │ └───────────────────────────────┘ │ • CPI YoY: 4.9%     │
│ • Companies      │                                   │   (CC BY 4.0)       │
│ • Weather        │ ┌───────────────────────────────┐ │                     │
│ • Tech           │ │ Official Data / Brief /       │ │ Latest Watch Clips  │
│                  │ │ YouTube / X Post Cards        │ │ • 3 clips → Watch   │
│ Following        │ │ (Ranked: Freshness + Follows  │ │   (ends cleanly)    │
│ ★ APR FC         │ │  + Source Variety ONLY)       │ │                     │
│ ★ BK Group       │ └───────────────────────────────┘ │                     │
│ ★ NISR / BNR     │                                   │                     │
└──────────────────┴───────────────────────────────────┴─────────────────────┘
```

---

## 3. Visual & Interaction Rules

1. **Plain-language Prediction Card (never quiet `"APR 54%"` chips):**
   - Hidden unless **`content_links.status = 'approved'`** AND target market is **`open`**.
   - Headline: **`"Who do you think will win?"`** (EN) / **`"Qui pensez-vous va gagner ?"`** (FR) / **`"Utekereza ko ari inde uri butsinde?"`** (RW).
   - Odds phrasing: **`"about 1 in 2"`** (with normalized exact % in smaller muted type).
   - Always displays **Cost**, **Possible return**, and **Possible loss** in the active language (`EN / FR / RW`) **before** confirming.
2. **Honest provenance chips (no visual ambiguity):**
   - `Official Data` — immutable `observations` release (NISR / BNR CC BY 4.0 attribution).
   - `Attributed Press` — publisher excerpt (≤300 chars) + direct outbound link.
   - `YouTube` — official IFrame Player embed (no ad overlays, no cached media) + link back to YouTube.
   - `X Post` — official attributed post display (deletion-synced) + link back to `x.com`.
   - `Summary assisted · Source verified` — shown whenever AI assisted drafting a human-approved summary.
   - `Community` — user discussion (`social_posts`), visually distinct from reporting.
3. **Finite Watch feed rule:**
   - Never auto-loops into infinite scroll; always renders a clear **`"You're all caught up"`** end state with `"Back to Today"` and `"Replay"`.
4. **Accessibility & Motion:**
   - Respect `prefers-reduced-motion` across switcher transitions, swipe drag preview, and scroll-aware bars.
   - Keep horizontal swipe **excluded within `24px` of left/right screen edges** and **disabled inside nested carousels**; pair with explicit tap controls and `aria-live` state announcements.
   - Maintain `≥44px` touch targets, crisp AA contrast in both light and forest-dark modes, and full keyboard arrow/Escape navigation.

---

## 4. External Research & Reference Summary

| Reference | Key Lesson Translated to eSokoko |
|---|---|
| **Apple HIG & Material Design 3** | Never rely on gesture-only horizontal swiping between feeds; provide explicit segmented tap controls, real-time drag peek, `≥24px` edge exclusion (protects iOS Back), and screen-reader announcements. |
| **Google News ("Full Coverage")** | Use **event-centric story clustering** instead of listing duplicate headlines; group diverse local & international sources under one master event node. |
| **Apple News** | Balance automated ingestion with calm editorial curation, hierarchical topics, and clean reading columns free of dashboard clutter. |
| **Bloomberg Terminal (*Key News Themes*)** | Tie unstructured news tightly to structured entities, corporate tickers, macro release calendars, and market-moving signals. |
| **AP, Reuters & BBC AI Standards** | AI assists collection, extraction, translation, and deduplication — **never** autonomous reporting or unchecked publishing; maintain traceability, conflict checks, and audience disclosure. |
| **Kalshi / Polymarket / Manifold** | Close the *"Why did odds move?"* gap by pairing live probabilities directly with attributed context, official resolution sources, and community arguments without turning editorial reading into gambling noise. |
| **PostgreSQL (`tsvector` + `pg_trgm`) & SQLite (`FTS5`)** | Dual-backend full-text search + exponential time decay + greedy category-diversity pass delivers fast, balanced feeds without heavy ML infrastructure. |

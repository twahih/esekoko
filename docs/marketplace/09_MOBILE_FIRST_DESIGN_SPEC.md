# 09 — Mobile-First Design Specification (`esekoko`)

> **Status:** `PROPOSED — Awaiting Review & Approval`  
> **Date:** 2026-12-31  
> **Scope:** Public marketplace mobile-first redesign specification (design document only — **no application code modified**).  
> **Target viewports:** `360×800` (small Android), `390×844` (standard iPhone), `430×932` (large phone), with desktop (`≥768px` / `≥1024px`) preserved cleanly.  
> **Brand & Language Guardrails:** Preserves `esekoko-brand/BRAND.md` — lowercase `esekoko` wordmark, **Schibsted Grotesk**, EN/FR/RW locales, `Africa/Kigali` timestamps, `#08140F` deep ink/dark base, `#00875F` / `#2EE6A6` brand green, **`#1763D6` blue = Yes**, **`#D92D20` / `#C22F6B` red/magenta = No** (green **never** means Yes; Yes/No text labels always accompany color), calm copy (no countdown pressure, jackpots, or streaks), and existing non-Sports guardrails (no `Prediction / Trader` toggle, no non-Sports `Combo` buttons).

---

## 1. Executive Summary & Major Design Decisions

eSokoko already works cleanly as a responsive web app without horizontal overflow on mobile, yet its mobile experience behaves like a **shrunk desktop layout**: a permanently tall sticky header, a static inline search bar, a 4-tab bottom dock lacking `Live` and quick `Deposit`, inline drawers/centered modals instead of draggable bottom sheets, and desktop-style left-rail assumptions inside category pages.

This specification defines a cohesive **mobile-first architecture** informed by all **19 attached Kalshi mobile reference screenshots** while preserving eSokoko's visual identity, backend trading contracts, phone-first authentication, and completed desktop work (Culture category, unified category pages, Sports `All` landing, and `/markets` Browse Markets grid).

| Area | Reference Pattern (Kalshi Mobile) | eSokoko Adaptation | Rationale |
|---|---|---|---|
| **Bottom navigation** | 5-tab dock: `Explore \| Live \| Deposit (green pill) \| Invest \| Social` | 5-tab dock: `Explore \| Live \| Deposit \| Portfolio \| Social` | Gives mobile users one-tap access to live markets and funding without leaving the thumb zone; keeps `Portfolio` naming aligned with `nav.portfolio`. |
| **Search** | Persistent floating `Search markets` pill above the dock | Scroll-aware floating pill on discovery tabs; hides on scroll-down, reappears on scroll-up, yields to open sheets/keyboard | Reclaims ~56px of above-the-fold height and puts search within easy thumb reach without duplicating inline search inputs. |
| **Scroll chrome** | Sticky top header + collapsing matchup header on scroll | `MobileScrollChromeProvider` with hysteresis thresholds; hides secondary bar on scroll-down, collapses Market Detail header to single row | Prevents jitter and maximizes chart/card reading space on 800–844px tall screens. |
| **Overlays & trade entry** | Rounded bottom sheets with drag handle (`RULES \| ORDER BOOK \| CHART`, League Picker, Order Entry) | Single reusable `MobileBottomSheet` primitive (`half` / `full` snap points, backdrop dim, scroll lock, drag-to-dismiss) | Eliminates ad-hoc centered modals and slide-from-right drawers on narrow phones; standardizes focus/ARIA/Escape handling. |
| **Category landing** | Culture: 2-row icon pill subcategory grid; Sports: league icon rail + circular `≡` league picker sheet | Adopt 2-row pill grid for non-Sports categories (`Culture`, `Economy`, `Weather & farming`, `Finance`, `Companies`, `Tech & business`); keep Sports featured rail + add league picker sheet & team-chip drill-down | Preserves visual parity with the unified desktop category model while eliminating desktop sidebar friction on mobile. |
| **Market detail** | Top sibling ticker strip, bold title, dual outcome CTAs + anchored `Combo`, collapsible `RULES \| ORDER BOOK \| CHART` sheet | Preserve eSokoko Yes (`#1763D6`) / No (`#D92D20`/`#C22F6B`) colors with text labels; add sibling ticker strip, visible mobile `<h1>`, `44×44px` buttons, `Rules \| Order Book \| Chart` bottom sheet, and `BetTicket` sheet; keep `Combo` strictly **Sports-only** | Fixes hidden mobile `<h1>`, sub-44px action buttons, and awkward inline order-book scrolling. |
| **Auth** | Full-bleed green splash entry + minimal dark bottom-pinned login modal | Full-bleed `#00875F` → `#08140F` mobile splash; **phone number remains PRIMARY** for login/signup/verification/reset. Render **Google sign-in visibly as DISABLED (`Coming soon`)** behind `VITE_GOOGLE_AUTH_ENABLED=false` | Matches calm mobile onboarding without breaking eSokoko's phone-first Rwanda user base or backend auth routes. |
| **Promotions & urgency** | `Get $25` header pill, `15 min` countdown ring | Replace `Get $25` with calm **`Deposit`** / **`Suggest`** shortcut or identity-progress card; replace countdown ring with clean settlement time (`Africa/Kigali`) | Honors `esekoko-brand/BRAND.md` anti-urgency / anti-promo rules. |

---

## 2. Current Mobile Experience Audit

Audit evidence is explicitly tagged:
- **`[Live Browser]`** = measured at `390×844` against the running Vite/Express dev server (`http://127.0.0.1:3000`).
- **`[Source Audit]`** = verified directly by inspecting repository source files.

### 2.1 Measured Baseline Metrics (`390×844`)

| Route / State | Evidence | Horizontal Overflow | Header Height | Bottom Dock | Page Height | Touch Targets `<40px` | Key Observation |
|---|---|---|---|---|---|---|---|
| `/auth/signin` (signed out) | `[Live Browser]` | `false` | `57px` | `0px` | `1152px` | `12` | Boxed card layout with header controls/links under 40px; requires scrolling past eyebrow copy to reach actions on smaller phones. |
| `/auth/signup` (signed out) | `[Live Browser]` | `false` | `57px` | `0px` | `1347px` | — | Long stacked vertical form inside a card rather than calm step-oriented mobile onboarding. |
| `/markets` (signed in, prior verification) | `[Live Browser]` | `false` | ~`100px` w/ sub-bar | `64px` (4-tab) | Variable | — | Single-row `Trending / Frequency / Categories / ...` toolbar works cleanly, **but** full inline search input stays fixed inside the page flow above the toolbar. |

> **Audit transparency note:** Live signed-in Playwright navigation across `/`, `/market/:id`, `/social`, `/portfolio`, and `/wallet` could not complete via automated seed login (`0789111222` stayed on `/auth/signin` during the quick probe). All screen-level structural findings below for signed-in views are strictly **`[Source Audit]`** findings verified from actual component files.

### 2.2 Component & Surface Audit Matrix

| Surface / File | Evidence | Current Mobile Behaviour | Problems / Inconsistencies Identified |
|---|---|---|---|
| **App Header** (`frontend/src/App.tsx:1350`) | `[Source Audit]` | `<header className="glass-bar sticky top-0 z-40 overflow-x-clip">`, permanently sticky with top bar + category strip (~98–104px). Live count badge (`App.tsx:1393`) is hidden behind `xl:flex`. | Consumes ~12% of vertical space permanently on `844px` screens; no scroll-down collapse; mobile users have **no direct `Live` entry point**. |
| **Bottom Navigation** (`frontend/src/App.tsx:2611`) | `[Source Audit]` | Fixed 4-tab dock (`grid-cols-4 h-16 pb-safe md:hidden`): `Markets`, `Social`, `My positions`, `Wallet`. | Missing **`Live`** tab and quick **`Deposit`** action; no floating `Search markets` pill; static height without scroll coordination. |
| **Global Styles & Glass** (`frontend/src/index.css`) | `[Source Audit]` | Defines `.glass-bar`, `.glass-dock`, `.glass-drawer`, `.glass-modal`, `.surface-crystal`, `.pb-safe`, iOS `16px` input anti-zoom rule, reduced-transparency/motion fallbacks, and lower blur at `max-width: 767px`. | Strong foundation — **reuse as-is**, extending only with bottom-sheet z-index tokens and `100dvh` utilities where needed. |
| **Market Card** (`frontend/src/components/MarketCard.tsx`) | `[Source Audit]` | Clean Kalshi-aligned card structure (`SportsLogo`/`CategoryIcon` + title + metadata + watch star + outcome rows with bars & multipliers). | Watch button is `h-9 w-9` (`36px` on mobile, `sm:h-8 sm:w-8`) — below the `44×44px` minimum. Long multi-outcome cards can expand vertically on narrow screens. |
| **Category Toolbar** (`frontend/src/components/category/CategoryFilterToolbar.tsx`) | `[Source Audit]` | Single-row pill buttons (`h-10` mobile, `sm:h-9` desktop) opening floating `absolute top-full z-40 w-56` dropdown menus (`SortPopoverButton`, frequency, category, more). | Good pill height (`40px`, bump to `44px` tap envelope); however, dropdown menus positioned `absolute` risk clipping near the viewport bottom/edges on `360px` screens — should render as **`MobileBottomSheet`** below `md`. |
| **Market Detail Header** (`frontend/src/components/market/UnifiedMarketHeader.tsx`) | `[Source Audit]` | Action buttons (`watch`, `share`, etc.) use `h-8 w-8` (`32px`). **`<h1>` uses `hidden sm:block`**. | **Critical:** mobile users lose the primary semantic `<h1>` title in the header; `32px` icon buttons are hard to tap accurately one-handed. |
| **Order Book Drawer** (`frontend/src/components/market/KalshiOrderBookDrawer.tsx`) | `[Source Audit]` | Inline expandable panel with `book \| graph \| trades` tabs, Taker/Maker/Two-sided/Traditional modes, settings popover, basics modal. | Inline expansion pushes social feed far down the page and lacks pinned `Buy / Sell` CTAs at the bottom of the sheet; depth rows are cramped on `360px` widths without horizontal/compact column tuning. |
| **Market Detail View** (`frontend/src/components/MarketDetailView.tsx`) | `[Source Audit]` | Renders `UnifiedMarketHeader`, `UnifiedMatchupStrip`, `UnifiedMarketChart`, `KalshiOrderBookDrawer`, `SocialFeed`; desktop `<aside>` (`hidden lg:block`) and `onOpenMobileTicket` callback. | Missing top horizontal sibling-games ticker strip, missing sticky collapsed matchup header on scroll, missing unified `Rules \| Order Book \| Chart` bottom sheet trigger flow. |
| **Bet Ticket** (`frontend/src/components/BetTicket.tsx`) | `[Source Audit]` | Supports `rwf \| contracts \| limit`, `gtc \| ioc \| fok`, presets `[1000, 5000, 10000, 25000]` RWF / `[10, 25, 50, 100]` contracts, `oneClick` toggle, and an `isSheet` prop. | Logic and `isSheet` support are already strong — needs wrapping in the standardized `MobileBottomSheet` with proper keyboard avoidance (`visualViewport`), safe-area bottom padding, and clear Yes/No pill headers. |
| **Account Drawer** (`frontend/src/components/AccountDrawer.tsx`) | `[Source Audit]` | Already implements a Kalshi-style full-screen mobile drawer (`md:hidden`): circular `X` left, name+avatar right, 3 square quick-action tiles (`Transfers / Suggest / Deposit`), full-width icon+label+chevron rows. | Closest existing match to the reference screenshots! Still needs `44px+` minimum row targets, `App settings` / `Notification settings` / `Get help` consistency, and removal/scoping of any deprecated `Prediction/Trader` trade-settings switch. |
| **Notifications Drawer** (`frontend/src/components/NotificationsDrawer.tsx`) | `[Source Audit]` | Fixed slide-from-right drawer (`max-w-sm`) with `Feed \| Price Alerts` segmented tabs. Close button is `h-8 w-8` (`32px`); alert action icons (pause/rearm/delete) are **`h-7 w-7` (`28px`)**. | `28px` action buttons are severely undersized for touch; slide-from-right drawer feels desktop-first on phones — convert to **`MobileBottomSheet`** (or full-height mobile sheet) with `44px` hit areas. |
| **Social Hub** (`frontend/src/components/social/SocialHubView.tsx`) | `[Source Audit]` | Tabs `feed \| chats \| profile \| leaderboard`, `FEED_FILTERS`, GIF picker, position embed/picker, reply & report modals (`fixed inset-0` centered modals around lines 1906 & 1968). | Centered modals jump awkwardly when the soft keyboard opens on mobile; missing floating green `+` compose FAB positioned above the floating search pill. |
| **Portfolio View** (`frontend/src/components/PortfolioView.tsx`) | `[Source Audit]` | Uses ad-hoc `fixed inset-0` centered modals (around lines 2058 & 2137) for actions. | Convert secondary dialogs to `MobileBottomSheet` for thumb-zone ergonomics and consistent backdrop/scroll-lock behavior. |
| **Auth View** (`frontend/src/components/AuthView.tsx`) | `[Source Audit]` | Split desktop / single-column mobile boxed card with segmented `Sign in / Create account` tabs, `smsMode` health check, password reset flow. | No full-bleed mobile splash entry; no bottom-pinned CTA ergonomics; no disabled Google Sign-In UI slot or feature-flag contract. Backend routes (`/api/register`, `/api/login`, `/api/phone-verification/*`, `/api/password-reset/*`, `/api/logout`, `/api/me` in `app/main.py`) have **no Google OAuth route yet**. |
| **Home & Discovery** (`frontend/src/components/HomeView.tsx`, `BrowseMarketsView.tsx`) | `[Source Audit]` | Unified category headers and Browse Markets 3-column grid work on desktop; mobile renders stacked cards. | Lacks **`Recent visits`** horizontal rail (`localStorage`), **`For You`** horizontal hero carousel, 2-row compact subcategory icon pill grid for non-Sports categories, and Sports league-picker sheet (`≡`) + team-logo chip drill-down. |

---

## 3. Complete Reference-Image Analysis (All 19 Attached Screenshots)

All 19 attached Kalshi mobile reference screenshots are stored in `/public/assets/aistudio/` and analyzed below in functional order. Exact filenames are listed so reviewers can inspect any reference directly.

| # | Asset Filename (`/public/assets/aistudio/...`) | Reference Screen | Layout Anatomy & Interaction Mechanics | eSokoko Adaptation / Guardrails |
|---|---|---|---|---|
| 1 | `WhatsApp_Image_2026-12-31_at_1.33.01_PM_4ffe7a4d.jpeg` | **Live Matchup Detail (Binary NFL)** | Horizontal sibling-games ticker strip at top (`KC 79%/LAC 22%`, active `BUF 92%/MIA 9%`). Circular `←` left, `☆` watch & `↑` share right. League kicker, centered matchup title, opposing team logos flanking kickoff date/time, chart-style toggle icon, dual step-line area chart w/ right-side % labels, volume + `1H 1D 1W 1M ALL` pills, **2 wide bottom pill CTAs (`BUF · 92%` / `MIA · 9%` + multipliers)**, anchored `Combo` bar. | Reuse for NBA / binary Sports fixtures. Show official team logos (`SportsLogo`) and eSokoko Yes/No text semantics where applicable. `Combo` bar appears on **Sports only**. |
| 2 | `WhatsApp_Image_2026-12-31_at_1.38.28_PM_843ca64a.jpeg` | **Live Matchup Detail (Binary NCAA)** | Identical reusable template as #1, demonstrating team-color dynamic pill fills (`FLA` blue vs `NEB` red) and rank prefixes (`19 FLA`). | Confirms single parameterized `MatchupDetailLayout` driven by team metadata tokens — never fork per league. |
| 3 | `WhatsApp_Image_2026-12-31_at_1.31.15_PM__1__29fc334e.jpeg` | **Scrolled Matchup Detail + Outcome Sheet (`CHART`)** | Background shows **collapsed sticky header** (`← \| NOLA Saints vs ATL Falcons \| ↑`, compact score/logo row, inline `Get the conversation started` input, `Markets` heading). Foreground is a rounded **bottom sheet with drag handle**, title, underline tabs **`RULES \| ORDER BOOK \| CHART`**, bold `Yes 57¢`, volume + open interest, step-line area chart, bottom timeframes (`1H 3H 6H 1D 1W 1M ALL`). | Implement via reusable `MobileBottomSheet` + `OutcomeDetailSheet`. Change green chart fill to **`--yes` (`#1763D6`)** for Yes contracts (or neutral brand mint only when displaying market index/activity, never conflating brand green with Yes). Format prices in RWF (`570 RWF` / `57%`) per existing `formatPrice()`. |
| 4 | `WhatsApp_Image_2026-12-31_at_1.31.15_PM__2__87cee91b.jpeg` | **Outcome Sheet (`ORDER BOOK`)** | Same sheet as #3 on `ORDER BOOK` tab. Segmented **`YES 57¢ \| NO 44¢`** toggle, 3-column table (`Bid / Ask \| Shares \| Total`), descending ask depth bars above **`Last traded Yes 57¢`** divider (with units toggle), bid depth bars below, **pinned dual bottom CTAs `Buy 57¢ \| Sell 56¢`**. | Reuse `KalshiOrderBookDrawer` internals inside `OutcomeDetailSheet`. Use `--yes` (`#1763D6`) / `--no` (`#D92D20`/`#C22F6B`) for segmented side toggle (not green for Yes). Tapping `Buy` or `Sell` transitions seamlessly to `BetTicket` sheet pre-filled with that price/side. |
| 5 | `WhatsApp_Image_2026-12-31_at_1.31.15_PM_a3035a48.jpeg` | **Social Feed (with Trade/Combo Embed)** | Top bar **`Feed ▾ \| Chats`** + circular trophy (leaderboard) icon + avatar. Horizontal pills **`All \| Following \| Sports ▾ \| ...`**. Vertical thread connector, avatar with `+` follow badge, rich gradient-header position/combo embed card (`Cost / Cashed out / Max payout`, leg checkmarks, `Show 60 markets`), `♡ 💬 ↑` row, social-proof avatar stack pill, **floating green `+` compose FAB** above **persistent floating `Search markets` pill**, above **5-tab dock (`Explore \| Live \| Deposit \| Invest \| Social`)**. | Adapt to `SocialHubView` (`Feed`, `Chats`, `Leaderboard`, `Profile`). Keep position embeds strictly truthful (play-money RWF, no fake payouts). Floating `+` FAB only appears on `Social → Feed`. |
| 6 | `WhatsApp_Image_2026-12-31_at_1.31.16_PM__1__25649cbd.jpeg` | **Account / Menu Full-Screen Sheet** | Circular `X` top-left, handle + avatar top-right. **3 large rounded-square tiles (`Transfers \| Rewards \| Deposit [accent]`)**. Full-width icon+label+chevron rows (`Trade settings`, `App settings`, `Watchlist`, `Your activity`, `Account & security`, `Notification settings`, `Resources`, `Get help`, `Log out`). | Existing `AccountDrawer` already matches this closely! Replace `Rewards` with **`Suggest`** (already implemented). Keep rows `≥52px` tall for comfortable thumb taps. |
| 7 | `WhatsApp_Image_2026-12-31_at_1.31.16_PM__2__18bf97f7.jpeg` | **Home / `FOR YOU` Mid-Scroll** | Sticky category strip (`FOR YOU \| SPORTS \| POLITICS \| ...`), **`Recent visits`** horizontal card carousel, **`15 min markets`** horizontal sparkline cards w/ dual % pills, **`Featured trades`** horizontal social post carousel. | Implement `Recent visits` using local `localStorage` history (max 10 items). Replace `15 min markets` with **`Closing soon`** / **`Active today`** calm sparkline cards (no countdown pressure). |
| 8 | `WhatsApp_Image_2026-12-31_at_1.31.16_PM__3__a69be3ff.jpeg` | **Home / `FOR YOU` Top State** | Top bar **`≡ \| Logo \| [Get $25 pill] \| [Bell]`**, sticky category strip, **horizontal hero carousel** (headline metric, sparkline, dual outcome pills, volume + comment count, pagination dots), **`GET READY TO TRADE: Verify your identity` progress card (`Step 3 of 5 >`)**, `Recent visits` peeking above floating search pill + 5-tab dock. | Replace `Get $25` promo pill with calm **`Deposit`** shortcut (or hide if wallet already funded) + Bell icon with unread dot. Replace KYC step card with eSokoko's real onboarding checklist (Phone verification, profile name, first deposit / watch market). |
| 9 | `WhatsApp_Image_2026-12-31_at_1.33.33_PM_ac49606a.jpeg` | **Home / `FOR YOU` Top State (variant)** | Confirms #8 proportions, hero card dot pagination, safe-area spacing, and floating search pill elevation over scrolled content. | Validates exact spacing tokens (`16px` horizontal inset, `12px` card radius, `56px` search pill offset above dock). |
| 10 | `WhatsApp_Image_2026-12-31_at_1.31.16_PM_ee2364ef.jpeg` | **Sports League Picker Bottom Sheet** | Dimmed background shows Sports sub-icon rail + circular list button `≡`. Foreground rounded bottom sheet with drag handle, title `Sports`, rows with colorful rounded-square icons + league name + `>` chevron (`NFL`, `CFB`, `NBA`, `NHL`, `CBB (M)`, `CBB (W)`, `Soccer`, `Tennis`, `Golf`). | Implement for eSokoko Sports (`All`, `Rwanda Premier League`, `NBA`, and future configured leagues) triggered by the circular `≡` button at the end of the horizontal league rail. |
| 11 | `WhatsApp_Image_2026-12-31_at_1.31.17_PM__1__ea411195.jpeg` | **Social Feed (variant)** | Reinforces #5: full text post + embed card + floating green `+` compose FAB positioned cleanly right-aligned above the floating search pill with zero overlap. | Defines exact FAB-to-search vertical clearance (`12px` gap above search pill top edge). |
| 12 | `WhatsApp_Image_2026-12-31_at_1.31.17_PM__2__df93a400.jpeg` | **Home / `FOR YOU` Mid-Scroll (variant)** | Reinforces #7 carousel peek affordance (next card visibly peeks ~16–24px from right edge to signal horizontal scrolling). | Require right-edge peek on all horizontal carousels (`grid-auto-columns` / `w-[78vw] max-w-[300px]`). |
| 13 | `WhatsApp_Image_2026-12-31_at_1.31.17_PM__4__9cb5eaa5.jpeg` | **Account / Menu Sheet (variant)** | Duplicate/time variant of #6 confirming scroll-safe bottom logout placement and icon row spacing. | Confirms bottom safe-area inset below `Log out` row. |
| 14 | `WhatsApp_Image_2026-12-31_at_1.31.17_PM__3__c93f6e98.jpeg` | **`Live` Tab Feed (`Explore > All`)** | App-icon style top filter strip (`All`, `15 min`, `Crypto`, `Soccer`, `Weather`, `Cricket`) with glowing active square frame. Live cards: **3-way live football fixture** (`LIVE 23' · 1ST` red dot, logos, live scores, progress bars, `3.52x`, `27%` Tie pill, volume + `💬`), multi-strike threshold cards, centered floating **`Combo` pill** above search pill + 5-tab dock. | Power a dedicated **`Live`** view showing currently in-play sports fixtures (`game.status === 'live'`) and high-activity closing-today markets. Use eSokoko's real RPL/NBA live badges (`MarketCard.tsx`). Show `Combo` pill only when `Sports` filter is active or fixture supports combos. |
| 15 | `WhatsApp_Image_2026-12-31_at_1.33.56_PM_cb29f79a.jpeg` | **`CULTURE` Category Landing Page** | Sticky category strip centered on `CULTURE`. Horizontal creator/series cards (`45 markets`, `37 markets`). **2-row compact rounded-pill subcategory grid with outline icons (`Movies`, `Art`, `Collectibles`, `Music`, `Awards`, `Education`)**. `Markets` section heading + stacked multi-threshold cards. Floating `Search markets` pill + 5-tab dock. | **Adopt this exact pattern across ALL non-Sports categories** (`Culture`, `Economy`, `Weather & farming`, `Finance`, `Companies`, `Tech & business`) using one reusable `CategorySubtopicPillGrid`. Selecting a pill filters strictly to that subcategory. |
| 16 | `WhatsApp_Image_2026-12-31_at_1.34.35_PM_3dfaae99.jpeg` | **`SPORTS` Category Landing Page** | Horizontal **sport/league icon rail** (`NFL`, `CFB`, `NBA`, `NHL`, `CBB (M)`, `CBB (W)` + circular `≡` button opening sheet #10). Section header `NFL >`, matchup cards with record, multiplier + % pill, bottom meta row (`volume \| spread \| 💬`). Floating `Combo` + `Search markets` + 5-tab dock. | Preserve eSokoko Sports `All` default landing (no default jump to RPL!). Add the compact horizontal league icon rail with circular `≡` picker button. |
| 17 | `WhatsApp_Image_2026-12-31_at_1.31.17_PM_bdeb0107.jpeg` | **League Drill-Down (`← NFL`)** | Replaces main header with **`← NFL \| Trophy \| Search 🔍`**. Underline sub-tabs (`Games \| Game lines \| Player props \| Futures`). Secondary pill filter (`TEAMS \| AFC \| NFC`). **2-row horizontal scrollable team-logo chips** (`ARI`, `BAL`, `CAR`…). Date-grouped matchup cards. Bottom `Combo` pill only (**5-tab dock hidden** inside drill-down). | Reuse for `← RPL` and `← NBA` drill-down views! Show team-logo filter chips using existing `SportsLogo` registry; map sub-tabs only to market types that actually exist in backend data (avoid empty dead tabs). |
| 18 | `WhatsApp_Image_2026-12-31_at_1.36.05_PM_29ba7ea6.jpeg` | **Login Screen (`Welcome back`)** | Minimal dark modal with circular `X` top-right, bold heading, clean outlined inputs (red border + inline bullet error), password eye toggle, **bottom-pinned action stack**: `Forgot your password?` link, outlined secondary auth button (`Log in with a passkey`), full-width rounded emerald **`Log in`** CTA. | **Phone number remains PRIMARY** (country code `+250` + phone input, NOT email). Keep password eye toggle, inline validation errors, and `Forgot your password?` SMS/reset flow. Optional **disabled Google sign-in** or secondary entry noted in Section 8. |
| 19 | `WhatsApp_Image_2026-12-31_at_1.36.54_PM_1c19aafd.jpeg` | **Entry / Sign-Up Splash** | Full-bleed brand green screen, centered lowercase wordmark, bold rotating topic headline (`Trade on economics / sports / weather / culture / finance`), **bottom-pinned button stack**: white **`Continue with Google`** pill, primary **`Create account`** button, outlined **`Have an account? Log in`**, muted legal disclaimer. | Full-bleed `#00875F` → `#08140F` eSokoko splash with lowercase `esekoko` wordmark and rotating EN/FR/RW topics. Primary button = **`Create account with phone`**. White Google pill rendered **disabled (`Coming soon`)** behind `VITE_GOOGLE_AUTH_ENABLED=false`. |

---

## 4. Research Findings & Mobile UX Recommendations

Findings grounded in mobile trading UX conventions, Kalshi's observed mobile patterns, iOS/Android browser constraints, and Rwanda mobile network realities:

1. **Thumb-Zone Ergonomics & Target Sizing**
   - **Rule:** Every interactive control on mobile (`<768px`) must expose a minimum **`44×44px` hit box** (visual icon may remain `18–20px` inside padded container). Specifically fixes: `UnifiedMarketHeader` (`32px`), `NotificationsDrawer` close (`32px`) & alert icons (`28px`), `MarketCard` watch star (`36px`), and `/auth/signin` header controls.
   - **Placement:** Keep primary high-frequency actions (5-tab dock, `Search markets` pill, `Buy`/`Sell` CTAs, `Compose` FAB, auth submit buttons) in the lower 40% of the screen. Place destructive or rare settings (`Log out`, `Report`, `Reset`) in secondary sheets or bottom-scrolled sections with confirmation modals.
2. **Bottom Sheet Mechanics & Snap Points**
   - **Snap points:** Standardize on 3 predictable heights: `auto` (compact confirmations, sort/filter popovers, ≤55% height), `half` (`58dvh`, e.g., `Order Book / Chart` preview, League Picker), and `full` (`92dvh`, e.g., `BetTicket`, `Create post`, full `Order Book`).
   - **Physics & Dismissal:** Drag handle (`36×4px` rounded bar centered `8px` from top), vertical velocity/distance threshold (`>110px` drag or `>500px/s` downward flick dismisses). Also close on backdrop tap, `Escape`, and hardware Back button (sync optional hash/history state for deep sheets).
   - **Focus & Scroll Lock:** Lock `document.body` scroll while any sheet is open (`overflow: hidden; overscroll-behavior: contain`) and restore scroll position cleanly on close. Trap keyboard focus inside sheets with `role="dialog" aria-modal="true"`.
3. **Preventing State Conflicts (Search, Sheets, Keyboard, Scroll Chrome)**
   - **Single active overlay rule:** Opening any `MobileBottomSheet` or `AccountDrawer` automatically hides the floating `Search markets` pill and any floating `Combo` pill, and freezes scroll-chrome state so background movement cannot flicker headers.
   - **No competing search bars:** On discovery screens where the floating `Search markets` pill is shown, remove the duplicate top inline search input on `<768px` (keep it visible on desktop `≥768px`). Tapping the floating pill opens a clean focused **Search Sheet / Full-Screen Search Overlay** with auto-focused `16px` input (preventing iOS Safari zoom), recent searches, and live debounced results from `GET /api/markets/browse?q=...`.
   - **Virtual keyboard (`visualViewport`):** Attach a `useVisualViewportInset` hook inside `BetTicket`, `SearchOverlay`, `AuthView`, and `Social` compose sheets so bottom-pinned submit CTAs sit cleanly **above** the soft keyboard rather than getting occluded. Hide the 5-tab dock and floating search pill whenever an input is focused on `<768px`.
4. **Viewport Units, Safe Areas & Glass Performance**
   - Always use **`100dvh`** (with `100vh` fallback) instead of bare `100vh` for full-screen mobile splash, Account sheet, and full-height bottom sheets so mobile browser URL bars never clip bottom CTAs.
   - Respect **`env(safe-area-inset-top)`** (sticky headers) and **`env(safe-area-inset-bottom)`** (`.pb-safe` already exists in `index.css` — apply it to the 5-tab dock, floating pill offset, `BetTicket` sheet footer, and auth button stack).
   - Keep `index.css`'s reduced `backdrop-filter` blur below `768px` and `@media (prefers-reduced-motion: reduce)` / `@media (prefers-reduced-transparency: reduce)` overrides to preserve 60fps scrolling on budget Android devices common in Rwanda.
5. **Low-Bandwidth & Network Resilience**
   - Reuse cursor/offset lazy loading (`GET /api/markets/browse`) with skeleton shimmer cards sized to exact final card heights (zero CLS).
   - Avoid loading full-resolution chart histories or team logos eagerly off-screen (`loading="lazy"`, `decoding="async"`).
   - Keep pull-to-refresh or explicit Retry buttons on empty/network-error states with clear EN/FR/RW copy. Never silently fail or show stale prices without an update indicator during reconnects.

---

## 5. Mobile Information Architecture & Navigation

### 5.1 Route Map (Preserves Existing `frontend/src/routes.ts`)

No breaking route renames are required. New mobile views map onto existing routes plus one optional query flag for `Live` (or a clean `/live` route alias):

```
/                         → Home ("For You") or /?cat=<Category>
  ├── /?cat=Sports        → Sports Landing (+ league icon rail & league picker sheet)
  │     └── /?cat=Sports&sub=<league>  → League Drill-Down (← RPL / ← NBA)
  ├── /?cat=Culture       → Culture Landing (2-row icon pill grid)
  ├── /?cat=Economy       → Economy Landing (2-row icon pill grid)
  ├── /?cat=Weather       → Weather & farming Landing (2-row icon pill grid)
  ├── /?cat=Finance       → Finance Landing (2-row icon pill grid)
  ├── /?cat=Companies     → Companies Landing (2-row icon pill grid)
  └── /?cat=Tech          → Tech & business Landing (2-row icon pill grid)
/markets                  → Browse Markets (full filterable grid w/ lazy loading)
  └── /markets?live=1     → Live Feed (in-play fixtures & active today) [or /live alias]
/market/:marketId         → Market Detail (binary or single contract)
/event/:eventId           → Event Detail (3-way football / multi-outcome event)
/portfolio                → Portfolio (open positions, orders, history)
/wallet                   → Wallet (RWF balance, transfers, ledger, deposit sheet)
/account                  → Account settings (also reachable via AccountDrawer rows)
/social?tab=feed|chats|profile|leaderboard → Social Hub
/suggestions              → Suggest a Market (explore / submit)
/help                     → Help Center
/legal/:page              → Terms, Rules, Privacy, Responsible Play
/auth/signin | /signup | /reset | /signout → Mobile Auth Splash & Phone-first flows
```

### 5.2 Bottom Navigation Dock: 4-Tab (Current) vs. 5-Tab (Proposed)

| Slot | Current (`App.tsx:2611`) | Proposed Mobile Dock (`md:hidden`) | Action / Route |
|---|---|---|---|
| **1** | `Markets` | **`Explore`** (`Compass`) | Opens `/` (`For You`) or active category landing; re-tapping scrolls to top and reveals hidden search pill. |
| **2** | `Social` | **`Live`** (`Radio` w/ subtle red dot when live fixtures exist) | Opens Live Feed (`/markets?live=1` or `/live`). Dot is static (no distracting pulsing glow). |
| **3** | `My positions` | **`Deposit`** (raised center mint/emerald pill, `Wallet`/plus icon) | Opens **Deposit Bottom Sheet** (`DepositModal` wrapped in `MobileBottomSheet`) without losing the current screen! If signed out, routes to `/auth/signin`. |
| **4** | `Wallet` | **`Portfolio`** (`Briefcase` / chart icon) | Opens `/portfolio` (positions, active orders, settled history). |
| **5** | — | **`Social`** (`Users` / message icon) | Opens `/social?tab=feed` (with `Feed \| Chats` switcher inside). |

> **Where did `Wallet` go?** Wallet balance & ledger live inside **Account Menu (`≡`) → Transfers / Wallet** AND via the **`Balance`** shortcut inside Portfolio header & Deposit sheet footer — keeping `/wallet` 100% reachable in 1 tap without crowding the dock to 6 icons.

### 5.3 Persistent Top Header (`MobileAppHeader`, `<768px`)

- **Row 1 (52px, always accessible on top-level tabs):**
  `[ ≡ Account (44×44) ]   [ esekoko wordmark ]   [ Deposit* / Suggest pill ]   [ Bell (44×44) ]`
  - `*` Replaces Kalshi's `Get $25` promo pill with a compact **`Suggest`** or **`+ Deposit`** action (calm, honest copy; never promo credits).
  - Unread notification count displays as a clean `6px` dot / numeric badge on Bell.
- **Row 2 (42px, horizontal category strip — scroll-aware):**
  `For You | Browse | Sports | Culture | Economy | Weather & farming | Finance | Companies | Tech & business`
  - Active item has bold text + `2px` bottom underline (`var(--primary)`).
  - Auto-scrolls the active pill into view on route change.
  - **Hides cleanly on scroll-down** beyond threshold and reappears on scroll-up (see Section 7).
- **Suppressed on focused sub-screens:** League Drill-Down (`← RPL`), Market Detail (`←`), Event Detail (`←`), Auth (`X`), and full-screen Account Menu (`X`) replace Row 1+2 with their own compact 52px contextual header and hide the 5-tab dock so users stay focused.

### 5.4 Floating `Search markets` Pill

- Anchored `12px` above the 5-tab dock (`bottom: calc(64px + env(safe-area-inset-bottom) + 12px)`), full width minus `16px` horizontal padding (`mx-4 h-12 rounded-full`).
- Uses `.glass-modal` surface with subtle border and `Search` icon + placeholder (`Search markets`).
- **Visible on:** `For You`, `Browse Markets`, `Live`, Category Landings (`Culture`, `Sports`, etc.), `Social`.
- **Hidden on:** Scroll-down past threshold (reappears on scroll-up), inside Market Detail / League Drill-Down / Auth / Account, when any bottom sheet or modal is open, or when the soft keyboard is open.
- **Tap action:** Opens **Search Overlay Sheet** (full-screen `MobileBottomSheet`) with auto-focused `16px` search box, category quick-chips, `Recent searches` (`localStorage`), and live debounced results using `GET /api/markets/browse`.

---

## 6. Screen-by-Screen Mobile Specifications

### 6.1 Home / `For You` (`/` — Ref #7, #8, #9, #12)

```
┌─────────────────────────────────┐
│ ≡   esekoko      [+RWF]  [🔔]  │  52px
│ FOR YOU  Sports  Culture  Econ… │  42px (collapses on scroll down)
├─────────────────────────────────┤
│ ┌──────────────────────────┐ ┌─ │
│ │ Featured Market Title    │ │  │  Hero Carousel (88vw peek)
│ │ [sparkline chart]        │ │  │
│ │ [YES 64% · 1.56x] [NO 36%]│ │  │
│ │ 1.4M RWF vol · 💬 48     │ │  │
│ └──────────────────────────┘ └─ │
│            ● ○ ○ ○              │
│ ┌─────────────────────────────┐ │
│ │ Getting started (2 of 4)  > │ │  Compact onboarding card
│ │ ████░░░░░░░░                │ │  (hides once complete)
│ └─────────────────────────────┘ │
│ Recent visits                   │
│ ┌──────────────┐ ┌───────────┐  │  Horizontal snap rail
│ │ APR vs Rayon │ │ CPI Dec   │  │  (localStorage, max 10)
│ └──────────────┘ └───────────┘  │
│ Active today                    │
│ ┌──────────────┐ ┌───────────┐  │  Calm sparkline cards
│ └──────────────┘ └───────────┘  │  (no countdown ring!)
│ Featured discussions            │
│ ┌──────────────────────────┐ ┌─ │  Horizontal Social snippets
├─────────────────────────────────┤
│  (  🔍  Search markets       )  │  Floating pill (scroll-aware)
├─────────────────────────────────┤
│ Explore  Live  [Dep]  Port  Soc │  5-tab dock + safe area
└─────────────────────────────────┘
```

- **Preserve:** Real live market data from backend, existing `MarketCard` pricing/multiplier formatting, `Africa/Kigali` dates, eSokoko Yes/No coloring.
- **Change:** Add hero carousel, compact onboarding card (`Verify phone`, `Pick username`, `Watch a market`, `Place first trade` — dismissible once done), `Recent visits` rail (`localStorage`), `Active today` horizontal cards, `Featured discussions` rail. Remove fixed top inline search bar on `<768px`.
- **Empty / Loading / Error:** Skeleton cards matching exact hero/rail heights; `Recent visits` section hides completely when empty (zero blank box).

### 6.2 `Live` Feed (`/markets?live=1` — Ref #14)

- **Top icon filter strip:** Horizontal app-icon tiles (`All`, `Football`, `Basketball`, `Economy`, `Weather`, `Culture`) with `52×52px` rounded-square icon containers and `1.5px` `--primary` active border.
- **Feed cards:** Prioritizes `game.status === 'live'` fixtures first (red dot `LIVE · 23' · 1ST` + live score + outcome rows with multiplier & Yes/No pills), followed by high-activity markets closing within 24 hours.
- **Contextual `Combo` pill:** Centered floating pill (`bottom: calc(64px + 12px + 48px + 12px + safe-area)`) **ONLY** when Sports filter is active and combo-eligible fixtures exist. Hidden on all non-Sports filters.
- **Empty state:** When zero games are currently in play, show a calm *"No live fixtures right now"* card with next scheduled kickoff times (`Africa/Kigali`) and a **`Browse all markets`** button.

### 6.3 `Browse Markets` (`/markets` — Preserves Existing Completed Work)

- **Preserve:** Single-row filter toolbar (`Trending`, `Frequency`, `Categories`, `...`), lazy-loaded `GET /api/markets/browse` pagination (`Load more` / IntersectionObserver sentinel), exact `MarketCard` grouping rules, NO `Prediction / Trader` toggle, NO non-Sports `Combo` button.
- **Change:** Remove fixed inline search input on `<768px` (handled by floating `Search markets` pill); tapping `Trending`, `Frequency`, `Categories`, or `...` opens **`MobileBottomSheet`** (`auto` height) on `<768px` instead of edge-risky `absolute` dropdown menus. Bump toolbar chips from `h-10` to `44px` minimum vertical touch zone (via padding/container).

### 6.4 Non-Sports Category Landing Pages (`Culture`, `Economy`, `Weather & farming`, `Finance`, `Companies`, `Tech & business` — Ref #15)

All 6 non-Sports categories share **one unified template** (`CategoryLandingMobileLayout`) — zero special-case divergence:

- **Header:** Persistent `MobileAppHeader` with category strip auto-centered on the active category.
- **Featured series/topics strip (optional when ≥2 event groups exist):** Horizontal peeking cards showing series title + `N markets` count (e.g., `Kigali Music Awards · 6 markets`, `NISR CPI 2026 · 4 markets`).
- **2-Row Compact Subcategory Icon Pill Grid (`CategorySubtopicPillGrid`):** Horizontally scrollable 2-row grid of rounded pills (`h-11`, icon + label, e.g., for Culture: `All`, `Movies`, `Music`, `Awards`, `Art`, `Education`, `Collectibles`). Active pill fills with `--text` / `--primary` contrast. Selecting any pill filters strictly to that subcategory (preserving the recent subcategory filtering fix!).
- **Single-row filter toolbar:** Reuses `CategoryFilterToolbar` (`Trending` / `Frequency` / `Status` → opens `MobileBottomSheet` on `<768px`). **NO** `Prediction / Trader` toggle. **NO** `Combo` button.
- **`Markets` list:** Stacked event-grouped `MarketCard`s with lazy loading.

### 6.5 `Sports` Category Landing + League Picker Sheet + League Drill-Down (Ref #10, #16, #17)

- **Default landing:** Preserves **`All`** selected by default (never jumps directly into Rwanda Premier League!).
- **Horizontal League Icon Rail:** Scrollable row of circular/rounded-square league buttons (`All`, `RPL`, `NBA`, plus any future enabled leagues) terminating with a **fixed circular `≡` button** (`44×44px`).
- **League Picker Bottom Sheet (Ref #10):** Tapping `≡` opens `MobileBottomSheet` (`half` snap) titled `Sports`, listing full-width `52px` rows with league icon + name + open fixture count + `>` chevron.
- **League Drill-Down (`← RPL`, `← NBA` — Ref #17):**
  - Replaces `MobileAppHeader` and **hides 5-tab dock**.
  - Top bar: `[ ← (44×44) ]  [ League Name ]  [ Standings/Trophy (optional) ]  [ Search 🔍 (44×44) ]`.
  - Underline sub-tabs (dynamically populated from available market types so there are zero empty tabs): e.g., `Games | Futures`.
  - **2-row horizontal scrollable team-logo chip rail** built on existing `SportsLogo` registry (`APR`, `RAY`, `AS K`, `LAL`, `BOS`, …) — tapping toggles team filter with instant local feedback.
  - Date-grouped matchup cards (`Today`, `Thu, Jan 2`, `Fri, Jan 3` in `Africa/Kigali`).
  - Optional floating **`Combo`** pill pinned at bottom (`pb-safe`) **only** when the selected league supports multi-leg combos.

### 6.6 Market / Event Detail (Binary & 3-Way/Multi-Outcome — Ref #1, #2, #3, #4)

```
┌─────────────────────────────────┐
│ [KC 79%/22%] [BUF 92%/9%] [NO…] │  Sibling Ticker Strip (Sports)
├─────────────────────────────────┤
│ [←]                    [☆] [↑]  │  44×44 circular buttons
│              RPL                │  Category / league kicker
│      APR FC vs Rayon Sports     │  Visible mobile <h1>!
│  [Logo]    Sat, Jan 3    [Logo] │  Kickoff / close date (Kigali)
│            18:00 CAT            │
│ ┌─────────────────────────────┐ │
│ │      Dual Step-Line Chart   │ │  UnifiedMarketChart
│ │             APR 58% / RAY 24│ │  (YES blue, NO red/magenta)
│ └─────────────────────────────┘ │
│  1.2M RWF vol    1H 1D 1W ALL   │  Timeframe tabs
│  [ APR · 58% ]  [ RAY · 24% ]   │  Wide bottom outcome CTAs
│       1.72x          4.17x      │  (or Draw row for 3-way)
│  ─────────────────────────────  │
│  [ Get the conversation started ]│  Inline comment trigger
│  Markets (3 outcomes)           │  Tap row → OutcomeDetailSheet
│  • APR FC          58%   [Yes]  │
│  • Draw            18%   [Yes]  │
│  • Rayon Sports    24%   [Yes]  │
│  Order book & rules  >          │  Opens OutcomeDetailSheet
│  Discussion                     │  SocialFeed scoped to event
└─────────────────────────────────┘
```

- **Scrolled Sticky Header (Ref #3 background):** Once the hero matchup/title scrolls past `110px`, a compact `56px` glass bar smoothly pins at top: `[ ← ] [ Matchup title / truncated question ] [ ↑ ]` plus optional mini score/chance line (`APR 58% · Draw 18% · RAY 24%`).
- **Critical fixes included:**
  - Make `<h1>` visible on mobile (removes `hidden sm:block` from `UnifiedMarketHeader`).
  - Upgrade all action buttons (`back`, `watch`, `share`, `alert`) from `32px` to **`44×44px`**.
- **Binary vs. 3-Way / Multi-Outcome:**
  - Binary (`NBA`, single economics/culture question): 2 side-by-side wide pill CTAs at bottom of hero (`Yes · 62%` blue `#1763D6` / `No · 38%` red/magenta `#D92D20`/`#C22F6B`, always with text labels!).
  - 3-Way Football (`RPL`) & Multi-Outcome (`Weather`/`CPI`/`Culture`): Hero shows clean chart + stacked tappable outcome rows. Tapping an outcome name opens **`OutcomeDetailSheet`**; tapping a `Yes`/`No` pill opens **`BetTicket` sheet** directly.
- **Anchored `Combo` bar:** Strictly **Sports-only** and only when combo builder applies.

### 6.7 `OutcomeDetailSheet`: `RULES | ORDER BOOK | CHART` (Ref #3, #4)

A single `MobileBottomSheet` (`full` = `90dvh`, starting at `half` = `62dvh` when opened from a row, expandable by drag):
- **Header:** Drag handle + selected outcome title (`APR FC`, `Above 25mm`, etc.) + subtle `X` button (`44×44px`).
- **Underline tabs:** `RULES | ORDER BOOK | CHART`.
  - **`CHART` tab:** Large `Yes XX%` readout (in `--yes` color, with clear `Yes` label), volume + open interest line, `UnifiedMarketChart` (touch-scrub crosshair!), bottom timeframe selector (`1H 3H 6H 1D 1W 1M ALL`).
  - **`ORDER BOOK` tab:** Segmented **`YES XX% | NO YY%`** toggle (`--yes` blue active for Yes, `--no` red/magenta active for No). 3-column compact table (`Price | Shares | Total`) reusing `KalshiOrderBookDrawer` depth calculation, red ask bars above `Last traded` divider (with RWF/Shares units toggle), green/blue bid bars below. **Pinned bottom dual CTA bar (`Buy Yes XX% | Sell Yes YY%`)** directly triggers `BetTicket` sheet with price pre-filled!
  - **`RULES` tab:** Resolution source badge, plain-language resolution criteria, closing time & expected publication time (`Africa/Kigali`), dispute/cancellation policy, and direct link to full `/legal/rules`.

### 6.8 `BetTicket` Bottom Sheet

Wraps the existing `frontend/src/components/BetTicket.tsx` (`isSheet={true}`) inside `MobileBottomSheet`:
- **Header:** Outcome logo/icon + question title + **`Buy | Sell`** underline tabs + **`RWF | Contracts | Limit`** compact selector.
- **Side toggle:** Crisp dual pills with text labels — **`Yes · XX RWF`** (`#1763D6`) vs. **`No · YY RWF`** (`#D92D20`/`#C22F6B`).
- **Amount entry:** Large `20px` tabular-nums input (`16px+` prevents iOS auto-zoom) + 4 quick preset chips (`1,000 / 5,000 / 10,000 / 25,000 RWF` or `10 / 25 / 50 / 100` contracts, `h-11` each).
- **Order options (Limit mode):** Clean price stepper (`- / +` `44×44px`) + `GTC | IOC | FOK` selector.
- **Summary box:** Reuses `TicketSummaryBox` (available balance, avg price, fees, max payout in RWF).
- **Sticky footer (tracks `visualViewport` above soft keyboard + `.pb-safe`):** Full-width `52px` primary submit button (`Buy Yes · 5,000 RWF`). If balance is insufficient, inline amber helper + **`Add funds`** link opens Deposit Sheet cleanly without wiping the order draft!
- **Confirmation & error feedback:** Inline confirmation view (with `View position` & `Done` actions) or crisp inline error banner — never `window.alert`.

### 6.9 `Social` Hub (`/social` — Ref #5, #11)

- **Top bar (replaces `MobileAppHeader` Row 2):** **`Feed ▾ | Chats`** toggle left (where `Feed ▾` switches `Feed` / `Profile`), circular **Trophy** button (`Leaderboard`, `44×44px`) + user **Avatar** (`Profile`, `44×44px`) right.
- **Filter pill rail (`Feed` tab):** Horizontal scrollable pills (`All | Following | Sports | Culture | Economy | Weather | Finance`).
- **Post & trade cards:** Vertical thread connector line, avatar (`40px`, optional `+` follow badge), handle + timestamp (`Africa/Kigali`) + `...` menu (`44×44px` hit box), text body, embedded **Position Card** (truthful RWF cost / current value / payout / leg status), clean action row (`♡ Like`, `💬 Reply`, `↑ Share` — all `44px` tall tap targets).
- **Floating Green `+` Compose FAB:** `56×56px` circular `--primary` button anchored right (`right-4`), positioned `12px` **above** the floating `Search markets` pill (`bottom: calc(64px + 12px + 48px + 12px + env(safe-area-inset-bottom))`). Hides when scrolling down rapidly or when a sheet/keyboard is open; reappears on scroll up.
- **Modals converted to `MobileBottomSheet`:** Composer (with market/position picker & GIF picker), Reply sheet, Report sheet.

### 6.10 Account Full-Screen Menu (`AccountDrawer` — Ref #6, #13)

Already very close to reference #6! Refinements:
- Circular `X` (`44×44px`) top-left; user display name, handle & avatar top-right.
- **3 rounded-square quick-action tiles** (`min-h-[88px]`): `Transfers` (`/wallet`), `Suggest` (`/suggestions`), `Deposit` (accent mint/emerald fill, opens Deposit Sheet).
- **Full-width navigation rows (`min-h-[52px]`, icon + label + `>` chevron):**
  - `Trade settings` (only real supported options — `oneClick` toggle, default unit `RWF/Contracts`, **no** deprecated Prediction/Trader toggle)
  - `App settings` (theme: Light/Dark/System, language: `EN / FR / RW`)
  - `Watchlist`
  - `Your activity` (`/portfolio`)
  - `Account & security` (`/account` — phone verification status, change password)
  - `Notification settings` (price alert push toggle)
  - `Resources` (`/help`, `/legal/rules`, `/legal/responsible-play`)
  - `Get help` (`/help`)
  - Divider + **`Log out`** (`--no` red text, triggers confirmation sheet).

### 6.11 Notifications Sheet, Dialogs & Popovers

- **`NotificationsDrawer`:** Below `768px`, render as a `MobileBottomSheet` (`90dvh`) instead of a slide-from-right drawer. Keep `Feed | Price Alerts` segmented tabs. Upgrade close button from `32px` to **`44×44px`**, and alert Pause/Play/Rearm/Delete buttons from `28px` to **`40×40px` min (`44×44px` hit zone)**.
- **Dialogs & Confirmations:** Reuse `ConfirmModal` styled as `MobileBottomSheet` (`auto` snap) on `<768px` (cancel order, log out, delete alert, discard draft). Keep desktop centered modal intact at `md:`.
- **Popovers (`Sort`, `Frequency`, `Categories`, `More`):** Render as anchored floating menus on desktop (`md:`) and automatically upgrade to `MobileBottomSheet` (`auto` snap) on `<768px` via a single `ResponsivePopoverSheet` wrapper.

### 6.12 `Portfolio` (`/portfolio`), `Wallet` (`/wallet`) & `Deposit` Sheet

- **`Portfolio`:** Top summary card (Portfolio value, Cash available, Unrealized P&L in RWF — tabular-nums). Segmented tabs: `Positions | Open Orders | History`. Tappable rows open Market Detail or quick-exit `BetTicket` sheet. Convert secondary modals (`PortfolioView.tsx:2058/2137`) to `MobileBottomSheet`.
- **`Wallet`:** Clear RWF balance, quick **`Deposit`** / **`Withdraw`** buttons (`48px` height), calm ledger history list with filters (`All | Deposits | Trades | Settlements`), and clear play-money disclaimer badge matching eSokoko mode.
- **`Deposit` Bottom Sheet:** Triggered by center dock **`Deposit`** pill, Account tile, or `BetTicket` insufficient-balance link. Wraps `DepositModal` in `MobileBottomSheet` with MTN MoMo / Airtel Money logos (`PaymentLogos.tsx`), preset amount pills, `16px` phone/amount inputs, keyboard avoidance, and clear confirmation state.

---

## 7. Scroll Behaviour & Contextual Controls State Machine

Managed globally by a single `MobileScrollChromeProvider` (`useScrollDirection` hook) so headers, floating search pill, FAB, and `Combo` pill never drift out of sync or flicker.

### 7.1 Thresholds & Hysteresis Rules

| Parameter | Value | Purpose |
|---|---|---|
| Top safe zone (`topZonePx`) | `64px` | Chrome is **always visible** near the top of the page. |
| Hide threshold (`hideDeltaPx`) | `48px` continuous scroll down | Prevents accidental hide on tiny thumb nudges. |
| Reveal threshold (`revealDeltaPx`) | `28px` continuous scroll up | Reappears snappily when the user signals intent to navigate or search. |
| Cooldown / deadband | `8px` | Filters iOS Safari rubber-band bounce and sub-pixel jitter. |
| Transition | `transform 220ms cubic-bezier(0.16, 1, 0.3, 1)` | GPU-composited `translateY` only (no layout-thrashing `height` animation). Respects `prefers-reduced-motion`. |

### 7.2 Element Behaviour Matrix

| Element | At Top (`scrollY ≤ 64`) | Scrolling Down (`> 48px`) | Scrolling Up (`> 28px`) | Sheet / Modal Open | Input Focused (Keyboard) | Market Detail / Drill-Down |
|---|---|---|---|---|---|---|
| **Header Row 1** (`≡ logo Bell`) | Visible | Visible (compact `52px`) | Visible | Dimmed/inert | Visible | Replaced by contextual `←` header |
| **Header Row 2** (Category strip) | Visible | **Hidden** (`-translate-y-full`) | **Visible** | Frozen | Frozen | Hidden |
| **Matchup Collapsed Header** | Hidden | **Visible** (`scrollY > 110`) | Hidden when hero returns | Frozen | Frozen | Active on Market/Event Detail only |
| **Floating `Search markets` pill** | Visible | **Hidden** (`translate-y-24 opacity-0`) | **Visible** | **Hidden** | **Hidden** | Hidden |
| **Social `+` Compose FAB** | Visible | **Hidden** (slides down with pill) | **Visible** | **Hidden** | **Hidden** | Social `Feed` tab only |
| **Sports `Combo` Floating Pill** | Visible (Sports only) | **Compact / slides to dock edge** | Visible (Sports only) | **Hidden** | **Hidden** | Sports pages & Sports live/detail only |
| **5-Tab Bottom Dock** | Visible | Visible (never hides) | Visible | Dimmed behind sheet | **Hidden** | Hidden on Detail, Drill-Down, Auth |

> **Why never hide the 5-tab dock?** Hiding bottom navigation mid-scroll disorients first-time mobile traders. Collapsing Header Row 2 + hiding the floating search pill already reclaims **`~102px`** (`~12%` of an `844px` phone) while keeping primary navigation predictable.

---

## 8. Dedicated Mobile Authentication Design (Phone Primary + Disabled Google Sign-In)

### 8.1 Core Auth Constraint (Non-Negotiable)

- **Phone number remains the PRIMARY authentication identifier** across registration, login, phone verification, and password reset.
- Preserve all existing backend endpoints untouched:
  - `POST /api/register` (`app/main.py:2714`)
  - `POST /api/login` (`app/main.py:2733`)
  - `POST /api/phone-verification/start` (`app/main.py:2746`)
  - `POST /api/phone-verification/verify` (`app/main.py:2785`)
  - `POST /api/password-reset/request` (`app/main.py:2802`)
  - `POST /api/password-reset/confirm` (`app/main.py:2843`)
  - `POST /api/logout` (`app/main.py:2976`)
  - `GET /api/me` (`app/main.py:2995`)
- **Google Sign-In is designed visually AND architected technically, but MUST remain DISABLED (`VITE_GOOGLE_AUTH_ENABLED=false`)** until explicitly enabled. No live Google OAuth credentials, redirects, or account creation bypasses are enabled in this phase.

### 8.2 Mobile Entry Splash (`/auth` initial screen on `<768px` — Ref #19)

```
┌─────────────────────────────────┐
│                                 │  Full-bleed gradient:
│            esekoko              │  #00875F → #06281C (100dvh)
│                                 │
│      Trade on economics         │  Rotating EN/FR/RW topics:
│      (Sports · Weather ·        │  economics, sports, weather,
│       Culture · Finance)        │  culture, finance
│                                 │
│  ┌───────────────────────────┐  │
│  │ G  Continue with Google   │  │  DISABLED state (55% opacity)
│  │        Coming soon        │  │  aria-disabled="true"
│  └───────────────────────────┘  │
│  ┌───────────────────────────┐  │
│  │ Create account with phone │  │  PRIMARY CTA (white/ink pill)
│  └───────────────────────────┘  │
│  ┌───────────────────────────┐  │
│  │  Have an account? Log in  │  │  Outlined secondary button
│  └───────────────────────────┘  │
│   18+ · Terms · Privacy · Rules │  Safe-area bottom inset
└─────────────────────────────────┘
```

- Uses `min-h-[100dvh]` with bottom-pinned stack (`pb-safe`).
- Desktop (`≥768px`) keeps existing split-panel `AuthView` layout unchanged.
- Tapping the disabled Google button does **not** trigger a popup or dead network call; it shows a subtle calm helper line (*"Google sign-in is coming soon. Use your phone number for now."*).

### 8.3 Minimalist Phone Login & Registration Flows (Ref #18)

- **Sign In (`/auth/signin`):**
  - Top bar: circular `X` (or `←` back to splash) (`44×44px`).
  - Heading: **`Welcome back to esekoko`** (Schibsted Grotesk, bold `26px`).
  - Outlined `52px` inputs (`16px` font size to prevent iOS zoom):
    - **Phone number** (`+250` prefix chip, `inputMode="tel"`, auto-formats Rwandan digits `07X XXX XXX`).
    - **Password** (with `44×44px` show/hide eye toggle).
  - Inline bullet error messages directly below the invalid field (red border `#D92D20`, calm actionable text).
  - Bottom-pinned action stack (rides above soft keyboard via `visualViewport`):
    - **`Forgot your password?`** emerald link → `/auth/reset`.
    - Optional compact **`G  Continue with Google · Coming soon`** disabled outlined row (controlled by same flag).
    - Full-width **`52px` primary `Log in` button** (`--primary`).
- **Create Account (`/auth/signup`) — calm 2-step mobile flow:**
  - Step 1: Phone number + Display name/handle + Password + 18+ Terms confirmation checkbox (`44px` hit row).
  - Step 2: SMS / Phone Verification OTP (`inputMode="numeric"`, `autoComplete="one-time-code"`, 6-digit boxes, respects existing `smsMode` health check and resend cooldown timer).
- **Password Reset (`/auth/reset`):** Same minimal visual shell — phone input → verification code → new password.

### 8.4 Future-Ready Google Sign-In Architecture (Disabled by Default)

To avoid refactoring auth when Google Sign-In is later approved:
- **Feature flag:** `VITE_GOOGLE_AUTH_ENABLED` (default `false`) + server-side `GOOGLE_AUTH_ENABLED` (default `false`). Server also exposes `auth_providers: { phone: true, google: false }` on `GET /api/health` (or `/api/auth/providers`) so frontend never drifts from backend capability.
- **Reusable component:** `<DisabledOAuthButton provider="google" enabled={false} ... />` renders clean disabled state with `aria-disabled="true"` and accessible tooltip/inline note.
- **Planned future backend endpoints (DO NOT implement until enabled):**
  - `GET /api/auth/google/start` (generates PKCE + state bound to browser cookie)
  - `GET /api/auth/google/callback` (verifies Google ID token, enforces `SameSite=Lax/None` iframe-safe session cookie, maps `sub` to `user_auth_identities` table)
- **Account-linking rule (for future activation):**
  - Phone remains required as the verified settlement/MoMo phone before real-money deposits or withdrawals.
  - A Google sign-in matching an unlinked account prompts the user to **link or verify their phone number** rather than creating duplicate unverified wallets.
  - Existing password/phone login users can optionally link Google from `Account & security` — never overwriting their phone primary identifier.

---

## 9. Reusable Mobile Design System & Component Specifications

### 9.1 Token & Z-Index Layering Stack (Builds on `frontend/src/index.css`)

| Layer | Z-Index | Components | Notes |
|---|---|---|---|
| Base page content | `z-0` – `z-10` | Cards, charts, feeds | Respects `--bg`, `--surface`, `--line` |
| Sticky page header / ticker | `z-30` | `MobileAppHeader`, `MatchupTickerStrip`, collapsed detail header | `.glass-bar` (reduced mobile blur) |
| Floating discovery controls | `z-35` | `FloatingSearchPill`, Social `+` FAB, Sports `Combo` pill | Translates out on scroll-down or sheet open |
| Bottom navigation dock | `z-40` | `MobileBottomDock` (5-tab) | `.glass-dock` + `.pb-safe` |
| Sheet / drawer backdrop | `z-50` | `.glass-backdrop` | Dims background, locks body scroll |
| Bottom sheets & drawers | `z-55` | `MobileBottomSheet`, `AccountDrawer`, `SearchOverlay` | `.glass-drawer` / `.glass-modal` |
| Nested confirm / toast | `z-60` – `z-70` | `ConfirmModal`, `ToastViewport` | Toasts sit safely above sheets/dock |

### 9.2 Color & Typography Discipline (`esekoko-brand/BRAND.md`)

- **Light / Dark parity:** Reuse CSS variables `--bg`, `--surface`, `--surface-subtle`, `--field`, `--line`, `--text`, `--muted`, `--primary` (`#00875F` light / `#2EE6A6` dark), `--yes` (`#1763D6`), `--no` (`#D92D20` / `#C22F6B`).
- **Rule:** Green is **brand/action/primary only** (CTAs, active tabs, Deposit tile, chart volume neutral accent). **`Yes` is ALWAYS blue (`--yes`) with explicit text `"Yes"`**, and **`No` is ALWAYS red/magenta (`--no`) with explicit text `"No"`**.
- **Mobile type scale:** Screen `<h1>` `22–26px` bold (`tracking-tight`), Section heading `16–18px` bold, Card title `14px` bold, Body/input **`16px`** (inputs strictly `≥16px` to eliminate iOS auto-zoom), Meta/labels `12px` (`11px` floor only for compact uppercase tags), prices/volumes always **`tabular-nums`**.

### 9.3 Component Inventory: Reuse vs. Refactor vs. Create New

| Status | Component / Hook | Proposed Responsibility & Key Props |
|---|---|---|
| **CREATE** | `MobileBottomSheet` | Unified draggable sheet (`open`, `onClose`, `title`, `snapPoints: ['auto'\|'half'\|'full']`, `initialSnap`, `headerActions`, `footer`, `testId`). Handles drag physics, backdrop, scroll lock, focus trap, `Escape`, `visualViewport` keyboard offset, `.pb-safe`. |
| **CREATE** | `MobileScrollChromeProvider` & `useScrollDirection` | Single source of truth for scroll state (`chromeVisible`, `isCollapsedDetail`, `setOverlayOpen`, `setInputFocused`, `resetChrome`). Uses thresholds from Section 7. |
| **CREATE** | `MobileBottomDock` | 5-tab mobile dock (`Explore`, `Live`, `Deposit`, `Portfolio`, `Social`) with `aria-current="page"`, live dot indicator, raised center `Deposit` action, `.pb-safe`. |
| **CREATE** | `MobileAppHeader` | Mobile 2-row header (`≡`, wordmark, `+RWF`/Suggest pill, Bell + scroll-aware horizontal category strip). |
| **CREATE** | `FloatingSearchPill` + `SearchOverlaySheet` | Bottom thumb-zone search trigger opening full-screen `MobileBottomSheet` backed by debounced `GET /api/markets/browse`. |
| **CREATE** | `CategorySubtopicPillGrid` | Reusable 2-row horizontal scrollable pill grid with icons (`items`, `selectedKey`, `onSelect`). Shared by ALL 6 non-Sports categories. |
| **CREATE** | `MatchupTickerStrip` | Top horizontal scrollable strip of sibling fixtures inside Sports Market/Event Detail (`games`, `activeId`, `onSelect`). |
| **CREATE** | `OutcomeDetailSheet` | Unified `RULES \| ORDER BOOK \| CHART` bottom sheet wrapping `UnifiedMarketChart`, `KalshiOrderBookDrawer`, and rules view with pinned `Buy / Sell` footer. |
| **CREATE** | `SportsLeaguePickerSheet` | `MobileBottomSheet` listing configured leagues (`All`, `RPL`, `NBA`, future leagues) with icon, count, chevron. |
| **CREATE** | `MarketHeroCarousel` + `RecentVisitsRail` | Horizontal snap carousels with right-edge peek and `localStorage` visit tracker (max 10 items). |
| **CREATE** | `MobileAuthSplash` + `DisabledOAuthButton` | Full-bleed green mobile entry splash + flag-gated disabled Google button (`aria-disabled="true"`). |
| **CREATE** | `ResponsivePopoverSheet` | Wrapper rendering floating popover on `md:` and `MobileBottomSheet` (`auto`) below `768px`. |
| **REFACTOR** | `UnifiedMarketHeader` | Remove `hidden sm:block` on `<h1>`; increase all action buttons from `h-8 w-8` to `h-11 w-11` on mobile (`sm:h-9 sm:w-9`). |
| **REFACTOR** | `MarketCard` | Increase watch button hit area to `44×44px` on mobile; ensure clean compact spacing on `360px` screens. |
| **REFACTOR** | `CategoryFilterToolbar` | Wrap dropdown menus in `ResponsivePopoverSheet`; ensure `h-11` (`44px`) tap height on mobile. |
| **REFACTOR** | `NotificationsDrawer` | Render inside `MobileBottomSheet` on `<768px`; enlarge close (`44px`) and alert actions (`28px → 40–44px`). |
| **REFACTOR** | `AccountDrawer` | Enforce `≥52px` rows and `44px` close button; clean `Trade settings` (no deprecated Prediction/Trader toggle). |
| **REFACTOR** | `SocialHubView` | Add `Feed ▾ \| Chats` header, floating `+` compose FAB above search pill, convert centered modals to `MobileBottomSheet`. |
| **REFACTOR** | `PortfolioView` & `WalletView` | Convert secondary centered modals to `MobileBottomSheet`; add keyboard-safe Deposit sheet wiring. |
| **REFACTOR** | `AuthView` | Render `MobileAuthSplash` + minimal bottom-pinned phone-first login/signup below `768px`; preserve desktop layout unchanged. |
| **REUSE AS-IS** | `BetTicket` (wrapped in sheet), `TicketSummaryBox`, `UnifiedMarketChart`, `KalshiOrderBookDrawer` internals, `SportsLogo`, `PaymentLogos`, `CategoryIcon`, `DepositModal` internals, `ConfirmModal`, `ToastViewport` | Already solid, tested, and aligned with eSokoko's backend exchange contracts. |

---

## 10. Phased Implementation Plan, Dependencies & Acceptance Criteria

| Phase | Scope | Dependencies | Key Acceptance Criteria |
|---|---|---|---|
| **P0 — Foundation Shell** | `MobileBottomSheet`, `MobileScrollChromeProvider`, `useVisualViewportInset`, `MobileBottomDock` (5-tab), `MobileAppHeader`, `FloatingSearchPill` + `SearchOverlaySheet`, `ResponsivePopoverSheet`. | None | Zero horizontal overflow at `360/390/430px`; `44×44px` targets on shell controls; header Row 2 & search pill hide/reappear smoothly with no jitter; desktop `≥768px` unchanged. |
| **P1 — Discovery & Categories** | Home `For You` (`MarketHeroCarousel`, onboarding card, `RecentVisitsRail`, `Active today`), `Live` feed view, `CategorySubtopicPillGrid` on all 6 non-Sports categories, Sports league icon rail + `SportsLeaguePickerSheet` + League Drill-Down (`← RPL`, `← NBA`), `BrowseMarketsView` toolbar bottom-sheet upgrade. | P0 | Sports lands on `All` by default; subcategory pills filter strictly; zero `Prediction/Trader` toggle; zero non-Sports `Combo` pill; lazy loading preserved. |
| **P2 — Market Detail & Trading** | Visible mobile `<h1>` + `44px` buttons in `UnifiedMarketHeader`, `MatchupTickerStrip`, scrolled sticky collapsed header, `OutcomeDetailSheet` (`RULES \| ORDER BOOK \| CHART`), `BetTicket` inside `MobileBottomSheet` with keyboard avoidance. | P0 | Full buy/sell/limit order lifecycle works end-to-end against real backend on `390×844`; order book depth readable at `360px`; Yes=blue / No=red+text verified. |
| **P3 — Social, Account, Portfolio & Alerts** | `SocialHubView` mobile top bar + floating `+` compose FAB + sheet modals, `NotificationsDrawer` sheet + enlarged action buttons, `AccountDrawer` polish, `PortfolioView` / `WalletView` / `Deposit` sheet integration. | P0 | No centered modals clipping behind soft keyboard; center dock `Deposit` pill opens Deposit Sheet from any tab; unread badges & mark-read stay synced. |
| **P4 — Mobile Auth & Disabled Google Flag** | `MobileAuthSplash`, minimal bottom-pinned phone login/signup/reset, `DisabledOAuthButton` + `VITE_GOOGLE_AUTH_ENABLED=false` flag + optional server capability field (`auth_providers`). | None (can run independently after P0) | Existing phone registration/login/verification/reset tests pass 100%; Google button visibly disabled with zero network calls or dead links; `16px+` inputs prevent iOS zoom. |

### 10.1 Verification Matrix (Post-Implementation)

- **Frontend unit tests (`npm test`):** New specs for `MobileBottomSheet` (drag/Escape/scroll-lock), `useScrollDirection` (thresholds/hysteresis/lock), `MobileBottomDock`, `CategorySubtopicPillGrid`, `DisabledOAuthButton`.
- **Backend tests (`pytest`):** Existing 52+ marketplace/auth/browse suites must remain green (zero breaking changes to auth or order APIs).
- **Live Playwright browser checks:** Viewports `360×800`, `390×844`, `430×932` (mobile) and `1440×900` (desktop regression check) across light & dark themes, EN/FR/RW strings (checking for long French/Kinyarwanda button wrapping), and full live order placement + cancellation against real backend.
- **Risks & Mitigations:**
  - *iOS Safari momentum scroll jitter:* Mitigate with `8px` deadband + cooldown + `translateY` GPU compositing.
  - *Long FR/RW labels clipping in 5-tab dock or 2-row pills:* Use concise localized labels (`Explorer / Live / Dépôt / Portef. / Social`, verify visually in all 3 locales).
  - *Desktop regression:* Gate mobile-only chrome cleanly with `md:hidden` / `hidden md:*` and verify `1440×900` screenshot diff per phase.
  - *Double scrollbars inside full-height sheets:* Strict `overscroll-behavior: contain` on sheet scroll body + `body` scroll lock.

---

## 11. Preserve vs. Change Summary

| Strictly Preserved | Intentionally Changed (Mobile `<768px`) |
|---|---|
| All backend APIs, double-entry RWF exchange ledger, order matching, settlements | 4-tab bottom dock → **5-tab dock** (`Explore \| Live \| Deposit \| Portfolio \| Social`) |
| Phone-number primary auth, SMS verification, password reset | Boxed mobile auth card → **Full-bleed splash + minimal bottom-pinned phone form** + **disabled Google button** |
| Brand palette (`#08140F`, `#00875F`/`#2EE6A6`, Yes `#1763D6`, No `#D92D20`/`#C22F6B`), Schibsted Grotesk, lowercase `esekoko` | Fixed inline top search bar → **Scroll-aware floating `Search markets` pill + Search Sheet** |
| EN/FR/RW locales, `Africa/Kigali` timestamps, calm copy (no jackpots/urgency) | Permanent 2-row header → **Row 2 collapses on scroll-down, reappears on scroll-up** |
| Desktop `≥768px` / `≥1024px` layouts & completed Browse Markets 3-column grid | Ad-hoc centered modals & right drawers → **Unified `MobileBottomSheet`** |
| Unified non-Sports categories (no `Prediction/Trader` toggle, no non-Sports `Combo`), Sports `All` default landing | Inline order book & hidden mobile `<h1>` → **Visible `<h1>`, `44px` buttons, `RULES \| ORDER BOOK \| CHART` sheet** |

---

## 12. Open Decisions for Review & Approval

Before implementation begins, please confirm or adjust these 5 quick decisions:

1. **5-Tab Bottom Dock Labels:** Confirm **`Explore | Live | Deposit | Portfolio | Social`** (vs. Kalshi's `Invest` label for slot 4).
2. **Header Right Pill Slot:** In place of Kalshi's `Get $25` promo pill, should the compact top-right pill be **`Suggest`** (market ideas), **`+ Funds`** (quick deposit), or **omitted** (keeping just `Bell` since `Deposit` is centered in the dock)?
3. **Sports `Combo` Floating Pill:** Should the floating `Combo` pill appear on mobile inside **Sports Live / Sports Category / League Drill-Down / Sports Matchup Detail** (never on non-Sports categories)?
4. **Disabled Google Sign-In Visibility:** Should the disabled **`Continue with Google · Coming soon`** button be **visible and disabled** on the mobile splash/login screens (as drawn in Section 8), or completely hidden behind `VITE_GOOGLE_AUTH_ENABLED=false`?
5. **Implementation Rollout:** Proceed sequentially **P0 → P1 → P2 → P3 → P4**, or prioritize a specific phase first (e.g., Auth Splash or Market Detail sheets)?

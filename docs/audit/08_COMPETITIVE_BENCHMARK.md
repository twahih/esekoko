# 08 — Competitive Benchmark: eSokoko vs. Kalshi & Polymarket

This benchmark compares eSokoko's **verified actual implementation** against Kalshi (regulated centralized binary CLOB exchange) and Polymarket (high-velocity crypto/web prediction market) without confusing static frontend mockups (`NbaTradeTicket`, Hubs) with working backend capabilities.

---

## 1. Capability Comparison Matrix

| Dimension | Kalshi | Polymarket | eSokoko (Actual Working Backend + Wired UI) | Gap Classification |
|---|---|---|---|---|
| **Contract Model** | Fully collateralized `$1` binary pairs (`1¢–99¢`), YES+NO netting, GTC/IOC/FOK. | Fully collateralized `$1` USDC conditional tokens (`CTF`), split/merge, CLOB (`GTC/FOK/GTD`). | Fully collateralized `RWF 100` integer pairs (`1–99 RWF`), inline pair netting, GTC + IOC (`quick-bets`/`cashout`). Missing resting GTC Sell-to-Close, `FOK`, and `post_only`. | **Essential Gap** (GTC sell, cost basis, cashout cap fix) / **Advanced** (`FOK`, `GTD`) |
| **Order Book & Execution Feedback** | Sub-second WebSocket deltas, full depth L2 ladder, recent trades tape, instant average fill price & fee receipt. | Sub-second WS orderbook, live trade tape, LP rewards, maker rebates. | `GET /api/markets/{id}` L2 depth, `POST /api/quote`, SSE snapshot stream (`markets`). Missing WebSocket delta stream and `recentTrades` from `/api/markets/{id}`. | **Essential Gap** (Real trade tape + accurate portfolio P&L) / **Advanced** (WS deltas) |
| **Portfolio & P&L Accounting** | Entry avg cost, realized P&L, unrealized P&L, settled ledger export, tax statements. | Real-time PnL, closed-position history, entry price, on-chain auditability. | Real-time cash + open order reserve (`engine.reserved()`), ledger CSV. **Broken:** Missing cost-basis storage (`unrealized P&L = 0` on reload) & omits settled `yes=0, no=0` / adjustment rows from `/api/portfolio`. | **Essential Gap** |
| **Sports & Event Depth** | Live NFL/NBA/Soccer moneylines, spreads, totals, player props, multi-leg combos (RFQ). | Multi-outcome events, sports/politics/crypto, social comments, activity feed. | Only core binary markets + **Home Team NBA moneyline** actually trade on backend. Away moneyline, spreads, totals, props, combos, regional leagues, and live chat are **mocked UI only**. | **Essential Gap** (Fix Away win -> `NO`, stop silent mock order toasts) / **Advanced** (Props/Combos) |
| **Market Discovery & Hubs** | Live search, sorting, trending velocity, category hubs (Economics, Weather, Financials, Companies, Sports). | Trending tags, breaking news movers, related markets, leaderboards. | Search/categories over loaded markets; grouped `events`. Weather/Finance/Companies hubs are static mockups (`hubs/*.ts`). | **Essential Gap** (Backend-backed Rwanda/Finance/Weather markets + server pagination) |
| **Resolution & Governance** | Rulebooks, CFTC-supervised contracts, official source links, dispute/clarification notices. | UMA Optimistic Oracle (`OOV2`), bond-based disputes, clarifications, comment threads. | **Strong Differentiator:** 9-state lifecycle, two-admin proposer/approver separation, admin trade conflict check, immutable clarifications, 1-click user dispute filing, append-only SQLite triggers. Missing immutable source snapshot vault. | **Core Strength** (Needs snapshot archival + automated connector verification) |
| **Localization & Mobile Rails** | English, USD bank/card/crypto rails. | Multi-language community, USDC/crypto wallets. | Native **Kinyarwanda / English / French** (`rw`/`en`/`fr`) across UI + market rules + clarifications, integer RWF pricing, and MTN MoMo adapter design (`unverified`). | **Local Moat** (Kinyarwanda + MoMo once verified & completed) |
| **Community & Engagement** | Market idea portal, watchlist, price alerts. | Comments, replies, holder badges, activity tape, leaderboards. | `SuggestionsView`, `PriceAlerts`, and NBA Social Comments exist **only in `localStorage`/React state**. | **Secondary / Product Stickiness** |

---

## 2. Strategic Summary: Essential vs. Advanced Gaps

### Must Fix Before Any Public Launch (Essential)
1. **Honesty in UI-to-Backend Wiring:** Zero fake order confirmations. Either wire Away win (`NO`), Rwanda Finance/Weather/RPL markets to real DB market IDs or disable unbacked trade buttons.
2. **True Position & P&L Accounting:** Store position cost basis, expose full settled + adjustment P&L, return real `recent_trades`, enable GTC Sell-to-Close (`reduce_only`), and unblock position-reducing cashouts.
3. **Operational Reliability & Security:** Non-blocking background workers (`lifecycle_worker`), working `POST` outbound webhooks, session revocation on reset/suspend, real SMS OTP (`Play` -> `Real`), and verified `pytest` suite.

### Competitive Differentiators & Advanced Scope (Post-Core)
- Multi-leg Combo / Parlay RFQ engine.
- Sub-second WebSocket orderbook stream + depth ladders.
- Balldontlie / API-Sports powered Player Props & Regional Leagues (RPL, BK Pro, BAL).
- Automated RWF liquidity/market-making quoting engine fed by BNR/Open-Meteo/Sports probability models.
- PostgreSQL horizontal scaling + EAC cross-border multi-currency/mobile-money expansion.

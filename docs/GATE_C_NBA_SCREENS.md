# Gate C NBA screens

## Connected data and markets

- `GET /api/nba/games` exposes only games ingested from SportScore. The screen
  does not add fallback fixtures, scores, market prices, or volume.
- Each eligible source game gets an idempotent game-winner market in `draft`.
  An admin must bulk-publish drafts and explicitly set the maker's fair price
  and risk settings. Until then, the screen says the market is awaiting
  publication and shows no prices. Published prices and volume come from the
  actual order book and trade records.
- Finished games display `Final` and the away/home final scores; ticket controls
  are omitted.
- The screen shows SportScore attribution and the source's last-updated time.
  Staleness is defined as no live-source update for more than 45 seconds. It
  warns and disables trading for stale games; the API enforces the same gate.

## Live trading and risk

- The scheduled live poll makes one provider request every 20 seconds while
  games are live, and counts attempts toward the daily request cap. The slower
  full sync remains separate.
- Fresh live games may trade before the late-game cutoff. Trading is blocked in
  overtime and in the final two minutes of the fourth quarter. If the source
  reports Q4 but supplies no clock, trading fails closed and the market pauses.
  SportScore responses observed for this release included quarter/status text
  but no game clock, so the exact two-minute boundary cannot be demonstrated
  from those records.
- A lower server-enforced live position cap defaults to 100 contracts and can
  be configured by an admin. Score updates cancel the maker's quotes before
  refreshed quotes are generated.
- Game-market draft publication and determination approvals support bulk
  actions. Determinations still require distinct eligible admins.

## Presentation

- Games are grouped as Happening now, Later today, Tomorrow, then by date in
  Kigali time. Finished games are in Results.
- Team filters, source-backed scores/status, real-book price slots, volume,
  team badges/logos, responsive ticket area, and English/French/Kinyarwanda
  labels are available. The ticket stays on the right on desktop and becomes a
  bottom sheet on phones when a published real price is selected.
- No prices appear for unpublished drafts. The screenshots attached to the task
  response show live source data with drafts still unpublished; they were taken
  from a temporary copy of the local project database with demo-only accounts,
  so no demo account or market trade was added to the source database.

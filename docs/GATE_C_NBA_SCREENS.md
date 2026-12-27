# Gate C NBA screen evidence

## Backend

- `/api/nba/games` serves Esekoko database records only.
- `/api/nba/games/{id}` and `/api/nba/standings` are implemented server-side.
- The app database contains Houston Rockets vs Oklahoma City Thunder as:
  - Home: Houston Rockets
  - Away: Oklahoma City Thunder
  - Final: Houston 102, Oklahoma City 119
  - Sport: basketball
  - League: National Basketball Association
- The `games` table stores normalized team names, provider status, scores,
  freshness and UTC last-updated time.

## Live poll cap

The scheduled live polling job checks the source request count before making
an HTTP request. A successful live poll increments `requests_used_today` and
`last_success`. At the configured request limit, the worker records
`budget_exhausted`, sets source health to `paused`, makes no provider request,
and remains below the cap.

Test: `test_scheduled_live_poll_stops_at_cap` passes.

## UI

The NBA hub:

- Uses `/api/nba/games`, not frontend mock game records.
- Shows loading, empty/unavailable and stale-data states.
- Shows the last successful database update time.
- Shows a visible “Powered by SportScore” link.
- Uses text team names and no team or league logos.
- Provides English, French and Kinyarwanda UI strings.

## Screenshots

- [Desktop NBA hub](/C:/Users/homer/OneDrive/Desktop/isoko/docs/screenshots/gate-c-nba-desktop-verified.png)
- [Phone NBA hub](/C:/Users/homer/OneDrive/Desktop/isoko/docs/screenshots/gate-c-nba-phone-verified.png)

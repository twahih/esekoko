# Gate C NBA screen evidence

## Data and API

- The NBA screen reads game records from `GET /api/nba/games`; it does not render
  local fixture, score, volume, or price mocks.
- The source database contains the 27 December Rockets–Thunder record:
  Houston Rockets at home, Oklahoma City Thunder away, final 102–119.
- Finished games display a final score only. No prices or trading controls are
  shown for source game records.
- Game-linked market trading is rejected by the API at or after scheduled
  tip-off. The API test covers that boundary.
- SportScore live polling increments the daily request count and last-success
  timestamp. The scheduled job stops before making a request at the daily cap;
  `test_scheduled_live_poll_stops_at_cap` covers this.

## NBA presentation

- SportScore attribution is a visible link, and the last-updated time is shown.
- Cached game data is marked stale only after 15 minutes; the notice explains
  that threshold.
- Team and league marks share the default-on logo setting. Turning it off uses
  team-colour text badges instead.
- English, French, and Kinyarwanda labels are available. The app identifies the
  English settlement rules as authoritative and the other language versions as
  drafts for review.
- Unbacked NBA ticket prices and the nonfunctional combo builder are not shown.

## Screenshot evidence

Six current captures (desktop and 390px phone in English, French, and
Kinyarwanda) are attached to the task response. They were captured from the
local frontend preview; its NBA API requests were proxied to the running local
backend and database. These captures are not stored as repository PNGs.

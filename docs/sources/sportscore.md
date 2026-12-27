# SportScore source review

Reviewed: 27 December 2026

Sources:

- Developer page: https://sportscore.com/developers/basketball-api/
- OpenAPI: https://sportscore.com/developers/openapi.yaml
- Terms: https://sportscore.com/developers/terms/

## Limits

SportScore documentation and terms give approximately 10,000 requests per 24
hours per IP and reasonable short bursts. The basketball developer page also
states “about 10,000 requests a day” and asks applications to cache responses
for 60 seconds. The task's cited 1,000-per-day figure is not the current terms
figure; until the provider confirms the applicable deployed limit in writing,
the framework should conservatively assume 1,000 requests/day. This 1,000
assumption must stop enablement at 80% (800 requests) and reserve the remainder
for manual sync.

The developer page says live data is renewed every 60 seconds and individual
games every 30 seconds. It says no push service exists.

## Attribution

Every page/surface rendering SportScore data must visibly show a real,
clickable “Powered by SportScore” link to `https://sportscore.com/`. The exact
terms-approved snippet may be adapted visually, but it must not be hidden,
font-size zero, or on a different page.

NBA UI surfaces must keep attribution visible and must not imply SportScore
ownership or independent verification.

## Caching and storage

Terms allow caching in Esekoko infrastructure and require or recommend
application-side caching. Responses are edge-cached for 60 seconds. Store
received data, fetch time, source URL, payload hash and synchronization status;
provider payloads must be untrusted input.

Only changed raw payloads should be retained if raw payload storage is enabled.
Retain periods must be configurable. Raw evidence referenced by official market
resolution evidence must not be deleted merely by retention policy.

## Commercial use

Terms permit building and monetising applications on top of the API on the free
tier if the visible badge is displayed. Paid/commercial arrangements may be
needed for deployments that cannot display attribution, exceed limits or require
SLA/custom access.

SportScore's terms do not, on their face, expressly ban every prediction or
betting product. They prohibit tools that facilitate match-fixing, illegal
gambling jurisdictions, or conduct prohibited by applicable law or their
jurisdiction, and require use to be lawful. Esekoko play-money use must still
follow Rwanda and deployment jurisdiction requirements; legal/compliance
review is required before real-money or gambling use. SportScore data may be
supporting UI/sync evidence only and must never automatically settle Esekoko
markets.

## Logo rights

The reviewed public pages expose team/competition logo image addresses. The
terms source reviewed does not grant or document a separate logo/license right.
Do not enable provider logos until SportScore or the upstream rights owner
provides sufficiently clear permission. Text team names and provider links are
the safe initial implementation.

## Data accuracy and restrictions

SportScore data is provided as-is and not guaranteed. It must not be sole
source of truth for financial, legal or safety-critical decisions. Raw/API
responses must not be scraped, mirrored or rehosted as a competing feed.
Redistributing bulk datasets is prohibited.

## Endpoints reviewed

- `/api/v1/basketball/live/`
- `/api/v1/fixtures/?sport=basketball&date=YYYY-MM-DD&competition=...`
- `/api/v1/match/?sport=basketball&slug=...` or match id
- `/api/v1/standings/?sport=basketball&slug=national-basketball-association`

Live, fixture and standings HTTP probes on 27 December 2026 returned 200 JSON.
A match-detail probe for an NBA fixture returned 200 JSON.

## Decision

No terms text reviewed explicitly prohibits this play-money, server-side NBA
data integration. Implementation may proceed subject to the attribution,
lawful-use, caching, request-budget and no-logo restrictions above.

## Gate B implementation and request budget

Gate B adds a server-side SportScore basketball provider and Esekoko-owned
NBA database/API routes. It does not create or publish markets or settle them.

For the SportScore NBA fixtures sync, one run uses 9 fixture requests
(yesterday plus today and seven following dates), 1 live request and 1 standings
request: 11 requests/run.

Worst-case full NBA day budget used for review (conservative):

- Fixture sync: 9 requests/run x 4 runs/day = 36.
- Live endpoint: 60 requests/hour x 6 hours = 360.
- Final/detail refresh: 15 NBA games x 2 requests = 30.
- Standings: 1.
- Total: 427 requests/day.

This assumes 15 games, live polling for up to six hours, two detail requests
per game at most, four fixture cycles and one standings call. It excludes
manual-sync reserve and provider retries. The framework's conservative assumed
public budget remains 1,000/day and stops at 80% (800); 427 is below that
threshold, but the actual deployed limit/provider confirmation remains
required before enabling scheduled sync.

## Docker status

Docker Compose configuration could not be runtime-tested in this environment:
the Docker CLI was available but the Docker Desktop Linux engine/pipe was
unavailable. This is unverified until `docker compose up` succeeds and the
clean-checkout browser journey is completed.

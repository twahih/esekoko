# SportScore NBA Integration Inspection

Inspection date: 27 December 2026

## 1. Existing application

- Backend: FastAPI monolith in `app/main.py`.
- Storage: SQLite in `app/db.py`, ordered migrations in `app/migrations.py`.
- Background work: `app/lifecycle.py` and the FastAPI lifespan/lifecycle worker in `app/main.py`.
- Authentication: HttpOnly strict session-cookie authentication and server-side admin authorization.
- HTTP: `httpx` is available in `requirements.txt`.
- Real-time: existing `/api/markets/stream` SSE, frontend `RealtimeClient`, and polling fallback.
- Frontend: React/Vite/TypeScript application in `frontend/`.
- NBA: existing NBA hub and mock data/components under `frontend/src/components/nba/` and `frontend/src/sports/nbaMockData.ts`.

The current NBA UI is mock/source-local UI. No SportScore provider, NBA normalized persistence, NBA backend API, or live NBA adapter was found.

## 2. Missing for a live integration

- Server-side SportScore provider.
- NBA team/game normalized database models and migration.
- Synchronization/cache process.
- Own backend NBA API routes and protected manual synchronization.
- Frontend adapter replacing mock NBA data where genuine data is available.
- Provider attribution in relevant frontend views.
- Provider outage/stale-data handling and tests.

The existing market SSE/polling infrastructure can be reused conceptually, but it is not evidence of provider push or NBA update transport.

## 3. SportScore findings

Sources verified on 27 December 2026:

- Basketball developer page: https://sportscore.com/developers/basketball-api/
- OpenAPI specification: https://sportscore.com/developers/openapi.yaml
- Terms: https://sportscore.com/developers/terms/

Documented endpoints relevant to NBA:

- Live: `/api/v1/basketball/live/`
- Fixtures/results: `/api/v1/fixtures/?sport=basketball&date=YYYY-MM-DD&competition=national-basketball-association`
- Match detail: `/api/v1/match/?sport=basketball&slug=...` or match id
- Standings: `/api/v1/standings/?sport=basketball&slug=national-basketball-association`

Live probes returned HTTP 200 JSON for live, fixtures and standings. A match-detail probe for an NBA game also returned HTTP 200 and included provider id, teams, logos, scores, status, time, competition, venue, statistics, periods and box score.

The fixture and live summary records inspected did not include a match id in the response fields; match detail did include an id. Stable identity should therefore use match detail id/provider slug/url when available rather than names.

SportScore documentation states:

- No API key or sign-up is required for the free public API.
- Anonymous use is subject to approximately 10,000 requests/day/IP and short bursts.
- One named application User-Agent is expected; unnamed programs receive smaller limits.
- Responses should be cached for 60 seconds on the application side.
- Live list refresh is described as 60 seconds and one match as 30 seconds.
- There is no push service.
- A visible “Powered by SportScore” link is required on pages using the data.
- Commercial use is permitted subject to terms and attribution; raw-data resale/feed use is not allowed.
- Times are UTC.
- Box score coverage can be incomplete for smaller competitions.

## 4. Proposed architecture

1. Add a server-side SportScore provider using existing `httpx`.
2. Validate and normalize provider payloads, preserving raw/provider identifiers.
3. Store normalized NBA teams/games and synchronization freshness in SQLite.
4. Reuse the existing asyncio lifespan worker for scheduled fixture/live sync; avoid a new Redis/Celery dependency.
5. Expose only eSokoko-owned `/api/nba/*` routes.
6. Add a protected admin manual-sync action.
7. Replace/mock-gate the NBA frontend data source through an application adapter, not direct browser calls.
8. Use existing polling/SSE concepts for frontend updates where compatible, but do not describe provider polling as push.
9. Keep provider live/third-party data separate from official market evidence and settlement determinations.

## 5. Likely files

Expected implementation scope if approved:

- `app/providers/sportscores.py` or equivalent provider module.
- NBA normalized tables/migrations in `app/db.py` and `app/migrations.py`.
- NBA routes/admin controls in `app/main.py`.
- Provider/backend tests under `tests/`.
- Frontend NBA API adapter/hooks and NBA view updates.
- NBA integration documentation and attribution.

Exact module layout should be confirmed during implementation planning.

## 6. Risks and safeguards

- Provider schema/status changes.
- Provider may include non-NBA competitions on the live endpoint.
- Shared-IP limits in hosted deployments.
- Fixture summary records may not expose stable match ids.
- Provider outages and stale cached data.
- Provider/CORS/browser restrictions must not bypass server-side integration.
- SportScore data must not automatically be treated as authoritative market settlement evidence.
- Existing market creation, matching, collateral, fees, wallet ledger and settlement code must not be modified for this integration.
- No NBA market creation or publication should be implemented unless separately approved.

## 7. Status

This is inspection only. No repository implementation changes were made for the SportScore integration.

Implementation requires explicit approval after review of this report.

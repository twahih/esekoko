# Esekoko v3 Migration Status

Repository root: `C:\Users\homer\OneDrive\Desktop\isoko`

Migration branch: `frontend-v3-migration`

Visual source of truth available locally: `esekoko-markets_v3/`

Target frontend: `frontend/`

## Source reconciliation

The pasted task names `esekoko-markets_frontend_v3`, while this repository
contains `esekoko-markets_v3/`. The latter was used as the visual source and
the v3 application source is installed in `frontend/`.

## Verified

- `npm ci` succeeds.
- `npm run build` succeeds (TypeScript and Vite).
- Frontend Bun integration suite: 10 passed.
- Backend pytest: 87 passed.
- The SSE snapshot test passes through direct ASGI coverage.
- Dedicated auth routes exist and unsigned `/` redirects to `/login`.
- Desktop and 360px login screenshots are in `docs/screenshots/`.
- `docker compose config` succeeds.

## Partial

- Live backend browser verification covered sign-up, signed-in shell, sign-out,
  and unsigned gating.
- Full quote/trade/cash-out/dispute/admin browser matrix was not completed.
- Real-time browser/transport verification is partial; the frontend may attempt
  an unavailable WebSocket and fall back according to its runtime design.

## Blocked

- Docker Compose runtime build/start could not be executed because the Docker
  Desktop Linux engine/pipe is unavailable in this environment.
- No source endpoint integration matrix should be considered complete until
  every route claimed in the v3 adapters is compared against live FastAPI route
  definitions.

## Rollback

Use the repository branch and recovery tag established for the v3 migration.
Do not discard unrelated working-tree changes. Restore the target frontend
from the migration recovery point if required, then rebuild.

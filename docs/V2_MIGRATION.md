# esekoko-markets_v2 migration

## Source of truth

- Visual/UI source: `esekoko-markets_v2/`
- Target: `frontend/`
- Backend authority: repository root `app/`, `app/db.py`, `app/engine.py`,
  `app/main.py`, SQLite, migrations and lifecycle worker.

The v2 source is not copied as a second application. Its React source and public
assets are installed in `frontend/`; repository-specific Vite proxy/build
configuration and backend integration adapters are applied to that target.

## Preserved v2 capabilities

The v2 React UI, components, sports/NBA views, animations, responsive layouts,
English/Kinyarwanda/French strings and mock adapters are retained. 310 keyed
strings are present in exact parity: 53 base JSON entries plus 257
`ExtraMessages` entries.

## Integration status

The target frontend uses backend mode by default, with mock mode available.
Backend adapter work includes cookie sessions, CSRF mutating requests,
snake_case/camelCase transformations, localized market/event fields and
FastAPI market/portfolio/discovery paths. Realtime is SSE-first and uses
`/api/markets/stream`, with HTTP polling fallback.

UI-only suggestions, watchlist, browser-local alerts and unsupported payment
rails remain mock/local and are not represented as live backend operations.

## Verification

- Backend: `87 passed` (current repository suite).
- Frontend: `tsc --noEmit && vite build` passes.
- Clean install: `npm ci --legacy-peer-deps` passes.
- No v2 frontend test runner was present in `package.json`.
- Desktop and 360px browser screenshots are in the session files.

## Dedicated authentication pages

- `/login` — user sign-in page.
- `/signup` — account registration page.
- `/logout` — confirmation and completion sign-out page.
- `/admin/login` — separate administrator sign-in page with TOTP support.

Header and account-menu sign-in/sign-out actions navigate to these pages rather
than using the trading page as a sign-in substitute.

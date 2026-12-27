# Gate A/B evidence

## Security test evidence

Run 28 December 2026:

```text
tests/test_phase6.py::test_password_reset_token_cannot_take_over_another_account PASSED
tests/test_phase6.py::test_demo_codes_are_disabled_by_default_and_admins_cannot_reset PASSED
tests/test_phase6.py::test_admin_actions_require_totp_session PASSED
```

Additional focused live/budget run:

```text
tests/test_integrations.py::test_sportscore_live_job_makes_one_live_request PASSED
tests/test_integrations.py::test_sportscore_live_job_stops_when_budget_is_exhausted PASSED
```

Full backend suite: 94 passed.

## Live-only request

The live-only route is `POST /api/admin/data-sources/{id}/sync/live`. It
calls SportScore's live endpoint once and does not call fixtures, standings,
or match detail. The test mocks all non-live methods to raise and observes
exactly one `sportscore.live()` call.

## Worst-day recalculation

Provider fixtures for 27 December 2026 contained NBA tip-offs from
2026-12-27 00:00 UTC through 2026-12-28 00:00 UTC: a 24-hour fixture span.
The requested 12-14 hour live window must cover a chosen slate, not all NBA
tip-offs on this full day. Using 60-second live polling:

- 12-hour live window: 720 live calls.
- 14-hour live window: 840 live calls.
- 12-hour window with one retry for every call: 1,440 calls (worst-case
  assumption).
- 14-hour window with one retry for every call: 1,680 calls.
- 12-hour window with at most three attempts per call: 2,160 calls.
- 14-hour window with at most three attempts per call: 2,520 calls.

These retry figures assume every call needs the full retry count, which is
unlikely but appropriate for a worst-case planning number. Under the
framework's conservative 1,000/day assumption and 80% stop threshold (800):

- 12-hour successful polling (720) is below 800.
- 14-hour successful polling (840) is above 800 and/or 14-hour polling cannot
  remain enabled for the full window.
- Retry/failed-call scenarios exceed the budget substantially.

When 800 requests are consumed, a live sync request receives HTTP 429, a
`budget_exhausted` run is recorded, data-source health becomes `paused`, and
no provider live call is made. Stored game records are not deleted or rewritten;
their freshness ages and should be displayed stale/unavailable.

## Real live sync

A real server-side SportScore live sync on 28 December 2026 made 1 live request
and stored one NBA game: Houston Rockets vs Oklahoma City Thunder. Stored
provider state was live, 3rd quarter, Rockets 74, Thunder 76. The live payload
had 6 games; 1 was NBA and 5 were non-NBA. The live NBA-only filter stored one
NBA game and did not insert non-NBA games.

NBA.com for 27 December 2026 showed Thunder 76, Rockets 74, live 3rd quarter
4:12. SportScore stores team orientation home=Houston 74 / away=Oklahoma City
76; NBA.com displays Oklahoma City 76 / Houston 74. Status and scores match.
SportScore's tip-off/provider time 2026-12-27T20:30:00+00:00 is
2026-12-27 22:30 in Africa/Kigali (UTC+2). The user requested page is
https://www.nba.com/games?date=2026-12-27.

## Data-source admin screenshots

Existing Gate A screenshots:

- [Desktop settings/run history](/C:/Users/homer/OneDrive/Desktop/isoko/docs/screenshots/gate-a-data-sources-settings-runs-desktop.png)
- [Mobile settings/run history](/C:/Users/homer/OneDrive/Desktop/isoko/docs/screenshots/gate-a-data-sources-settings-runs-mobile.png)

The UI now also renders "Requests used today" on data-source cards.

# Automatic live scheduler evidence

Verified against `isoko.db`, the database used by the running application.

## Automatic runs

| Run ID | Job | Start (Africa/Kigali) | Duration | Requests | Records changed | Outcome |
|---|---|---|---:|---:|---:|---|
| 74 | scheduled-live | 28 Dec 2026 01:30:30 | 1.002 s | 1 | 5 | success |
| 75 | scheduled-live | 28 Dec 2026 01:31:31 | 0.798 s | 1 | 5 | success |
| 76 | scheduled-live | 28 Dec 2026 01:32:32 | 0.688 s | 1 | 5 | success |

Runs 74 to 75 and 75 to 76 were both 60.823 seconds apart.

The live job is set to 60 seconds. The app did not have a repeated-run bug:
there is no startup-only reset loop. Startup resets the live job to due once,
then a successful live poll sets `next_run` to 60 seconds later.

## Scheduler behavior

- While live NBA games are present, `scheduled-live` calls only
  `/api/v1/basketball/live/`, once per run.
- With no live NBA games, the live job backs off to 900 seconds.
- Full source synchronization remains on a 21600-second schedule.
- Provider failures record an error run and back off rather than draining the
  request budget.

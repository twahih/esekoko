# NBA.com home/away comparison

Checked 27 December 2026 against https://www.nba.com/games?date=2026-12-27.

| Game/date | SportScore provider teams | NBA.com teams | Link |
|---|---|---|---|
| Houston/Oklahoma City — 27 Dec 2026 | Houston Rockets vs Oklahoma City Thunder | Oklahoma City Thunder vs Houston Rockets | https://www.nba.com/games?date=2026-12-27 |

For the completed Rockets/Thunder record reported for 27 December 2026:
SportScore normalized home is Houston Rockets and away is Oklahoma City
Thunder, final score 102-119 (Houston 102, Oklahoma City 119).

The providers represent home/away differently in the inspected payload:
SportScore returned `home=Houston Rockets`, `away=Oklahoma City Thunder`, while
NBA.com displayed Oklahoma City first and Houston second. NBA.com's page data
also showed Oklahoma City 76, Houston 74 live in the 3rd quarter. This is a
presentation/home-away orientation check, not proof that a provider identity
field is wrong.

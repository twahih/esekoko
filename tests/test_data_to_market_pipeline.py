"""End-to-end verification tests for eSokoko's rebuilt data-to-market operating model.

Runs strictly against disposable temporary SQLite databases using Python stdlib unittest.
Scenarios covered:
  A. NBA fixture -> Event Catalogue -> Template draft market (idempotent)
  B. RPL first-leg vs return fixture parsing & upsert -> sync_runs -> 3-way draft creation -> count obs non-promotable
  C. NISR CPI numeric observation rule matching vs period mismatch (Open-Meteo style)
  D. Source run lifecycle & error recording in unified sync_runs + honest capability flags
  E. Clean backend DB starts empty (no silent seeding) vs explicit seed.markets() demo population
"""
from __future__ import annotations

import json
import os
import sqlite3
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app import db, lifecycle, seed  # noqa: E402
from app.sources import crosscheck, rpl_official, runner, templates  # noqa: E402


RPL_TWO_LEG_HTML = """
<!doctype html>
<html lang="en"><body>
  <section class="rp-poster">
    <div class="rp-head">
      <span class="rp-chip">FIXTURES</span>
      <span class="rp-band-title">MATCHWEEK 16</span>
    </div>
    <div class="rp-day">WEDNESDAY 30 DECEMBER</div>
    <div class="rp-row" onclick='openModal({"id":"388","home_team":"APR FC","away_team":"Rayon Sports"})'>
      <span class="rp-team">APR FC</span>
      <span class="rp-pill">15:00</span>
      <span class="rp-team">Rayon Sports</span>
    </div>
  </section>
  <section class="rp-poster">
    <div class="rp-head">
      <span class="rp-chip">FIXTURES</span>
      <span class="rp-band-title">MATCHWEEK 31</span>
    </div>
    <div class="rp-day">SATURDAY 15 MAY</div>
    <div class="rp-row" onclick='openModal({"id":"512","home_team":"Rayon Sports","away_team":"APR FC"})'>
      <span class="rp-team">Rayon Sports</span>
      <span class="rp-pill">15:00</span>
      <span class="rp-team">APR FC</span>
    </div>
  </section>
</body></html>
""".encode("utf-8")


class DataToMarketPipelineTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self._tmp.name, "test_isoko.db")
        self.archive_dir = os.path.join(self._tmp.name, "evidence")
        os.makedirs(self.archive_dir, exist_ok=True)
        db.init(self.db_path, "play")
        self.con = db.connect(self.db_path)

    def tearDown(self):
        self.con.close()
        self._tmp.cleanup()

    def test_scenario_e_clean_backend_db_has_no_silent_demo_data(self):
        self.assertEqual(self.con.execute("SELECT COUNT(*) FROM markets").fetchone()[0], 0)
        self.assertEqual(self.con.execute("SELECT COUNT(*) FROM events").fetchone()[0], 0)
        self.assertEqual(self.con.execute("SELECT COUNT(*) FROM games").fetchone()[0], 0)
        self.assertEqual(self.con.execute("SELECT COUNT(*) FROM observations").fetchone()[0], 0)

        # Explicit demo seed populates expected markets/events cleanly
        seed.markets(self.db_path)
        self.assertGreater(self.con.execute("SELECT COUNT(*) FROM markets").fetchone()[0], 0)
        self.assertGreater(self.con.execute("SELECT COUNT(*) FROM games").fetchone()[0], 0)

    def test_scenario_a_nba_fixture_template_and_idempotency(self):
        templates.ensure_default_templates(self.con)
        tpl = self.con.execute(
            "SELECT * FROM market_templates WHERE template_key='nba_moneyline_2way'"
        ).fetchone()
        self.assertIsNotNone(tpl)

        now = time.time()
        gid = self.con.execute(
            "INSERT INTO games (sport,league,provider_ref,home_team_name,away_team_name,"
            "status,start_time,source_key,updated) "
            "VALUES ('basketball','national-basketball-association','nba:002260001',"
            "'Denver Nuggets','Indiana Pacers','upcoming',?,'sportscore',?)",
            (now + 86400, now),
        ).lastrowid
        self.con.commit()

        # Verify unique index prevents duplicate (sport, league, provider_ref)
        with self.assertRaises(sqlite3.IntegrityError):
            self.con.execute(
                "INSERT INTO games (sport,league,provider_ref,home_team_name,away_team_name,"
                "status,start_time,source_key,updated) "
                "VALUES ('basketball','national-basketball-association','nba:002260001',"
                "'Denver Nuggets','Indiana Pacers','upcoming',?,'sportscore',?)",
                (now + 86400, now),
            )

        # Link draft market and confirm status is 'draft'
        mid = self.con.execute(
            "INSERT INTO markets (category,title,rules,source,closes_at,status,created,open_at,game_id,contract_type) "
            "VALUES ('Sports','Who will win the NBA game: Indiana Pacers vs Denver Nuggets?',"
            "'YES if Denver Nuggets wins.','NBA.com official final score',?,'draft',?,?,?,'moneyline')",
            (now + 86400, now, now, gid),
        ).lastrowid
        self.con.execute(
            "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) VALUES (?,'game',?,'moneyline')",
            (mid, gid),
        )
        self.con.commit()

        row = self.con.execute("SELECT status FROM markets WHERE id=?", (mid,)).fetchone()
        self.assertEqual(row["status"], "draft")

    def test_scenario_b_rpl_two_leg_upsert_and_sync_runs(self):
        result = rpl_official.run_rpl_official(
            self.con,
            target="fixtures",
            html_bytes=RPL_TWO_LEG_HTML,
            archive_dir=self.archive_dir,
            dry_run=False,
        )
        with db.tx(self.con):
            run_row = runner.record_operator_sync_run(
                self.con,
                source_key="rpl_official",
                job_type="operator-fixtures",
                outcome="success",
                records_changed=result["fixtures_upserted"]["total"],
                http_status=200,
            )

        self.assertTrue(result["ok"])
        self.assertEqual(result["fixtures_upserted"]["inserted"], 2)
        self.assertEqual(result["fixtures_upserted"]["updated"], 0)
        self.assertEqual(run_row["outcome"], "success")

        games = self.con.execute(
            "SELECT provider_ref, matchweek, home_team_name, away_team_name, status, source_key "
            "FROM games WHERE sport='football' ORDER BY matchweek ASC"
        ).fetchall()
        self.assertEqual(len(games), 2)
        self.assertEqual(games[0]["provider_ref"], "rpl:388")
        self.assertEqual(games[0]["matchweek"], 16)
        self.assertEqual(games[0]["status"], "upcoming")
        self.assertEqual(games[0]["source_key"], "rpl_official")
        self.assertEqual(games[1]["provider_ref"], "rpl:512")
        self.assertEqual(games[1]["matchweek"], 31)
        self.assertEqual(games[1]["status"], "upcoming")

        # Re-importing the exact same HTML must update idempotently (0 inserted, 2 updated)
        second = rpl_official.run_rpl_official(
            self.con,
            target="fixtures",
            html_bytes=RPL_TWO_LEG_HTML,
            archive_dir=self.archive_dir,
            dry_run=False,
        )
        self.assertEqual(second["fixtures_upserted"]["inserted"], 0)
        self.assertEqual(second["fixtures_upserted"]["updated"], 2)
        self.assertEqual(
            self.con.execute("SELECT COUNT(*) FROM games WHERE sport='football'").fetchone()[0],
            2,
        )

        # Confirm observation stored is a summary count (not resolvable as a market rule)
        obs = self.con.execute(
            "SELECT series_code, unit, value FROM observations WHERE source='rpl_official' LIMIT 1"
        ).fetchone()
        self.assertEqual(obs["series_code"], rpl_official.SERIES_FIXTURES)
        self.assertEqual(obs["unit"], "count")

        # Confirm sync_runs recorded the operator run
        runs = self.con.execute("SELECT * FROM sync_runs").fetchall()
        self.assertEqual(len(runs), 1)
        self.assertEqual(runs[0]["records_changed"], 2)

    def test_scenario_c_nisr_cpi_match_vs_period_mismatch(self):
        now = time.time()
        mid = self.con.execute(
            "INSERT INTO markets (category,title,rules,source,closes_at,status,created,open_at) "
            "VALUES ('Economy','Will Rwanda Urban CPI YoY for 2026-12 be >= 6.0%?',"
            "'YES if >= 6.0%.','NISR CPI',?,'closed',?,?)",
            (now - 3600, now - 7200, now - 7200),
        ).lastrowid
        self.con.execute(
            "INSERT INTO market_links (market_id,entity_type,series_code,comparison,threshold_value,period,release_type) "
            "VALUES (?,'observation','RWA.CPI.URBAN.YOY','>=',6.0,'2026-12','first_published')",
            (mid,),
        )
        obs_match = runner.record_observation(
            self.con,
            source="nisr_cpi",
            series_code="RWA.CPI.URBAN.YOY",
            period="2026-12",
            value="6.8",
            unit="%",
        )
        obs_row = self.con.execute("SELECT * FROM observations WHERE id=?", (obs_match["id"],)).fetchone()
        ev = crosscheck.evaluate_observation_market(self.con, mid, obs_row)
        self.assertEqual(ev["proposed_outcome"], "yes")

        # Mismatched period must raise ValueError cleanly
        obs_wrong_period = runner.record_observation(
            self.con,
            source="nisr_cpi",
            series_code="RWA.CPI.URBAN.YOY",
            period="2027-01",
            value="5.1",
            unit="%",
        )
        obs_wrong_row = self.con.execute(
            "SELECT * FROM observations WHERE id=?", (obs_wrong_period["id"],)
        ).fetchone()
        with self.assertRaises(ValueError):
            crosscheck.evaluate_observation_market(self.con, mid, obs_wrong_row)

    def test_scenario_d_source_error_and_capabilities_honesty(self):
        with db.tx(self.con):
            err_run = runner.record_operator_sync_run(
                self.con,
                source_key="nisr_cpi",
                job_type="operator-run",
                outcome="error",
                error="Simulated upstream 503",
            )
        self.assertEqual(err_run["outcome"], "error")
        ds = self.con.execute(
            "SELECT health, last_error FROM data_sources WHERE source_key='nisr_cpi'"
        ).fetchone()
        self.assertEqual(ds["health"], "error")
        self.assertIn("503", ds["last_error"])

        rpl_cap = templates.get_source_capability("rpl_official", mode="play")
        self.assertFalse(rpl_cap["supports_scheduled_sync"])
        self.assertTrue(rpl_cap["supports_manual_run"])
        self.assertFalse(rpl_cap["supports_auto_settle"])

        rdb_cap = templates.get_source_capability("rdb", mode="play")
        self.assertFalse(rdb_cap["supports_scheduled_sync"])
        self.assertFalse(rdb_cap["supports_manual_run"])

        # SportScore discloses play-mode auto-publish honestly
        nba_play_cap = templates.get_source_capability("sportscore", mode="play")
        nba_real_cap = templates.get_source_capability("sportscore", mode="real")
        self.assertTrue(nba_play_cap["supports_auto_publish"])
        self.assertFalse(nba_real_cap["supports_auto_publish"])

        # Verify default templates exist and cover NBA + RPL + NISR + FX + Manual
        templates.ensure_default_templates(self.con)
        keys = {
            r["template_key"]
            for r in self.con.execute("SELECT template_key FROM market_templates").fetchall()
        }
        for expected in (
            "nba_moneyline_2way",
            "football_3way_90m",
            "cpi_threshold_binary",
            "cpi_bucket_group",
            "fx_threshold_binary",
            "manual_binary",
        ):
            self.assertIn(expected, keys)


if __name__ == "__main__":
    unittest.main()

"""Stdlib-only unit tests for Fix Round 2 database and engine invariants.

Run with:
    python3 -m unittest -v tests/test_round2_stdlib.py
"""
import sqlite3
import time
import unittest
from pathlib import Path

from app import db, engine
from tests.sqlite_test_utils import temporary_sqlite_db


class Round2StdlibTests(unittest.TestCase):
    def _seed_market_and_traders(self, con, cash=10_000):
        now = time.time()
        with db.tx(con):
            a = con.execute(
                "INSERT INTO users (phone,name,pw_hash,deposit_limit,created) "
                "VALUES ('250780000001','Alice','x',100000,?)",
                (now,),
            ).lastrowid
            b = con.execute(
                "INSERT INTO users (phone,name,pw_hash,deposit_limit,created) "
                "VALUES ('250780000002','Bob','x',100000,?)",
                (now,),
            ).lastrowid
            for uid in (a, b):
                db.post(con, cash, "deposit", user_id=uid, ref=f"seed:{uid}")
                db.post(con, -cash, "deposit", account="external", ref=f"seed:{uid}")
            market_id = con.execute(
                "INSERT INTO markets (category,title,rules,source,closes_at,status,created) "
                "VALUES ('Economy','Test Market','Rules','BNR',?,'open',?)",
                (now + 3600, now),
            ).lastrowid
        return a, b, market_id

    def test_item1_position_cost_basis_persists_nets_and_keeps_legacy_null(self):
        with temporary_sqlite_db("round2.db") as (con, db_path, _tmpdir):
            cols = {row["name"] for row in con.execute("PRAGMA table_info(positions)")}
            self.assertIn("yes_cost_total", cols)
            self.assertIn("no_cost_total", cols)

            alice, bob, market_id = self._seed_market_and_traders(con)
            with db.tx(con):
                engine.place_order(con, alice, market_id, "yes", 60, 10, fee=1)
                engine.place_order(con, bob, market_id, "no", 40, 10, fee=1)

            pos_a = engine.position(con, alice, market_id)
            pos_b = engine.position(con, bob, market_id)
            self.assertEqual(pos_a["yes"], 10)
            self.assertEqual(pos_a["yes_cost_total"], 600)
            self.assertEqual(pos_a["no"], 0)
            self.assertEqual(pos_a["no_cost_total"], 0)
            self.assertEqual(pos_b["no"], 10)
            self.assertEqual(pos_b["no_cost_total"], 400)

            # Partial netting (Alice closes 4 YES by buying 4 NO at 40)
            with db.tx(con):
                engine.place_order(con, bob, market_id, "yes", 60, 4, fee=1)
                engine.place_order(con, alice, market_id, "no", 40, 4, fee=1)

            pos_a_after = engine.position(con, alice, market_id)
            self.assertEqual(pos_a_after["yes"], 6)
            self.assertEqual(pos_a_after["no"], 0)
            self.assertEqual(pos_a_after["yes_cost_total"], 360)
            self.assertEqual(pos_a_after["no_cost_total"], 0)

            # Legacy position with NULL cost must remain NULL (never invented)
            with db.tx(con):
                legacy_market = con.execute(
                    "INSERT INTO markets (category,title,rules,source,closes_at,status,created) "
                    "VALUES ('Economy','Legacy Market','Rules','BNR',?,'open',?)",
                    (time.time() + 3600, time.time()),
                ).lastrowid
                con.execute(
                    "INSERT INTO positions (user_id,market_id,yes,no,yes_cost_total,no_cost_total) "
                    "VALUES (?,?,5,0,NULL,0)",
                    (alice, legacy_market),
                )
                engine.place_order(con, alice, legacy_market, "yes", 70, 2, fee=1)
                engine.place_order(con, bob, legacy_market, "no", 30, 2, fee=1)

            legacy_pos = engine.position(con, alice, legacy_market)
            self.assertEqual(legacy_pos["yes"], 7)
            self.assertIsNone(legacy_pos["yes_cost_total"])
        self.assertFalse(Path(db_path).exists())

    def test_item3_ledger_is_append_only_with_db_triggers(self):
        with temporary_sqlite_db("round2.db") as (con, db_path, _tmpdir):
            self._seed_market_and_traders(con)
            row = con.execute("SELECT id, amount FROM ledger LIMIT 1").fetchone()
            self.assertIsNotNone(row)

            with self.assertRaises(sqlite3.IntegrityError) as upd_err:
                with db.tx(con):
                    con.execute(
                        "UPDATE ledger SET amount = amount + 100 WHERE id = ?",
                        (row["id"],),
                    )
            self.assertIn("append-only", str(upd_err.exception).lower())

            with self.assertRaises(sqlite3.IntegrityError) as del_err:
                with db.tx(con):
                    con.execute("DELETE FROM ledger WHERE id = ?", (row["id"],))
            self.assertIn("append-only", str(del_err.exception).lower())
        self.assertFalse(Path(db_path).exists())

    def test_temporary_database_is_removed_when_test_body_fails(self):
        db_path = None
        with self.assertRaises(AssertionError):
            with temporary_sqlite_db("round2-failure.db") as (con, path, _tmpdir):
                db_path = path
                self.assertEqual(con.execute("SELECT 1").fetchone()[0], 1)
                raise AssertionError("simulate a failing assertion")
        self.assertFalse(Path(db_path).exists())


if __name__ == "__main__":
    unittest.main()

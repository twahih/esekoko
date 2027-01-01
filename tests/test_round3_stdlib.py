"""Stdlib-only unit tests for Audit Fix Round 3 invariants.

Run with:
    python3 -m unittest -v tests/test_round3_stdlib.py
"""
import sqlite3
import threading
import time
import unittest
from pathlib import Path

from app import backups, db, engine, evidence
from tests.sqlite_test_utils import temporary_sqlite_db


class Round3StdlibTests(unittest.TestCase):
    def test_migrations_12_13_14_applied(self):
        with temporary_sqlite_db("round3.db") as (con, _db_path, _tmpdir):
            applied = {
                row["version"]
                for row in con.execute("SELECT version FROM schema_migrations").fetchall()
            }
            for version in (12, 13, 14):
                self.assertIn(version, applied)

            sess_cols = {row["name"] for row in con.execute("PRAGMA table_info(sessions)")}
            self.assertTrue({"created", "user_agent", "ip"}.issubset(sess_cols))

            tables = {
                row["name"]
                for row in con.execute("SELECT name FROM sqlite_master WHERE type='table'")
            }
            self.assertIn("watchlist", tables)

            raw_cols = {row["name"] for row in con.execute("PRAGMA table_info(raw_payloads)")}
            self.assertIn("sha256", raw_cols)

    def test_health_detects_bot_balance_drift(self):
        with temporary_sqlite_db("round3.db") as (con, _db_path, _tmpdir):
            now = time.time()
            with db.tx(con):
                bot_id = con.execute(
                    "INSERT INTO users (phone,name,pw_hash,deposit_limit,is_bot,created) "
                    "VALUES ('250780000999','Liquidity Bot','x',0,1,?)",
                    (now,),
                ).lastrowid
                db.post(con, 50_000, "bot-seed", user_id=bot_id, ref="seed:bot")
                db.post(con, -50_000, "bot-seed", account="external", ref="seed:bot")

            self.assertTrue(db.health(con)["ok"])

            with db.tx(con):
                con.execute("UPDATE users SET balance = balance + 123 WHERE id = ?", (bot_id,))

            report = db.health(con)
            self.assertFalse(report["ok"])
            self.assertEqual(report["user_mismatches"], 1)

    def test_evidence_sha256_archival_and_tamper_detection(self):
        with temporary_sqlite_db("round3.db") as (con, _db_path, _tmpdir):
            with db.tx(con):
                stored = evidence.store_raw_payload(
                    con, run_id=None, url="https://example.org/final.json", body='{"score":"102-98"}'
                )

            row = con.execute(
                "SELECT id, url, hash, sha256, body, fetched FROM raw_payloads WHERE id = ?",
                (stored["id"],),
            ).fetchone()
            self.assertIsNotNone(row)
            self.assertEqual(row["sha256"], stored["sha256"])
            self.assertTrue(evidence.verify_payload_hash(row))

            tampered = dict(row)
            tampered["body"] = '{"score":"99-98"}'
            self.assertFalse(evidence.verify_payload_hash(tampered))

    def test_backup_restore_and_prune_retention(self):
        with temporary_sqlite_db("round3.db") as (con, db_path, tmpdir):
            with db.tx(con):
                con.execute(
                    "INSERT INTO markets (category,title,rules,source,closes_at,status,created) "
                    "VALUES ('Economy','Backup Check','Rules','BNR',?,'open',?)",
                    (time.time() + 3600, time.time()),
                )

            backup_dir = Path(tmpdir) / "backups"
            created = []
            for _ in range(4):
                created.append(backups.backup(db_path, backup_dir, keep=2))
                time.sleep(0.01)

            remaining = sorted(backup_dir.glob("isoko-*.sqlite"))
            self.assertEqual(len(remaining), 2)
            self.assertEqual(remaining[-1].name, created[-1].name)

            restored_path = Path(tmpdir) / "restored.db"
            backups.restore(remaining[-1], restored_path)
            rcon = sqlite3.connect(str(restored_path))
            try:
                count = rcon.execute("SELECT COUNT(*) FROM markets").fetchone()[0]
                self.assertEqual(count, 1)
            finally:
                rcon.close()

    def test_concurrent_orders_cannot_double_spend(self):
        with temporary_sqlite_db("round3.db") as (con, db_path, _tmpdir):
            now = time.time()
            with db.tx(con):
                trader_id = con.execute(
                    "INSERT INTO users (phone,name,pw_hash,deposit_limit,created) "
                    "VALUES ('250780000777','Parallel Trader','x',100000,?)",
                    (now,),
                ).lastrowid
                # Cash = 1000; each order costs 600 + 10 fee = 610 (61% of balance).
                # Only ONE of 10 simultaneous orders should ever succeed.
                db.post(con, 1000, "deposit", user_id=trader_id, ref="seed:parallel")
                db.post(con, -1000, "deposit", account="external", ref="seed:parallel")
                market_id = con.execute(
                    "INSERT INTO markets (category,title,rules,source,closes_at,status,created) "
                    "VALUES ('Economy','Parallel Market','Rules','BNR',?,'open',?)",
                    (now + 3600, now),
                ).lastrowid

            barrier = threading.Barrier(10)
            outcomes = []
            lock = threading.Lock()

            def worker():
                local_con = db.connect(db_path)
                try:
                    barrier.wait()
                    for attempt in range(5):
                        try:
                            with db.tx(local_con):
                                engine.place_order(
                                    local_con, trader_id, market_id, "yes", 60, 10, fee=1
                                )
                            with lock:
                                outcomes.append("ok")
                            return
                        except sqlite3.OperationalError as exc:
                            if "locked" in str(exc).lower() and attempt < 4:
                                time.sleep(0.02 * (attempt + 1))
                                continue
                            with lock:
                                outcomes.append(f"locked:{exc}")
                            return
                        except (ValueError, engine.TradeError) as exc:
                            with lock:
                                outcomes.append(f"rejected:{exc}")
                            return
                finally:
                    local_con.close()

            threads = [threading.Thread(target=worker) for _ in range(10)]
            for t in threads:
                t.start()
            for t in threads:
                t.join(timeout=15)

            self.assertEqual(outcomes.count("ok"), 1, outcomes)
            balance = con.execute(
                "SELECT balance FROM users WHERE id = ?", (trader_id,)
            ).fetchone()["balance"]
            self.assertGreaterEqual(balance, 0)
            self.assertTrue(db.health(con)["ok"])


if __name__ == "__main__":
    unittest.main()

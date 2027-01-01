"""Stdlib-only unit tests for Round 4 unlocked features, multi-rail payments,
SMS providers, Redis cache fallback, PostgreSQL helpers, and readiness checks.

Run with:
    python3 -m unittest -v tests/test_round4_stdlib.py
"""
import hashlib
import hmac
import sys
import time
import types
import unittest
from pathlib import Path
from unittest import mock

from app import cache, config, db, engine, pg
from tests.sqlite_test_utils import temporary_sqlite_db


def _load_module_with_httpx_stub(module_name: str):
    """Import modules that depend on httpx even in stdlib-only containers."""
    if module_name in sys.modules:
        return sys.modules[module_name]
    had_httpx = "httpx" in sys.modules
    if not had_httpx:
        stub = types.ModuleType("httpx")
        stub.post = lambda *a, **kw: None
        stub.get = lambda *a, **kw: None
        sys.modules["httpx"] = stub
    try:
        return __import__(module_name, fromlist=["*"])
    finally:
        if not had_httpx:
            sys.modules.pop("httpx", None)


class Round4StdlibTests(unittest.TestCase):
    def _seed_user_and_market(self, con, phone, balance, title="Test Market"):
        now = time.time()
        uid = con.execute(
            "INSERT INTO users (phone,name,pw_hash,deposit_limit,created) VALUES (?,?,'x',100000,?)",
            (phone, phone, now),
        ).lastrowid
        if balance > 0:
            db.post(con, balance, "deposit", user_id=uid, ref=f"seed:{phone}")
            db.post(con, -balance, "deposit", account="external", ref=f"seed:{phone}")
        mid = con.execute(
            "INSERT INTO markets (category,title,rules,source,closes_at,status,created) "
            "VALUES ('Sports',?,'Rules','SportScore',?,'open',?)",
            (title, now + 3600, now),
        ).lastrowid
        return uid, mid

    def test_migration_15_schema_columns_and_combo_tables(self):
        with temporary_sqlite_db("round4.db") as (con, _db_path, _tmpdir):
            applied = {
                row["version"]
                for row in con.execute("SELECT version FROM schema_migrations").fetchall()
            }
            self.assertIn(15, applied)

            market_cols = {r["name"] for r in con.execute("PRAGMA table_info(markets)")}
            self.assertTrue({"contract_type", "line", "game_id"}.issubset(market_cols))

            order_cols = {r["name"] for r in con.execute("PRAGMA table_info(orders)")}
            self.assertTrue({"time_in_force", "post_only"}.issubset(order_cols))

            pay_cols = {r["name"] for r in con.execute("PRAGMA table_info(payments)")}
            self.assertTrue({"rail", "account_hint"}.issubset(pay_cols))

            tables = {
                r["name"]
                for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")
            }
            self.assertTrue({"combos", "combo_legs"}.issubset(tables))

    def test_fok_order_full_fill_and_partial_reject(self):
        with temporary_sqlite_db("round4.db") as (con, _db_path, _tmpdir):
            with db.tx(con):
                maker, mid = self._seed_user_and_market(con, "250780001001", 50_000, "NBA A")
                taker, _ = self._seed_user_and_market(con, "250780001002", 50_000, "Unused")
                # Resting NO order of 5 contracts @ 40 -> crosses YES @ 60
                engine.place_order(con, maker, mid, "no", 40, 5, fee=1)

            # Request 6 FOK -> must fail with zero side effects
            taker_before = con.execute(
                "SELECT balance FROM users WHERE id=?", (taker,)
            ).fetchone()["balance"]
            with self.assertRaises(engine.TradeError):
                with db.tx(con):
                    engine.place_order(con, taker, mid, "yes", 60, 6, fee=1, time_in_force="fok")
            taker_after = con.execute(
                "SELECT balance FROM users WHERE id=?", (taker,)
            ).fetchone()["balance"]
            open_taker = con.execute(
                "SELECT COUNT(*) FROM orders WHERE user_id=? AND status='open'", (taker,)
            ).fetchone()[0]
            self.assertEqual(taker_before, taker_after)
            self.assertEqual(open_taker, 0)

            # Request 5 FOK -> fills completely
            with db.tx(con):
                res = engine.place_order(con, taker, mid, "yes", 60, 5, fee=1, time_in_force="fok")
            self.assertEqual(res["filled"], 5)
            self.assertEqual(res["resting"], 0)
            self.assertEqual(res["cancelled"], 0)
            self.assertEqual(res["time_in_force"], "fok")
            self.assertTrue(db.health(con)["ok"])

    def test_post_only_rejects_crossing_and_ioc_and_rests_when_passive(self):
        with temporary_sqlite_db("round4.db") as (con, _db_path, _tmpdir):
            with db.tx(con):
                maker, mid = self._seed_user_and_market(con, "250780002001", 50_000, "NBA B")
                taker, _ = self._seed_user_and_market(con, "250780002002", 50_000, "Unused B")
                engine.place_order(con, maker, mid, "no", 40, 5, fee=1)

            # Post-only with IOC is invalid
            with self.assertRaises(engine.TradeError):
                with db.tx(con):
                    engine.place_order(
                        con, taker, mid, "yes", 50, 5, fee=1, time_in_force="ioc", post_only=True
                    )

            # Post-only that crosses resting NO@40 (YES@60) must reject
            with self.assertRaises(engine.TradeError):
                with db.tx(con):
                    engine.place_order(
                        con, taker, mid, "yes", 60, 5, fee=1, time_in_force="gtc", post_only=True
                    )

            # Passive post-only YES@55 rests cleanly
            with db.tx(con):
                res = engine.place_order(
                    con, taker, mid, "yes", 55, 5, fee=1, time_in_force="gtc", post_only=True
                )
            self.assertEqual(res["filled"], 0)
            self.assertEqual(res["resting"], 5)
            self.assertTrue(res["post_only"])
            self.assertTrue(db.health(con)["ok"])

    def test_place_combo_atomic_commit_and_rollback(self):
        with temporary_sqlite_db("round4.db") as (con, _db_path, _tmpdir):
            with db.tx(con):
                maker, m1 = self._seed_user_and_market(con, "250780003001", 100_000, "Leg 1")
                now = time.time()
                m2 = con.execute(
                    "INSERT INTO markets (category,title,rules,source,closes_at,status,created) "
                    "VALUES ('Sports','Leg 2','Rules','SportScore',?,'open',?)",
                    (now + 3600, now),
                ).lastrowid
                trader, _ = self._seed_user_and_market(con, "250780003002", 50_000, "Unused C")
                engine.place_order(con, maker, m1, "no", 40, 5, fee=1)
                engine.place_order(con, maker, m2, "no", 50, 2, fee=1)

            # Failing leg 2 (FOK wants 5, only 2 resting) must roll back leg 1 completely
            before_bal = con.execute(
                "SELECT balance FROM users WHERE id=?", (trader,)
            ).fetchone()["balance"]
            with self.assertRaises(engine.TradeError):
                with db.tx(con):
                    engine.place_combo(
                        con,
                        trader,
                        [
                            {"market_id": m1, "side": "yes", "price": 60, "qty": 5, "tif": "fok", "contract_type": "spread"},
                            {"market_id": m2, "side": "yes", "price": 50, "qty": 5, "tif": "fok", "contract_type": "total"},
                        ],
                        fee=1,
                    )
            after_bal = con.execute(
                "SELECT balance FROM users WHERE id=?", (trader,)
            ).fetchone()["balance"]
            self.assertEqual(before_bal, after_bal)
            self.assertEqual(con.execute("SELECT COUNT(*) FROM combos").fetchone()[0], 0)
            self.assertEqual(
                con.execute("SELECT COUNT(*) FROM orders WHERE user_id=?", (trader,)).fetchone()[0],
                0,
            )

            # Valid 2-leg combo succeeds and persists combo + combo_legs
            with db.tx(con):
                combo = engine.place_combo(
                    con,
                    trader,
                    [
                        {"market_id": m1, "side": "yes", "price": 60, "qty": 5, "tif": "fok", "contract_type": "spread"},
                        {"market_id": m2, "side": "yes", "price": 50, "qty": 2, "tif": "fok", "contract_type": "total"},
                    ],
                    fee=1,
                )
            self.assertEqual(combo["leg_count"], 2)
            self.assertEqual(con.execute("SELECT COUNT(*) FROM combos").fetchone()[0], 1)
            self.assertEqual(con.execute("SELECT COUNT(*) FROM combo_legs").fetchone()[0], 2)
            self.assertTrue(db.health(con)["ok"])

    def test_payments_multi_rail_and_webhook_hmac(self):
        payments = _load_module_with_httpx_stub("app.payments")
        for rail in ("momo", "airtel", "bank", "card", "fake"):
            self.assertIn(rail, payments.SUPPORTED_RAILS)

        body = b'{"reference":"pay-1","status":"success"}'
        secret = "whsec_test_secret_1234567890"
        sig = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
        self.assertTrue(payments.verify_webhook_signature(body, sig, secret))
        self.assertTrue(payments.verify_webhook_signature(body, f"sha256={sig}", secret))
        self.assertFalse(payments.verify_webhook_signature(body, "deadbeef", secret))
        self.assertFalse(payments.verify_webhook_signature(body, sig, ""))

        play_settings = config.Settings(mode="play", payment_provider="fake")
        dyn_play = payments.DynamicProvider(play_settings)
        with mock.patch.dict("os.environ", {}, clear=True):
            for rail in ("momo", "airtel", "bank", "card", "fake"):
                prov = dyn_play.for_rail(rail, "deposit")
                self.assertIsInstance(prov, payments.Fake)

        real_settings = config.Settings(mode="real", payment_provider="momo")
        dyn_real = payments.DynamicProvider(real_settings)
        with mock.patch.dict("os.environ", {}, clear=True):
            with self.assertRaises(RuntimeError):
                dyn_real.for_rail("airtel", "deposit")

    def test_sms_fail_closed_when_unconfigured(self):
        sms = _load_module_with_httpx_stub("app.sms")
        with mock.patch.dict("os.environ", {}, clear=True):
            with self.assertRaises(sms.SmsNotConfiguredError):
                sms.provider("pindo")
            with self.assertRaises(sms.SmsNotConfiguredError):
                sms.provider("africastalking")
            self.assertIsInstance(sms.provider("fake"), sms.FakeSms)

    def test_sms_delivery_capabilities(self):
        sms = _load_module_with_httpx_stub("app.sms")
        with mock.patch.dict("os.environ", {}, clear=True):
            play_hidden = sms.delivery_capabilities("fake", "play", 0, env={})
            self.assertEqual(play_hidden["sms_mode"], "unconfigured")
            self.assertFalse(play_hidden["password_reset_enabled"])
            self.assertFalse(play_hidden["phone_verification_enabled"])
            self.assertFalse(play_hidden["demo_codes_exposed"])

            play_exposed = sms.delivery_capabilities("fake", "play", 1, env={})
            self.assertEqual(play_exposed["sms_mode"], "demo_on_screen")
            self.assertTrue(play_exposed["password_reset_enabled"])
            self.assertTrue(play_exposed["demo_codes_exposed"])

            real_fake = sms.delivery_capabilities("fake", "real", 1, env={})
            self.assertEqual(real_fake["sms_mode"], "unconfigured")
            self.assertFalse(real_fake["password_reset_enabled"])

            pindo_missing = sms.delivery_capabilities("pindo", "real", 0, env={})
            self.assertEqual(pindo_missing["sms_mode"], "unconfigured")
            self.assertFalse(pindo_missing["password_reset_enabled"])

            pindo_ok = sms.delivery_capabilities("pindo", "real", 0, env={"PINDO_API_KEY": "secret"})
            self.assertEqual(pindo_ok["sms_mode"], "real")
            self.assertTrue(pindo_ok["password_reset_enabled"])
            self.assertFalse(pindo_ok["demo_codes_exposed"])

            at_ok = sms.delivery_capabilities(
                "africastalking", "play", 0, env={"AT_USERNAME": "u", "AT_API_KEY": "k"}
            )
            self.assertEqual(at_ok["sms_mode"], "real")
            self.assertTrue(at_ok["phone_verification_enabled"])

    def test_cache_memory_fallback_and_rate_limit(self):
        c = cache.CacheClient(redis_url="")
        self.assertEqual(c.backend_name, "memory")
        self.assertTrue(c.health()["ok"])
        c.set("k1", "v1", ttl_seconds=5)
        self.assertEqual(c.get("k1"), "v1")
        c.delete("k1")
        self.assertIsNone(c.get("k1"))

        self.assertTrue(c.check_rate_limit("user:1", limit=2, window_seconds=60))
        self.assertTrue(c.check_rate_limit("user:1", limit=2, window_seconds=60))
        self.assertFalse(c.check_rate_limit("user:1", limit=2, window_seconds=60))

    def test_pg_placeholder_translation_and_dsn_builder(self):
        sql = "SELECT * FROM markets WHERE title='What?' AND id=? AND status=?"
        self.assertEqual(
            pg.translate_placeholders(sql),
            "SELECT * FROM markets WHERE title='What?' AND id=%s AND status=%s",
        )
        self.assertEqual(
            pg.dsn_from_env({"DATABASE_URL": "postgresql://u:p@db:5432/esokoko"}),
            "postgresql://u:p@db:5432/esokoko",
        )
        self.assertEqual(
            pg.dsn_from_env(
                {
                    "PG_HOST": "localhost",
                    "PG_PORT": "5433",
                    "PG_DB": "isoko_test",
                    "PG_USER": "app",
                    "PG_PASSWORD": "pw",
                }
            ),
            "postgresql://app:pw@localhost:5433/isoko_test",
        )

    def test_settings_readiness_returns_booleans_only(self):
        s = config.Settings(
            mode="play",
            id_pepper="x" * 40,
            connector_secret_key="y" * 40,
            payment_webhook_secret="z" * 32,
        )
        report = s.readiness(
            {
                "AIRTEL_CLIENT_ID": "super-secret-id",
                "AIRTEL_CLIENT_SECRET": "super-secret-key",
                "PINDO_API_KEY": "pindo-secret",
            }
        )
        self.assertTrue(report["payments"]["airtel"])
        self.assertTrue(report["payments"]["webhook_secret"])
        self.assertTrue(report["sms"]["pindo"])
        self.assertFalse(report["payments"]["card"])
        serialized = str(report)
        self.assertNotIn("super-secret", serialized)
        self.assertNotIn("pindo-secret", serialized)
        self.assertNotIn("x" * 10, serialized)


if __name__ == "__main__":
    unittest.main()

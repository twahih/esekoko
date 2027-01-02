"""Stage 2 stdlib tests: pure domain cores, UoW/Clock apps, unified outbox relay & pooled HTTP."""
from __future__ import annotations

import json
import os
import sys
import tempfile
import time
import types
import unittest
from unittest import mock

for _mod_name in ("fastapi", "pydantic", "cryptography", "cryptography.fernet", "pypdf", "httpx"):
    try:
        __import__(_mod_name)
    except ModuleNotFoundError:
        if _mod_name == "fastapi":
            _m = types.ModuleType("fastapi")
            _m.HTTPException = type("HTTPException", (Exception,), {})
            sys.modules.setdefault("fastapi", _m)
        elif _mod_name == "pydantic":
            _m = types.ModuleType("pydantic")
            _m.BaseModel = type("BaseModel", (), {})
            _m.Field = lambda *a, **k: None
            _m.ConfigDict = dict
            sys.modules.setdefault("pydantic", _m)
        elif _mod_name == "cryptography":
            sys.modules.setdefault("cryptography", types.ModuleType("cryptography"))
        elif _mod_name == "cryptography.fernet":
            _f = types.ModuleType("cryptography.fernet")
            _f.Fernet = type("Fernet", (), {"__init__": lambda self, k: None})
            _f.InvalidToken = type("InvalidToken", (Exception,), {})
            sys.modules.setdefault("cryptography.fernet", _f)
        elif _mod_name == "pypdf":
            _p = types.ModuleType("pypdf")
            _p.PdfReader = type("PdfReader", (), {})
            sys.modules.setdefault("pypdf", _p)
        elif _mod_name == "httpx":
            _h = types.ModuleType("httpx")
            _h.HTTPError = type("HTTPError", (Exception,), {})
            _h.TimeoutException = type("TimeoutException", (Exception,), {})
            _h.TransportError = type("TransportError", (Exception,), {})
            _h.get = lambda *a, **k: None
            _h.post = lambda *a, **k: None
            _h.request = lambda *a, **k: None
            _h.stream = lambda *a, **k: None
            sys.modules.setdefault("httpx", _h)

from app import (
    connectors,
    db,
    db_adapter,
    engine,
    http_safe,
    lifecycle,
    market_views,
    migrate_to_pg,
    migrations,
    payment_flows,
    payments,
    worker,
)
from app.config import Settings
from app.sources.runner import SourceConnectorPort
from app.modules.clearing.domain import (
    build_settlement_allocation,
    calculate_settlement_payout,
    validate_deposit_limit,
    validate_withdrawal_available,
)
from app.modules.markets.domain import DeterminationEntity, MarketEntity
from app.modules.trading.application import (
    CancelOrderCommand,
    PlaceComboCommand,
    PlaceOrderCommand,
    QuoteCashoutQuery,
    QuoteOrderQuery,
)
from app.modules.trading.domain.matcher import (
    calculate_netted_position,
    calculate_quote_buy,
    calculate_reserved_cash,
    calculate_sibling_bounds,
    compute_liquidity_quote_plan,
)
from app.modules.trading.domain.models import (
    BookLevel,
    PositionSnapshot,
    RestingOrderSnapshot,
    SiblingQuoteSummary,
    TradingDomainError,
)
from app.modules.trading.infrastructure import InMemoryTradingRepository
from app.platform.clock import FrozenClock
from app.platform.errors import DomainError, InsufficientBalanceError, StateTransitionError, ValidationError
from app.platform.money import LimitPrice, Money
from app.platform.outbox import OutboxRelay, store as outbox_store
from app.platform.outbox.models import OUTBOX_EVENT_TYPES
from app.platform.uow import InMemoryUnitOfWork


class PureDomainTests(unittest.TestCase):
    def test_money_and_limit_price_invariants(self) -> None:
        m = Money.non_negative(500)
        self.assertEqual((m * 3).amount, 1500)
        self.assertEqual((m - Money(120)).amount, 380)
        with self.assertRaises(ValidationError):
            Money.non_negative(-1)
        p = LimitPrice(64)
        self.assertEqual(p.complement.value, 36)
        with self.assertRaises(ValidationError):
            LimitPrice(0)
        with self.assertRaises(ValidationError):
            LimitPrice(100)

    def test_pure_matcher_netting_reserve_and_quotes(self) -> None:
        pos = PositionSnapshot(yes=4, no=0, yes_cost_total=220, no_cost_total=0, yes_fee_total=4, no_fee_total=0)
        net = calculate_netted_position(pos, "no", 40, 2, fee=1)
        self.assertEqual(net.rem_yes, 2)
        self.assertEqual(net.rem_no, 0)
        self.assertEqual(net.netted_pairs, 2)
        self.assertEqual(net.netting_proceeds, 200)
        self.assertEqual(net.net_balance_delta, 200 - 80 - 2)

        res = calculate_reserved_cash(
            [RestingOrderSnapshot(market_id=1, side="no", price=45, remaining=3)],
            {1: PositionSnapshot(yes=2, no=0)},
            fee=1,
        )
        # 2 contracts covered by opposing YES position; 1 remaining contract locks 45 + 1 = 46
        self.assertEqual(res, 46)

        q = calculate_quote_buy(
            [BookLevel(price=40, qty=5)],
            market_id=1,
            side="yes",
            amount=305,
            max_price=60,
            fee=1,
        )
        self.assertEqual(q.contracts, 5)
        self.assertEqual(q.estimated_cost, 305)
        self.assertEqual(q.profit, 195)

        bounds = calculate_sibling_bounds([SiblingQuoteSummary(best_yes=55, best_no=40)], fee=1)
        self.assertIsNotNone(bounds)
        self.assertEqual(bounds.max_yes_bid, 47)

        plan = compute_liquidity_quote_plan(
            fair_price=50,
            spread=4,
            size=10,
            inventory_cap=100,
            max_loss=5000,
            loss_used=0,
            cash_left=5000,
            pos_yes=0,
            pos_no=0,
            fee=1,
        )
        self.assertEqual(plan.yes_bid, 48)
        self.assertEqual(plan.no_bid, 48)
        self.assertEqual(plan.yes_qty, 10)

    def test_pure_clearing_and_market_entities(self) -> None:
        self.assertEqual(calculate_settlement_payout(yes_qty=3, no_qty=2, outcome="yes"), 300)
        self.assertEqual(calculate_settlement_payout(yes_qty=3, no_qty=2, outcome="void"), 250)
        alloc = build_settlement_allocation(user_id=7, yes_qty=2, no_qty=0, outcome="yes")
        self.assertEqual(alloc.event_type, "market_settled")
        self.assertEqual(alloc.due_amount, 200)

        with self.assertRaises(ValidationError):
            validate_deposit_limit(used_24h=900, amount=200, daily_limit=1000)
        with self.assertRaises(InsufficientBalanceError):
            validate_withdrawal_available(balance=500, reserved=200, amount=350)

        market = MarketEntity(id=1, status="scheduled", closes_at=2000.0)
        opened = market.transition_to("open", expected="scheduled", now=1000.0)
        self.assertEqual(opened.status, "open")
        self.assertEqual(opened.open_at, 1000.0)
        with self.assertRaises(StateTransitionError):
            opened.settle("yes")  # must be determined first

        det = DeterminationEntity(id=10, market_id=1, outcome="yes", status="proposed", proposer_id=1)
        with self.assertRaises(StateTransitionError):
            det.approve(checker_id=1)  # 2A violation
        approved = det.approve(checker_id=2)
        self.assertEqual(approved.status, "approved")
        self.assertEqual(approved.approver_id, 2)

        # Explicit lifecycle helper methods on MarketEntity
        scheduled = MarketEntity(id=2, status="draft", closes_at=2000.0).transition_to("scheduled")
        opened2 = scheduled.open(now=1000.0)
        self.assertEqual(opened2.status, "open")
        paused2 = opened2.pause()
        self.assertEqual(paused2.status, "paused")
        resumed2 = paused2.resume(now=1100.0)
        self.assertEqual(resumed2.status, "open")
        closed2 = resumed2.close()
        self.assertEqual(closed2.status, "closed")
        voided2 = closed2.void()
        self.assertEqual(voided2.status, "voided")

        # SourceConnectorPort protocol contract
        class _DummySource:
            source_name = "dummy"

            def fetch(self, config):
                return {"ok": True}

            def persist(self, con, payload, *, now=None):
                return {"changed": 0}

        self.assertIsInstance(_DummySource(), SourceConnectorPort)


class ZeroDbApplicationTests(unittest.TestCase):
    def test_in_memory_trading_application_place_combo_cancel(self) -> None:
        clock = FrozenClock(1_700_000_000.0)
        repo = InMemoryTradingRepository()
        repo.markets[1] = {"id": 1, "status": "open", "closes_at": clock.now() + 3600}
        repo.markets[2] = {"id": 2, "status": "open", "closes_at": clock.now() + 3600}
        repo.users[10] = {"id": 10, "balance": 10_000, "is_bot": False}
        repo.users[20] = {"id": 20, "balance": 10_000, "is_bot": False}

        place = PlaceOrderCommand(repo, repo, clock=clock)
        cancel = CancelOrderCommand(repo)
        quote_buy = QuoteOrderQuery(repo, clock=clock)
        quote_out = QuoteCashoutQuery(repo, clock=clock)
        combo = PlaceComboCommand(repo, repo, clock=clock)

        uow = InMemoryUnitOfWork()
        maker_res = place.execute(uow, user_id=10, market_id=1, side="no", price=40, qty=5, fee=1)
        self.assertEqual(maker_res["resting"], 5)
        self.assertTrue(uow.committed)

        q = quote_buy.execute(InMemoryUnitOfWork(), market_id=1, side="yes", amount=305, max_price=60, fee=1, user_id=20)
        self.assertEqual(q["contracts"], 5)

        uow2 = InMemoryUnitOfWork()
        taker_res = place.execute(uow2, user_id=20, market_id=1, side="yes", price=60, qty=3, fee=1)
        self.assertEqual(taker_res["filled"], 3)
        self.assertEqual(len(uow2.outbox), 1)
        self.assertEqual(uow2.outbox[0]["event_type"], "OrderFilled")

        co = quote_out.execute(InMemoryUnitOfWork(), user_id=10, market_id=1, side="no", qty=1, fee=1)
        self.assertEqual(co["contracts"], 0)

        # Cancel remaining resting order
        uow3 = InMemoryUnitOfWork()
        cancel.execute(uow3, user_id=10, order_id=maker_res["order_id"])
        self.assertEqual(repo.orders[0]["status"], "cancelled")

        # Combo savepoint rollback when leg 2 fails
        place.execute(InMemoryUnitOfWork(), user_id=10, market_id=2, side="no", price=40, qty=2, fee=1)
        with self.assertRaises(TradingDomainError):
            with InMemoryUnitOfWork() as cuow:
                combo.execute_in_uow(
                    cuow,
                    user_id=20,
                    legs=[
                        {"market_id": 2, "side": "yes", "price": 60, "qty": 2, "tif": "ioc"},
                        {"market_id": 999, "side": "yes", "price": 50, "qty": 1, "tif": "ioc"},
                    ],
                    fee=1,
                )
        # Market 2 resting liquidity untouched due to savepoint rollback
        open_m2 = [o for o in repo.orders if o["market_id"] == 2 and o["status"] == "open"]
        self.assertEqual(sum(o["remaining"] for o in open_m2), 2)


class OutboxIntegrationAndWorkerTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self._tmp.name, "stage2.db")
        self.settings = Settings(db_path=self.db_path, seed_demo=False)
        db.init_for_settings(self.settings)

    def tearDown(self) -> None:
        http_safe.close_http_client()
        self._tmp.cleanup()

    def test_m042_outbox_events_on_fill_settlement_alert_and_relay_cycle(self) -> None:
        con = db.open_connection(self.settings)
        try:
            current_ver = con.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
            latest_ver = max(v for v, _, _ in migrations.MIGRATIONS)
            self.assertEqual(current_ver, latest_ver)
            self.assertGreaterEqual(current_ver, 42)
            cols = {r["name"] for r in con.execute("PRAGMA table_info(outbox_events)").fetchall()}
            self.assertIn("event_id", cols)
            self.assertIn("lease_owner", cols)
            idxs = {
                r["name"]
                for r in con.execute(
                    "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='outbox_events'"
                ).fetchall()
            }
            self.assertIn("ix_outbox_events_due", idxs)
            self.assertIn("ix_outbox_events_agg", idxs)
            self.assertIn("outbox_events", db_adapter.TABLES_WITH_ID_PK)
            self.assertIn("outbox_events", migrate_to_pg.TABLES_IN_ORDER)
            self.assertIn("WebhookDeliveryQueued", OUTBOX_EVENT_TYPES)

            now = time.time()
            with db.tx(con):
                u1 = con.execute(
                    "INSERT INTO users (phone, name, pw_hash, balance, deposit_limit, created) VALUES (?,?,?,?,?,?)",
                    ("250780000001", "Alice", "x", 0, 1_000_000, now),
                ).lastrowid
                u2 = con.execute(
                    "INSERT INTO users (phone, name, pw_hash, balance, deposit_limit, created) VALUES (?,?,?,?,?,?)",
                    ("250780000002", "Bob", "x", 0, 1_000_000, now),
                ).lastrowid
                for uid in (u1, u2):
                    db.post(con, 5000, "deposit", user_id=uid, ref=f"seed:{uid}")
                    db.post(con, -5000, "deposit", account="external", ref=f"seed:{uid}")
                mid = con.execute(
                    "INSERT INTO markets (category, title, rules, source, closes_at, status, open_at, created) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    ("Sports", "Match", "Rules", "Official", now + 3600, "open", now - 60, now),
                ).lastrowid
                con.execute(
                    "INSERT INTO price_alerts (user_id, market_id, side, target_probability, direction, status, push_enabled, created, updated) "
                    "VALUES (?,?,?,?,?,'active',1,?,?)",
                    (u1, mid, "yes", 60, "above", now, now),
                )
                engine.place_order(con, u1, mid, "no", 40, 2, fee=1)
                engine.place_order(con, u2, mid, "yes", 60, 2, fee=1)
                hits = market_views.evaluate_price_alerts(con, market_id=mid)
                self.assertEqual(hits, 1)
                engine.resolve(con, mid, "yes", "Official full-time result")
                ledger_sum = con.execute("SELECT COALESCE(SUM(amount), 0) FROM ledger").fetchone()[0]
                self.assertEqual(ledger_sum, 0)

            events = con.execute("SELECT event_type, status FROM outbox_events ORDER BY id").fetchall()
            types_seen = [r["event_type"] for r in events]
            self.assertIn("OrderFilled", types_seen)
            self.assertIn("PriceAlertTriggered", types_seen)
            self.assertIn("MarketSettled", types_seen)
        finally:
            con.close()

        seen_tx_states: list[bool] = []
        dispatched_types: list[str] = []

        def check_and_record(record):
            probe = db.open_connection(self.settings)
            try:
                db.assert_not_in_transaction(probe, "outbox_handler")
                seen_tx_states.append(bool(probe.in_transaction))
            finally:
                probe.close()
            dispatched_types.append(record.event_type)

        relay = OutboxRelay(self.settings, owner="test-relay")
        relay.subscribe("*", check_and_record)
        summary = relay.relay_once()
        self.assertGreaterEqual(summary["claimed"], 3)
        self.assertEqual(summary["dispatched"], summary["claimed"])
        self.assertEqual(summary["failed"], 0)
        self.assertTrue(all(v is False for v in seen_tx_states))
        self.assertIn("OrderFilled", dispatched_types)

    def test_outbox_retry_backoff_and_webhook_fanout_and_worker_step(self) -> None:
        con = db.open_connection(self.settings)
        try:
            now = time.time()
            with db.tx(con):
                con.execute(
                    "INSERT INTO webhooks (url, secret_encrypted, event_types, enabled, created) VALUES (?,?,?,?,?)",
                    ("https://example.com/hook", "enc", '["market.settled"]', 1, now),
                )
                outbox_store.enqueue_event(
                    con,
                    "WebhookRequested",
                    "market",
                    42,
                    {"webhook_event": "market.settled", "data": {"market_id": 42}},
                    max_attempts=2,
                    now=now - 10,
                )
        finally:
            con.close()

        # Simulate failing custom handler first -> retries once, then fails permanently on attempt 2
        fail_relay = OutboxRelay(self.settings, owner="fail-relay")
        def _boom(_rec):
            raise RuntimeError("downstream offline")
        fail_relay.subscribe("WebhookRequested", _boom)
        r1 = fail_relay.relay_once(now=now)
        self.assertEqual(r1["retried"], 1)

        con_check = db.open_connection(self.settings)
        try:
            row = con_check.execute("SELECT status, attempts, next_attempt_at FROM outbox_events").fetchone()
            self.assertEqual(row["status"], "pending")
            self.assertEqual(row["attempts"], 1)
            self.assertGreater(row["next_attempt_at"], now)
            with db.tx(con_check):
                con_check.execute("UPDATE outbox_events SET next_attempt_at=?", (now - 1,))
        finally:
            con_check.close()

        r2 = fail_relay.relay_once(now=now)
        self.assertEqual(r2["failed"], 1)

        # Now enqueue a fresh WebhookRequested and let WorkerRuntime.run_outbox_step() fan it out!
        con2 = db.open_connection(self.settings)
        try:
            with db.tx(con2):
                outbox_store.enqueue_event(
                    con2,
                    "WebhookRequested",
                    "market",
                    99,
                    {"webhook_event": "market.settled", "data": {"market_id": 99}},
                    now=time.time() - 5,
                )
        finally:
            con2.close()

        rt = worker.WorkerRuntime(self.settings, owner="worker-outbox-test", mode="standalone")
        step_res = rt.run_outbox_step()
        self.assertEqual(step_res["dispatched"], 1)

        con3 = db.open_connection(self.settings)
        try:
            wh_deliv = con3.execute("SELECT event, payload FROM webhook_deliveries").fetchall()
            self.assertEqual(len(wh_deliv), 1)
            self.assertEqual(wh_deliv[0]["event"], "market.settled")
            self.assertEqual(json.loads(wh_deliv[0]["payload"])["market_id"], 99)
            health = worker.get_worker_health(con3)
            self.assertIn("outbox", health["step_health"])
            self.assertEqual(health["step_health"]["outbox"]["consecutive_failures"], 0)
        finally:
            con3.close()

    def test_pooled_momo_token_caching_and_tx_free_http_guard(self) -> None:
        payments.clear_token_cache()
        token_calls = {"n": 0}
        post_urls: list[str] = []

        class _FakeResp:
            def __init__(self, status_code: int, payload: dict):
                self.status_code = status_code
                self._payload = payload

            def json(self) -> dict:
                return self._payload

            def raise_for_status(self) -> None:
                if self.status_code >= 400:
                    raise RuntimeError(f"HTTP {self.status_code}")

        def fake_post(url, **kwargs):
            post_urls.append(url)
            if url.endswith("/token/"):
                token_calls["n"] += 1
                return _FakeResp(200, {"access_token": "tok-abc", "expires_in": 3600})
            return _FakeResp(202, {})

        def fake_get(url, **kwargs):
            return _FakeResp(200, {"status": "SUCCESSFUL"})

        stub_httpx = types.SimpleNamespace(post=fake_post, get=fake_get)
        momo = payments.MoMo(
            self.settings,
            config={
                "base_url": "https://sandbox.momo.test",
                "target_environment": "sandbox",
                "subscription_key": "sub",
                "api_user": "user",
                "api_key": "key",
                "currency": "RWF",
                "callback_url": "https://callback.test/momo",
            },
        )
        with mock.patch.object(payments, "httpx", stub_httpx):
            momo.start("deposit", "ref-1", 1000, "250780000001")
            momo.start("deposit", "ref-2", 2000, "250780000001")
            self.assertEqual(momo.status("deposit", "ref-1"), "success")

        # Two starts + one status check reused ONE cached OAuth token!
        self.assertEqual(token_calls["n"], 1)
        self.assertEqual(len(post_urls), 3)

        con = db.open_connection(self.settings)
        try:
            with db.tx(con):
                with self.assertRaises(RuntimeError):
                    http_safe.pooled_request("GET", "https://example.com", con=con)
        finally:
            con.close()

    def test_payment_flows_clearing_delegation_and_liquidity_and_injected_relay(self) -> None:
        con = db.open_connection(self.settings)
        try:
            now = time.time()
            with db.tx(con):
                uid = con.execute(
                    "INSERT INTO users (phone, name, pw_hash, balance, deposit_limit, kyc_status, created) "
                    "VALUES (?,?,?,?,?,?,?)",
                    ("250780000099", "Cleo", "x", 0, 1000, "verified", now),
                ).lastrowid
                db.post(con, 400, "deposit", user_id=uid, ref="init:99")
                db.post(con, -400, "deposit", account="external", ref="init:99")
                mid = con.execute(
                    "INSERT INTO markets (category, title, rules, source, closes_at, status, open_at, created) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    ("Sports", "Fixture", "Rules", "Official", now + 3600, "open", now - 60, now),
                ).lastrowid
                con.execute(
                    "INSERT OR REPLACE INTO meta (key, value) VALUES ('liquidity_bot_enabled', '1')"
                )
                bot_id = con.execute(
                    "INSERT INTO users (phone, name, pw_hash, balance, is_bot, deposit_limit, created) "
                    "VALUES (?,?,?,?,1,?,?)",
                    ("250780000088", "MM", "x", 0, 1_000_000, now),
                ).lastrowid
                db.post(con, 50_000, "deposit", user_id=bot_id, ref="init:mm")
                db.post(con, -50_000, "deposit", account="external", ref="init:mm")
                con.execute(
                    "INSERT INTO market_makers (market_id, user_id, fair_price, spread, size, inventory_cap, max_loss, enabled) "
                    "VALUES (?,?,?,?,?,?,?,1)",
                    (mid, bot_id, 50, 4, 5, 50, 5000),
                )
                engine.refresh_liquidity(con, mid, fee=1)
                oc = engine.order_constraints(con, mid, "yes", 52, user_id=uid)
                self.assertEqual(oc["market_id"], mid)
                self.assertGreaterEqual(oc["maker_quote_size"], 5)

            user_row = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            stub_pay = types.SimpleNamespace(
                start=lambda *a, **k: None,
                status=lambda *a, **k: "success",
            )
            # Deposit over limit raises HTTPException(400) via clearing.domain.validate_deposit_limit
            with self.assertRaises(Exception):
                payment_flows.begin_payment(
                    con, user_row, "deposit", 1500, settings=self.settings, pay=stub_pay, rail="fake"
                )
            # Withdrawal over available raises HTTPException(400) via clearing.domain.validate_withdrawal_available
            with self.assertRaises(Exception):
                payment_flows.begin_payment(
                    con, user_row, "withdrawal", 500, settings=self.settings, pay=stub_pay, rail="fake"
                )
            # Valid deposit settles exactly once via ReconcilePaymentHandler
            res = payment_flows.begin_payment(
                con, user_row, "deposit", 500, settings=self.settings, pay=stub_pay, rail="fake"
            )
            self.assertEqual(res["status"], "success")
            payment_flows.settle_payment(con, res["id"], "success")  # idempotent no-op
            bal = con.execute("SELECT balance FROM users WHERE id=?", (uid,)).fetchone()[0]
            self.assertEqual(bal, 900)
            self.assertEqual(
                con.execute("SELECT COALESCE(SUM(amount), 0) FROM ledger").fetchone()[0], 0
            )
            with db.tx(con):
                outbox_store.enqueue_event(
                    con, "WebhookDeliveryQueued", "webhook_delivery", 1, {"delivery_id": 1}, now=now - 5
                )
        finally:
            con.close()

        # WorkerRuntime reuses injected OutboxRelay and acknowledges WebhookDeliveryQueued
        seen = []
        injected = OutboxRelay(self.settings, owner="injected-relay")
        injected.subscribe("WebhookDeliveryQueued", lambda rec: seen.append(rec.event_type))
        rt = worker.WorkerRuntime(
            self.settings, owner="worker-injected", mode="embedded", outbox_relay=injected
        )
        self.assertIs(rt.outbox_relay, injected)
        step = rt.run_outbox_step()
        self.assertEqual(step["dispatched"], 1)
        self.assertEqual(seen, ["WebhookDeliveryQueued"])


if __name__ == "__main__":
    unittest.main()

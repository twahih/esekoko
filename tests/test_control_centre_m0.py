"""M0 Control Centre backend readiness tests."""
import json
import re
import sqlite3
import time

import pytest
from fastapi.testclient import TestClient

from app import backups, db, engine, evidence, main, pg
from app.config import Settings


EXPECTED_M24_INDEXES = {
    "ix_users_created_id",
    "ix_users_kyc_status",
    "ix_markets_status_closes",
    "ix_markets_category_status",
    "ix_orders_created_id",
    "ix_orders_status_id",
    "ix_trades_market_id",
    "ix_trades_created_id",
    "ix_ledger_user_id",
    "ix_ledger_account_id",
    "ix_ledger_created_id",
    "ix_ledger_kind_id",
    "ix_ledger_ref",
    "ix_payments_status_created",
    "ix_payments_user_id",
    "ix_settlement_adjustments_status",
    "ix_determinations_status_proposed",
    "ix_disputes_status_created",
    "ix_admin_audit_target",
    "ix_admin_audit_actor",
    "ix_admin_audit_action",
    "ix_market_audit_created_id",
    "ix_market_audit_actor",
    "ix_sync_runs_source_id",
    "ix_webhook_deliveries_webhook_id",
    "ix_observations_source_id",
    "ix_observations_series_id",
    "ix_raw_payloads_fetched_id",
    "ix_push_deliveries_status",
}


def make_client(app, phone, name="Test"):
    client = TestClient(app)
    res = client.post("/api/register", json={
        "phone": phone, "name": name, "password": "password1", "adult": True,
    })
    assert res.status_code == 200, res.text
    return client


def make_admin(path, phone, role, client=None):
    con = db.connect(path)
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1,admin_role=?,totp_secret=?,totp_enabled=1 WHERE phone=?",
        (role, secret, phone),
    )
    con.commit()
    con.close()
    if client is not None:
        login = client.post("/api/admin/login", json={
            "phone": phone, "password": "password1", "totp_code": main.totp_code(secret),
        })
        assert login.status_code == 200, login.text
    return secret


def _setup_app(tmp_path, **extra):
    path = str(tmp_path / "m0.db")
    bdir = str(tmp_path / "backups")
    settings = Settings(db_path=path, mode="play", csrf_required=0, backup_directory=bdir, **extra)
    app = main.create_app(settings)
    return path, bdir, app


def test_migration_24_indexes_audit_columns_triggers_and_pg_parity(tmp_path):
    path, _, _ = _setup_app(tmp_path)
    con = db.connect(path)
    try:
        version = con.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
        assert version >= 24

        indexes = {
            row["name"]
            for row in con.execute(
                "SELECT name FROM sqlite_master WHERE type='index'"
            ).fetchall()
        }
        assert EXPECTED_M24_INDEXES.issubset(indexes), EXPECTED_M24_INDEXES - indexes

        audit_cols = {
            row["name"]
            for row in con.execute("PRAGMA table_info(admin_audit)").fetchall()
        }
        for col in ("reason", "outcome", "before_json", "after_json", "request_id"):
            assert col in audit_cols

        # Append-only triggers enforce immutability on admin_audit and market_audit.
        with db.tx(con):
            aid = con.execute(
                "INSERT INTO admin_audit (actor_id,action,target_type,target_id,details,created,reason,outcome) "
                "VALUES (1,'test-action','market',1,'{}',?,'Testing','success')",
                (time.time(),),
            ).lastrowid
            mid = con.execute(
                "INSERT INTO market_audit (market_id,actor_id,action,from_status,to_status,details,created) "
                "VALUES (1,1,'test-mkt','open','paused','{}',?)",
                (time.time(),),
            ).lastrowid
        with pytest.raises(sqlite3.IntegrityError):
            con.execute("UPDATE admin_audit SET action='tampered' WHERE id=?", (aid,))
        with pytest.raises(sqlite3.IntegrityError):
            con.execute("DELETE FROM admin_audit WHERE id=?", (aid,))
        with pytest.raises(sqlite3.IntegrityError):
            con.execute("UPDATE market_audit SET action='tampered' WHERE id=?", (mid,))
        with pytest.raises(sqlite3.IntegrityError):
            con.execute("DELETE FROM market_audit WHERE id=?", (mid,))
    finally:
        con.close()

    # Verify PostgreSQL schema string defines every M24 index and audit column.
    pg_indexes = set(re.findall(r"CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+(\w+)", pg.POSTGRES_SCHEMA))
    assert EXPECTED_M24_INDEXES.issubset(pg_indexes), EXPECTED_M24_INDEXES - pg_indexes
    for col in ("reason", "outcome", "before_json", "after_json", "request_id"):
        assert re.search(rf"\b{col}\b", pg.POSTGRES_SCHEMA), f"Missing {col} in POSTGRES_SCHEMA"


def test_users_v2_cursor_pagination_tiebreaker_filters_and_pii_masking(tmp_path):
    path, _, app = _setup_app(tmp_path)
    owner = make_client(app, "0782000001", "Owner")
    support = make_client(app, "0782000002", "Support")
    read_only = make_client(app, "0782000003", "Reader")
    make_admin(path, "250782000001", "owner", owner)
    make_admin(path, "250782000002", "support", support)
    make_admin(path, "250782000003", "read_only", read_only)

    # Create 5 traders sharing the EXACT same created timestamp to verify deterministic tie-breaking.
    same_ts = time.time() - 100
    con = db.connect(path)
    with db.tx(con):
        for idx in range(5):
            con.execute(
                "INSERT INTO users (phone,name,pw_hash,kyc_status,balance,deposit_limit,excluded_until,created) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (
                    f"25078999900{idx}",
                    f"Trader {idx}",
                    "x",
                    "pending" if idx % 2 == 0 else "verified",
                    0,
                    10000,
                    time.time() + 86400 if idx == 4 else 0,
                    same_ts,
                ),
            )
    con.close()

    # Step through ALL pages with limit=2 and verify zero duplicates and zero omissions.
    seen_ids = []
    cursor = None
    for _ in range(10):
        params = {"limit": 2, "sort": "created_desc"}
        if cursor:
            params["cursor"] = cursor
        resp = support.get("/api/admin/v2/users", params=params)
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["page"]["mode"] == "cursor"
        assert body["page"]["returned"] == len(body["items"])
        assert body["page"]["total"] == 8  # 3 admins + 5 traders
        seen_ids.extend(item["id"] for item in body["items"])
        if not body["page"]["has_more"]:
            assert body["page"]["next_cursor"] is None
            break
        cursor = body["page"]["next_cursor"]
        assert cursor is not None
    assert len(seen_ids) == 8
    assert len(set(seen_ids)) == 8

    # Filter checks
    kyc_pending = support.get("/api/admin/v2/users", params={"kyc_status": "pending"}).json()
    assert kyc_pending["page"]["total"] == 3
    suspended = support.get("/api/admin/v2/users", params={"suspended": "true"}).json()
    assert suspended["page"]["total"] == 1
    assert suspended["items"][0]["suspended"] is True

    # PII masking for read_only vs full phone for support
    ro_item = read_only.get("/api/admin/v2/users", params={"q": "250789999000"}).json()["items"][0]
    sup_item = support.get("/api/admin/v2/users", params={"q": "250789999000"}).json()["items"][0]
    assert "••••" in ro_item["phone"]
    assert sup_item["phone"] == "250789999000"

    # Validation checks
    assert support.get("/api/admin/v2/users", params={"limit": 0}).status_code == 400
    assert support.get("/api/admin/v2/users", params={"limit": 101}).status_code == 400
    assert support.get("/api/admin/v2/users", params={"cursor": "not-valid-base64!!!"}).status_code == 400
    assert support.get("/api/admin/v2/users", params={"kyc_status": "bogus"}).status_code == 400
    assert support.get("/api/admin/v2/users", params={"created_from": 200, "created_to": 100}).status_code == 400


def test_orders_trades_markets_ledger_payments_pagination_and_investigations(tmp_path):
    path, _, app = _setup_app(tmp_path)
    owner = make_client(app, "0782001001", "Owner")
    finance = make_client(app, "0782001002", "Finance")
    trader_a = make_client(app, "0782001003", "Alice")
    trader_b = make_client(app, "0782001004", "Bob")
    make_admin(path, "250782001001", "owner", owner)
    make_admin(path, "250782001002", "finance", finance)

    con = db.connect(path)
    con.execute("UPDATE users SET phone_verified=1 WHERE phone IN ('250782001003','250782001004')")
    con.commit()
    con.close()
    assert trader_a.post("/api/deposit", json={"amount": 20_000}).status_code == 200
    assert trader_b.post("/api/deposit", json={"amount": 20_000}).status_code == 200

    market_id = trader_a.get("/api/markets").json()[0]["id"]
    # Create 3 trades + 1 resting order
    for _ in range(3):
        assert trader_a.post("/api/orders", json={"market_id": market_id, "side": "yes", "price": 55, "qty": 2}).status_code == 200
        assert trader_b.post("/api/orders", json={"market_id": market_id, "side": "no", "price": 45, "qty": 2}).status_code == 200
    assert trader_a.post("/api/orders", json={"market_id": market_id, "side": "yes", "price": 40, "qty": 3}).status_code == 200

    # Paginated markets include open_order_count & trade_volume_contracts without N+1
    mkts = owner.get("/api/admin/v2/markets", params={"status": "open", "limit": 50}).json()
    target_mkt = next(m for m in mkts["items"] if m["id"] == market_id)
    assert target_mkt["open_order_count"] == 1
    assert target_mkt["trade_volume_contracts"] == 6

    # Orders pagination
    ords_p1 = owner.get("/api/admin/orders", params={"market_id": market_id, "limit": 3}).json()
    assert ords_p1["page"]["total"] == 7
    assert ords_p1["page"]["has_more"] is True
    ords_p2 = owner.get("/api/admin/orders", params={"market_id": market_id, "limit": 3, "cursor": ords_p1["page"]["next_cursor"]}).json()
    assert not (set(x["id"] for x in ords_p1["items"]) & set(x["id"] for x in ords_p2["items"]))

    # Trades pagination & bot filter
    trades = owner.get("/api/admin/trades", params={"market_id": market_id, "bot_only": "false", "limit": 2}).json()
    assert trades["page"]["total"] == 3
    assert trades["page"]["has_more"] is True
    assert all(t["has_bot_participant"] is False for t in trades["items"])

    # Ledger Explorer + sibling correlation
    led = finance.get("/api/admin/ledger", params={"limit": 5}).json()
    assert led["page"]["total"] > 0
    assert led["page"]["has_more"] is True
    entry_id = led["items"][0]["id"]
    detail = finance.get(f"/api/admin/ledger/{entry_id}").json()
    assert detail["entry"]["id"] == entry_id
    if detail["entry"]["ref"]:
        assert len(detail["siblings"]) >= 1

    # Payments pagination
    pays = finance.get("/api/admin/payments", params={"direction": "deposit", "limit": 1}).json()
    assert pays["page"]["total"] >= 0

    # Healthy financial investigation
    inv = finance.get("/api/admin/finance/investigations").json()
    assert inv["overall_ok"] is True
    assert inv["zero_sum"]["ok"] is True
    assert inv["user_balance_mismatches"]["count"] == 0
    assert inv["unbalanced_refs"]["items"] == []

    # Inject synthetic inconsistencies to prove investigation catches every defect honestly
    alice_id = trader_a.get("/api/me").json()["id"]
    con = db.connect(path)
    with db.tx(con):
        con.execute("UPDATE users SET balance = balance + 777 WHERE id=?", (alice_id,))
        con.execute(
            "INSERT INTO ledger (user_id,account,amount,kind,ref,created) VALUES (?,?,?,?,?,?)",
            (alice_id, "user", 500, "test-drift", "broken-ref-1", time.time()),
        )
        con.execute(
            "INSERT INTO settlement_adjustments (market_id,user_id,amount,reason,proposer_id,approver_id,status,created,approved_at) "
            "VALUES (?,?,?,?,?,?,?,?,?)",
            (market_id, alice_id, 250_000, "Large manual test", 1, 2, "approved", time.time(), time.time()),
        )
    con.close()

    inv_bad = finance.get("/api/admin/finance/investigations", params={"large_threshold": 100_000}).json()
    assert inv_bad["overall_ok"] is False
    assert inv_bad["zero_sum"]["ok"] is False
    assert inv_bad["zero_sum"]["delta"] == 500
    assert inv_bad["user_balance_mismatches"]["count"] == 1
    assert inv_bad["unbalanced_refs"]["items"][0]["ref"] == "broken-ref-1"
    assert len(inv_bad["settlement_adjustments"]["approved_missing_ledger"]["items"]) == 1
    assert len(inv_bad["settlement_adjustments"]["large_adjustments"]["items"]) == 1


def test_global_search_permission_enforcement_and_unauthorized_access(tmp_path):
    path, _, app = _setup_app(tmp_path)
    owner = make_client(app, "0782002001", "Owner")
    support = make_client(app, "0782002002", "Support")
    finance = make_client(app, "0782002003", "Finance")
    creator = make_client(app, "0782002004", "Creator")
    trader = make_client(app, "0782002005", "TargetTrader")
    anon = TestClient(app)

    make_admin(path, "250782002001", "owner", owner)
    make_admin(path, "250782002002", "support", support)
    make_admin(path, "250782002003", "finance", finance)
    make_admin(path, "250782002004", "market_creator", creator)

    # Unauthorized checks
    for ep in (
        "/api/admin/v2/users",
        "/api/admin/v2/markets",
        "/api/admin/orders",
        "/api/admin/trades",
        "/api/admin/ledger",
        "/api/admin/finance/investigations",
        "/api/admin/search?q=test",
        "/api/admin/health/workers",
        "/api/admin/health/push",
        "/api/admin/health/backups",
        "/api/admin/health/postgres",
    ):
        assert anon.get(ep).status_code == 401, ep
        assert trader.get(ep).status_code == 403, ep

    # Role scoping checks
    assert support.get("/api/admin/ledger").status_code == 403
    assert support.get("/api/admin/finance/investigations").status_code == 403
    assert finance.get("/api/admin/v2/users").status_code == 403
    assert creator.get("/api/admin/ledger").status_code == 403

    # Search permission enforcement
    sup_search = support.get("/api/admin/search", params={"q": "TargetTrader"}).json()
    assert "users" in sup_search["searched_types"]
    assert "ledger" in sup_search["excluded_by_permission"]
    assert "payments" in sup_search["excluded_by_permission"]
    assert any(i["entity_type"] == "users" and "TargetTrader" in i["label"] for i in sup_search["items"])

    fin_search = finance.get("/api/admin/search", params={"q": "TargetTrader"}).json()
    assert "users" in fin_search["excluded_by_permission"]
    assert "ledger" in fin_search["searched_types"]
    assert not any(i["entity_type"] == "users" for i in fin_search["items"])

    # Exact ID search & validation
    tid = trader.get("/api/me").json()["id"]
    exact = owner.get("/api/admin/search", params={"q": f"#{tid}", "types": "users"}).json()
    assert any(i["id"] == tid for i in exact["items"])
    assert owner.get("/api/admin/search", params={"q": "   "}).status_code == 400
    assert owner.get("/api/admin/search", params={"q": "x", "types": "nonexistent"}).status_code == 400
    assert owner.get("/api/admin/search", params={"q": "x" * 121}).status_code == 400


def test_audit_explorer_moderation_audit_evidence_verify_and_health_endpoints(tmp_path):
    path, bdir, app = _setup_app(tmp_path)
    owner = make_client(app, "0782003001", "Owner")
    finance = make_client(app, "0782003002", "Finance")
    resolver = make_client(app, "0782003003", "Resolver")
    make_admin(path, "250782003001", "owner", owner)
    make_admin(path, "250782003002", "finance", finance)
    make_admin(path, "250782003003", "resolver", resolver)

    # Reconcile writes structured admin_audit
    assert finance.post("/api/admin/reconcile").status_code == 200
    # Pause & close write admin_audit with before/after & orders_cancelled
    market_id = owner.get("/api/markets").json()[0]["id"]
    assert owner.post(f"/api/admin/markets/{market_id}/pause").status_code == 200
    assert owner.post(f"/api/admin/markets/{market_id}/close").status_code == 200

    all_audit = owner.get("/api/admin/v2/audit", params={"source": "all", "limit": 50}).json()
    actions = {item["action"] for item in all_audit["items"]}
    assert "reconcile-run" in actions
    assert "market-paused" in actions
    assert "market-closed" in actions

    # Filter admin audit by action
    paused_only = owner.get("/api/admin/v2/audit", params={"source": "admin", "action": "market-paused"}).json()
    assert paused_only["page"]["total"] == 1
    assert paused_only["items"][0]["before_parsed"]["status"] == "open"
    assert paused_only["items"][0]["after_parsed"]["status"] == "paused"

    # Legacy audit shape preserved
    legacy_audit = owner.get("/api/admin/audit").json()
    assert "admin" in legacy_audit and "market" in legacy_audit

    # Seed webhook + multiple deliveries (beyond legacy LIMIT 1), API key usage, evidence, source runs, worker lease, push, backup
    con = db.connect(path)
    with db.tx(con):
        wh_id = con.execute(
            "INSERT INTO webhooks (url,secret_encrypted,event_types,enabled,created) VALUES (?,?,?,?,?)",
            ("https://example.com/hook", "enc", '["test"]', 1, time.time()),
        ).lastrowid
        for i in range(4):
            con.execute(
                "INSERT INTO webhook_deliveries (webhook_id,event,payload,status,attempts,created,next_attempt_at) "
                "VALUES (?,?,?,?,?,?,?)",
                (wh_id, "test", "{}", "failed" if i == 3 else "sent", 1, time.time(), time.time()),
            )
        ds_id = con.execute(
            "INSERT INTO data_sources (source_key,name,enabled,config_encrypted,health,created,updated) "
            "VALUES ('nisr_cpi','NISR CPI',1,'enc','healthy',?,?)",
            (time.time(), time.time()),
        ).lastrowid
        for i in range(3):
            con.execute(
                "INSERT INTO sync_runs (source_id,job_type,started,ended,outcome,http_status) VALUES (?,?,?,?,?,?)",
                (ds_id, "manual", time.time(), time.time(), "error" if i == 2 else "success", 500 if i == 2 else 200),
            )
        key_id = con.execute(
            "INSERT INTO api_keys (name,key_hash,prefix,scopes,rate_limit,enabled,created) VALUES (?,?,?,?,?,?,?)",
            ("TestKey", "hash_secret", "esekoko_1234", '["markets:read"]', 60, 1, time.time()),
        ).lastrowid
        con.execute(
            "INSERT INTO api_key_usage (key_id,minute,count) VALUES (?,?,?)",
            (key_id, int(time.time() // 60), 17),
        )
        payload = evidence.store_raw_payload(con, None, "https://statistics.gov.rw/cpi", "Urban YoY 21.5%", save_artifact=False)
        con.execute(
            "INSERT INTO worker_leases (job_name,lease_owner,lease_expiry,updated) VALUES (?,?,?,?)",
            ("connectors", "worker-test", time.time() + 120, time.time()),
        )
        con.execute(
            "INSERT INTO push_outbox (event_id,user_id,event_type,entity_id,created,status) VALUES (?,?,?,?,?,?)",
            ("evt:1", 1, "order_filled", "1", time.time(), "failed"),
        )
        con.execute(
            "INSERT INTO admin_audit (actor_id,action,target_type,target_id,details,created) VALUES (1,'moderation.post_hidden','social_post',9,'{}',?)",
            (time.time(),),
        )
    con.close()

    # Create a real backup file with sidecar inside bdir
    backups.backup(path, bdir)

    # Webhook deliveries pagination (returns all 4 across pages)
    wh_p1 = owner.get(f"/api/admin/webhooks/{wh_id}/deliveries", params={"limit": 2}).json()
    assert wh_p1["page"]["total"] == 4
    assert wh_p1["page"]["has_more"] is True

    # Source runs v2 pagination
    sr = owner.get(f"/api/admin/v2/data-sources/{ds_id}/runs", params={"outcome": "error"}).json()
    assert sr["page"]["total"] == 1

    # Moderation audit read-back
    mod_audit = owner.get("/api/admin/moderation/audit").json()
    assert any(item["action"] == "moderation.post_hidden" for item in mod_audit["items"])

    # Evidence list (no body blob) & verify endpoint
    ev_list = resolver.get("/api/admin/evidence").json()
    assert ev_list["page"]["total"] == 1
    assert "body" not in ev_list["items"][0]
    ev_verify = resolver.post(f"/api/admin/evidence/{payload['id']}/verify", json={"reason": "M0 test verify"}).json()
    assert ev_verify["verified"] is True

    # API key usage (no key_hash exposed)
    usage = owner.get(f"/api/admin/api-keys/{key_id}/usage").json()
    assert usage["total_requests"] == 17
    assert "key_hash" not in usage["api_key"]

    # Operational health endpoints
    workers = owner.get("/api/admin/health/workers").json()
    assert workers["leases"][0]["job_name"] == "connectors"
    assert workers["leases"][0]["expired"] is False

    push_h = owner.get("/api/admin/health/push").json()
    assert push_h["outbox_by_status"]["failed"] == 1

    backup_h = owner.get("/api/admin/health/backups", params={"verify_checksums": "true"}).json()
    assert backup_h["backup_count"] == 1
    assert backup_h["latest_backup"]["checksum_verified"] is True
    assert backup_h["instrumentation"]["restore_drill_history"] == "not_instrumented"

    sources_h = owner.get("/api/admin/health/sources").json()
    assert sources_h["sources"][0]["errors_24h"] == 1
    assert "config_encrypted" not in sources_h["sources"][0]

    pg_h = owner.get("/api/admin/health/postgres").json()
    assert pg_h["capabilities"]["schema_and_migration_defined"] is True
    assert pg_h["capabilities"]["index_parity_defined"] is True
    assert pg_h["capabilities"]["sqlite_to_pg_copy_cli_present"] is True
    assert pg_h["capabilities"]["request_path_integrated"] is True
    assert pg_h["capabilities"]["concurrency_verified_on_pg"] is False


def test_bulk_market_lifecycle_and_telemetry_stream(tmp_path):
    path, _, app = _setup_app(tmp_path)
    owner = make_client(app, "0782004001", "Owner")
    creator = make_client(app, "0782004002", "Creator")
    read_only = make_client(app, "0782004003", "ReadOnly")
    trader = make_client(app, "0782004004", "Trader")
    anon = TestClient(app)

    make_admin(path, "250782004001", "owner", owner)
    make_admin(path, "250782004002", "market_creator", creator)
    make_admin(path, "250782004003", "read_only", read_only)

    mkts = owner.get("/api/markets").json()
    m1 = mkts[0]["id"]
    m2 = mkts[1]["id"]

    # Unauthorized & insufficient RBAC cannot run bulk lifecycle
    assert anon.post("/api/admin/v2/markets/bulk-lifecycle", json={"market_ids": [m1], "action": "pause", "reason": "Halted test"}).status_code == 401
    assert trader.post("/api/admin/v2/markets/bulk-lifecycle", json={"market_ids": [m1], "action": "pause", "reason": "Halted test"}).status_code == 403
    assert read_only.post("/api/admin/v2/markets/bulk-lifecycle", json={"market_ids": [m1], "action": "pause", "reason": "Halted test"}).status_code == 403

    # Bulk pause open + nonexistent market
    pause_res = creator.post(
        "/api/admin/v2/markets/bulk-lifecycle",
        json={"market_ids": [m1, m2, 999999], "action": "pause", "reason": "Scheduled maintenance halt"},
    )
    assert pause_res.status_code == 200
    pause_data = pause_res.json()
    assert pause_data["action"] == "pause"
    assert [row["market_id"] for row in pause_data["processed"]] == [m1, m2]
    assert len(pause_data["skipped"]) == 1 and pause_data["skipped"][0]["market_id"] == 999999

    # Bulk resume one market and close the other
    resume_res = creator.post(
        "/api/admin/v2/markets/bulk-lifecycle",
        json={"market_ids": [m1], "action": "resume", "reason": "Feed restored"},
    )
    assert resume_res.status_code == 200
    assert resume_res.json()["processed"][0]["to_status"] == "open"

    close_res = creator.post(
        "/api/admin/v2/markets/bulk-lifecycle",
        json={"market_ids": [m2], "action": "close", "reason": "Window ended"},
    )
    assert close_res.status_code == 200
    assert close_res.json()["processed"][0]["to_status"] == "closed"

    # Audit log records bulk transitions
    audit_res = owner.get("/api/admin/v2/audit", params={"source": "admin", "limit": 20}).json()
    bulk_actions = {item["action"] for item in audit_res["items"]}
    assert {"market-paused", "market-resumed", "market-closed"} <= bulk_actions

    # SSE telemetry stream requires admin role and emits posture event
    assert anon.get("/api/admin/v2/stream?max_events=1").status_code == 401
    assert trader.get("/api/admin/v2/stream?max_events=1").status_code == 403

    stream_res = read_only.get("/api/admin/v2/stream?max_events=1")
    assert stream_res.status_code == 200
    assert stream_res.headers["content-type"].startswith("text/event-stream")
    lines = [line for line in stream_res.text.splitlines() if line.strip()]
    assert any(line == "event: posture" for line in lines)
    data_line = next(line for line in lines if line.startswith("data: "))
    payload = json.loads(data_line[len("data: "):])
    assert "emergency_stop" in payload
    assert "open_markets" in payload
    assert "open_orders" in payload
    assert "latest_audit_id" in payload


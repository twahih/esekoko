"""Pre-install verification tests:
1. Real-API secret rotation across every encrypted store + abort-on-undecryptable guarantee.
2. Schema upgrade from v38 (with realistic data) to migration 39, plus harmless double-run.
"""
from __future__ import annotations

import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import (
    ai_pipeline,
    connectors,
    db,
    env_loader,
    main,
    migrations,
    secrets_tool,
)
from app.config import Settings
from app.sources import youtube_api


def _setup_app(db_path: Path, bdir: Path, connector_key: str, **extra):
    settings = Settings(
        db_path=str(db_path),
        mode="play",
        csrf_required=0,
        backup_directory=str(bdir),
        connector_secret_key=connector_key,
        admin_step_up_ttl_seconds=300,
        **extra,
    )
    app = main.create_app(settings)
    return settings, app


def _make_admin(db_path: Path, app, phone: str, role: str = "super_admin"):
    client = TestClient(app)
    res = client.post(
        "/api/register",
        json={"phone": phone, "name": "Owner", "password": "password1", "adult": True},
    )
    assert res.status_code == 200, res.text
    norm_phone = res.json()["phone"] if "phone" in res.json() else f"250{phone.lstrip('0')}"
    con = db.connect(str(db_path))
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1,admin_role=?,totp_secret=?,totp_enabled=1 WHERE phone=?",
        (role, secret, norm_phone),
    )
    con.commit()
    con.close()
    login = client.post(
        "/api/admin/login",
        json={"phone": norm_phone, "password": "password1", "totp_code": main.totp_code(secret)},
    )
    assert login.status_code == 200, login.text
    su = client.post("/api/admin/totp/step-up", json={"code": main.totp_code(secret)})
    assert su.status_code == 200, su.text
    return client, secret, norm_phone


def _login_admin(app, phone: str, secret: str):
    client = TestClient(app)
    login = client.post(
        "/api/admin/login",
        json={"phone": phone, "password": "password1", "totp_code": main.totp_code(secret)},
    )
    assert login.status_code == 200, login.text
    su = client.post("/api/admin/totp/step-up", json={"code": main.totp_code(secret)})
    assert su.status_code == 200, su.text
    return client


def test_rotation_real_api_roundtrip_all_stores(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(connectors, "safe_url", lambda url: url)
    monkeypatch.setattr(
        youtube_api,
        "resolve_channel",
        lambda _ref, **_kw: {
            "channel_id": "UC1122334455667788990011",
            "uploads_playlist_id": "UU1122334455667788990011",
            "channel_title": "Rotate Test YT",
            "canonical_url": "https://www.youtube.com/channel/UC1122334455667788990011",
        },
    )

    db_file = tmp_path / "rot_api.db"
    bdir = tmp_path / "backups"
    env_file = tmp_path / ".env"
    old_key = "old-key-before-rotation-0123456789abcdef"
    env_file.write_text(f"CONNECTOR_SECRET_KEY={old_key}\nID_PEPPER=keep-me\n", encoding="utf-8")

    # Save ALL four encrypted stores through the real HTTP APIs using old_key.
    _, app_old = _setup_app(db_file, bdir, old_key)
    admin_old, totp_sec, norm_phone = _make_admin(db_file, app_old, "0780000201", "super_admin")

    # 1. data_sources.config_encrypted (Discovery YouTube API source)
    yt_secret = "AIzaSyRotationRoundTripSecret001"
    r_src = admin_old.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Rotate Test YT",
            "feed_kind": "youtube_api",
            "channel_ref": "UC1122334455667788990011",
            "default_category": "Economy",
            "language": "en",
            "api_key": yt_secret,
        },
    )
    assert r_src.status_code == 200, r_src.text
    yt_id = r_src.json()["id"]

    # 2. connectors.config_encrypted
    conn_secret = "Bearer super-secret-connector-token"
    r_conn = admin_old.post(
        "/api/admin/connectors",
        json={
            "type": "generic_http_json",
            "name": "Rotate Test Connector",
            "enabled": True,
            "config": {
                "url": "https://api.example.org/data.json",
                "auth_header": conn_secret,
                "json_path": "value",
                "comparison": ">",
                "threshold": 10,
                "market_id": 1,
                "schedule_seconds": 300,
            },
        },
    )
    assert r_conn.status_code == 200, r_conn.text
    conn_id = r_conn.json()["id"]

    # 3. webhooks.secret_encrypted
    wh_secret = "whsec_rotation_roundtrip_999"
    r_wh = admin_old.post(
        "/api/admin/webhooks",
        json={
            "url": "https://hooks.example.org/esekoko",
            "secret": wh_secret,
            "event_types": ["settlement"],
        },
    )
    assert r_wh.status_code == 200, r_wh.text
    wh_id = r_wh.json()["id"]

    # 4. meta['llm_provider_config']
    llm_secret = "nvapi-rotation-roundtrip-key-777"
    r_ai = admin_old.put(
        "/api/admin/v2/discovery/ai/config",
        json={
            "provider": "nvidia",
            "model": "meta/llama-3.1-8b-instruct",
            "api_key": llm_secret,
            "enabled": True,
            "monthly_cap_usd": 5.0,
        },
    )
    assert r_ai.status_code == 200, r_ai.text
    assert r_ai.json()["config"]["has_api_key"] is True

    # Rotate with --force-new semantics (explicit new strong key)
    monkeypatch.delenv("CONNECTOR_SECRET_KEY", raising=False)
    rot = secrets_tool.rotate_connector_key(
        db_path=db_file,
        env_path=env_file,
        backup_dir=bdir,
        force_new=True,
        old_keys=[old_key],
    )
    assert rot["generated_new_key"] is True
    assert rot["reencrypted"]["data_sources"] >= 1
    assert rot["reencrypted"]["connectors"] == 1
    assert rot["reencrypted"]["webhooks"] == 1
    assert rot["reencrypted"]["meta_llm"] == 1

    env_after = dict(env_loader.parse_env_file(env_file))
    new_key = env_after["CONNECTOR_SECRET_KEY"]
    assert new_key != old_key
    assert secrets_tool.is_strong_connector_key(new_key)
    assert env_after["ID_PEPPER"] == "keep-me"

    # Boot fresh app with new_key and read back ALL 4 stores via real HTTP APIs
    _, app_new = _setup_app(db_file, bdir, new_key)
    admin_new = _login_admin(app_new, norm_phone, totp_sec)

    yt_read = admin_new.get(f"/api/admin/v2/discovery/sources/{yt_id}")
    assert yt_read.status_code == 200, yt_read.text
    assert yt_read.json()["config"]["has_custom_secret"] is True
    assert yt_secret not in yt_read.text

    conns_read = admin_new.get("/api/admin/connectors")
    assert conns_read.status_code == 200, conns_read.text
    found_conn = next(c for c in conns_read.json()["instances"] if c["id"] == conn_id)
    assert found_conn["config"]["auth_header"] == "********"
    assert conn_secret not in conns_read.text

    # PUT connector keeping masked secret verifies decryption with new_key works via API
    conn_put = admin_new.put(
        f"/api/admin/connectors/{conn_id}",
        json={
            "name": "Rotate Test Connector Updated",
            "enabled": True,
            "config": {
                "url": "https://api.example.org/data.json",
                "auth_header": "********",
                "json_path": "value",
                "comparison": ">",
                "threshold": 12,
                "market_id": 1,
                "schedule_seconds": 300,
            },
        },
    )
    assert conn_put.status_code == 200, conn_put.text

    whs_read = admin_new.get("/api/admin/webhooks")
    assert whs_read.status_code == 200, whs_read.text
    assert any(w["id"] == wh_id for w in whs_read.json())

    ai_read = admin_new.get("/api/admin/v2/discovery/ai/config")
    assert ai_read.status_code == 200, ai_read.text
    assert ai_read.json()["config"]["has_api_key"] is True
    assert ai_read.json()["config"]["model"] == "meta/llama-3.1-8b-instruct"
    assert llm_secret not in ai_read.text

    # Verify exact decrypted plaintext values match originals with new_key (and fail with old_key)
    con = db.connect(str(db_file))
    try:
        raw_ds = con.execute("SELECT config_encrypted FROM data_sources WHERE id=?", (yt_id,)).fetchone()[0]
        raw_cn = con.execute("SELECT config_encrypted FROM connectors WHERE id=?", (conn_id,)).fetchone()[0]
        raw_wh = con.execute("SELECT secret_encrypted FROM webhooks WHERE id=?", (wh_id,)).fetchone()[0]
        raw_ai = con.execute(
            "SELECT value FROM meta WHERE key=?", (ai_pipeline.META_CONFIG_KEY,)
        ).fetchone()[0]

        assert connectors.decrypt_config(raw_ds, new_key)["api_key"] == yt_secret
        assert connectors.decrypt_config(raw_cn, new_key)["auth_header"] == conn_secret
        assert connectors.decrypt_config(raw_wh, new_key)["secret"] == wh_secret
        assert connectors.decrypt_config(raw_ai, new_key)["api_key"] == llm_secret

        for raw in (raw_ds, raw_cn, raw_wh, raw_ai):
            with pytest.raises(Exception):
                connectors.decrypt_config(raw, old_key)
    finally:
        con.close()


def test_rotation_aborts_with_nothing_changed_on_undecryptable_value(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    db_file = tmp_path / "rot_abort.db"
    bdir = tmp_path / "backups"
    env_file = tmp_path / ".env"
    old_key = "valid-existing-key-0123456789abcdef"
    env_original = f"CONNECTOR_SECRET_KEY={old_key}\nID_PEPPER=keep-me\n"
    env_file.write_text(env_original, encoding="utf-8")

    _setup_app(db_file, bdir, old_key)
    con = db.connect(str(db_file))
    now = time.time()
    try:
        good_enc = connectors.encrypt_config({"api_key": "good-secret"}, old_key)
        bad_enc = connectors.encrypt_config({"api_key": "mystery"}, "completely-unknown-key-999999999999")
        with db.tx(con):
            con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, health, created, updated) "
                "VALUES ('youtube_data_api_good', 'Good DS', 1, ?, 'unknown', ?, ?)",
                (good_enc, now, now),
            )
            con.execute(
                "INSERT INTO connectors (type, name, enabled, config_encrypted, created, updated) "
                "VALUES ('generic_http_json', 'Good Conn', 1, ?, ?, ?)",
                (good_enc, now, now),
            )
            con.execute(
                "INSERT INTO webhooks (url, secret_encrypted, event_types, enabled, created) "
                "VALUES ('https://hooks.example.org/wh', ?, '[\"settlement\"]', 1, ?)",
                (good_enc, now),
            )
            # Corrupt/undecryptable value in the LAST store (meta['llm_provider_config'])
            con.execute(
                "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)",
                (ai_pipeline.META_CONFIG_KEY, bad_enc),
            )
        before_ds = con.execute("SELECT id, config_encrypted FROM data_sources ORDER BY id").fetchall()
        before_cn = con.execute("SELECT id, config_encrypted FROM connectors ORDER BY id").fetchall()
        before_wh = con.execute("SELECT id, secret_encrypted FROM webhooks ORDER BY id").fetchall()
        before_ai = con.execute("SELECT value FROM meta WHERE key=?", (ai_pipeline.META_CONFIG_KEY,)).fetchone()[0]
    finally:
        con.close()

    monkeypatch.delenv("CONNECTOR_SECRET_KEY", raising=False)
    with pytest.raises(RuntimeError, match="Could not decrypt"):
        secrets_tool.rotate_connector_key(
            db_path=db_file,
            env_path=env_file,
            backup_dir=bdir,
            force_new=True,
        )

    # .env must be byte-for-byte unchanged
    assert env_file.read_text(encoding="utf-8") == env_original

    # Every encrypted row must remain completely unchanged (rolled back atomically)
    con = db.connect(str(db_file))
    try:
        after_ds = con.execute("SELECT id, config_encrypted FROM data_sources ORDER BY id").fetchall()
        after_cn = con.execute("SELECT id, config_encrypted FROM connectors ORDER BY id").fetchall()
        after_wh = con.execute("SELECT id, secret_encrypted FROM webhooks ORDER BY id").fetchall()
        after_ai = con.execute("SELECT value FROM meta WHERE key=?", (ai_pipeline.META_CONFIG_KEY,)).fetchone()[0]
        assert [tuple(r) for r in after_ds] == [tuple(r) for r in before_ds]
        assert [tuple(r) for r in after_cn] == [tuple(r) for r in before_cn]
        assert [tuple(r) for r in after_wh] == [tuple(r) for r in before_wh]
        assert after_ai == before_ai
    finally:
        con.close()


def test_upgrade_v38_to_v39_and_double_run_idempotent(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "legacy_v38.db"
    key = "dev-only-connector-key"
    monkeypatch.setenv("CONNECTOR_SECRET_KEY", key)

    # Create base schema stopping at version 38 (excluding migration 39)
    all_migrations = list(migrations.MIGRATIONS)
    monkeypatch.setattr(
        migrations,
        "MIGRATIONS",
        [m for m in all_migrations if m[0] < 39],
    )
    db.init(str(db_file), mode="play")
    monkeypatch.setattr(
        migrations,
        "MIGRATIONS",
        [m for m in all_migrations if m[0] <= 39],
    )

    con = db.connect(str(db_file))
    try:
        max_v = con.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
        assert max_v == 38

        # Confirm v39 columns do NOT exist yet
        ds_cols_before = {r["name"] for r in con.execute("PRAGMA table_info(data_sources)").fetchall()}
        ci_cols_before = {r["name"] for r in con.execute("PRAGMA table_info(content_items)").fetchall()}
        assert "archived" not in ds_cols_before
        assert "withdrawn" not in ci_cols_before

        # Seed realistic v38 data
        now = time.time()
        enc_rss = connectors.encrypt_config(
            {"feed_url": "https://news.example.org/rss", "feed_kind": "news_rss", "publisher_name": "News Org"},
            key,
        )
        enc_yt = connectors.encrypt_config(
            {"channel_input": "UC0000000000000000000001", "feed_kind": "youtube_api", "poll_interval_seconds": 600},
            key,
        )
        enc_existing = connectors.encrypt_config(
            {"feed_url": "https://keep.example.org/rss", "feed_kind": "official_rss", "poll_interval_seconds": 900},
            key,
        )
        with db.tx(con):
            rss_id = int(con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, health, created, updated) "
                "VALUES ('rss_atom_old', 'Old RSS', 1, ?, 'healthy', ?, ?)",
                (enc_rss, now, now),
            ).lastrowid)
            yt_id = int(con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, health, created, updated) "
                "VALUES ('youtube_data_api_old', 'Old YT', 1, ?, 'unknown', ?, ?)",
                (enc_yt, now, now),
            ).lastrowid)
            dis_id = int(con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, health, created, updated) "
                "VALUES ('rss_atom_disabled', 'Disabled RSS', 0, ?, 'paused', ?, ?)",
                (enc_rss, now, now),
            ).lastrowid)
            keep_id = int(con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, health, created, updated) "
                "VALUES ('rss_atom_existing', 'Keep RSS', 1, ?, 'healthy', ?, ?)",
                (enc_existing, now, now),
            ).lastrowid)
            con.execute(
                "INSERT INTO sync_jobs (source_id, job_type, schedule_seconds, next_run) "
                "VALUES (?, 'discovery_poll', 900, ?)",
                (keep_id, now + 450),
            )
            cluster_id = int(con.execute(
                "INSERT INTO story_clusters (category, title_en, summary_en, status, source_count, first_seen_at, last_updated_at) "
                "VALUES ('Economy', 'Legacy cluster', 'Legacy summary', 'published', 1, ?, ?)",
                (now, now),
            ).lastrowid)
            item_id = int(con.execute(
                "INSERT INTO content_items (cluster_id, data_source_id, item_type, canonical_url, content_hash, title, "
                "publisher_name, language, excerpt, published_at, fetched_at, status) "
                "VALUES (?, ?, 'article', 'https://news.example.org/a1', 'hash-a1', 'Legacy item', "
                "'News Org', 'en', 'Excerpt', ?, ?, 'published')",
                (cluster_id, rss_id, now, now),
            ).lastrowid)

        # First upgrade: v38 -> v39
        migrations.run(con)

        assert con.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0] == 39
        ds_cols_after = {r["name"] for r in con.execute("PRAGMA table_info(data_sources)").fetchall()}
        ci_cols_after = {r["name"] for r in con.execute("PRAGMA table_info(content_items)").fetchall()}
        assert "archived" in ds_cols_after and "archived_at" in ds_cols_after
        assert "withdrawn" in ci_cols_after and "withdrawn_at" in ci_cols_after

        # Existing data preserved with safe defaults
        assert con.execute("SELECT archived FROM data_sources WHERE id=?", (rss_id,)).fetchone()[0] == 0
        assert con.execute("SELECT withdrawn FROM content_items WHERE id=?", (item_id,)).fetchone()[0] == 0

        # Jobs backfilled correctly
        j_rss = con.execute("SELECT schedule_seconds FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll'", (rss_id,)).fetchone()
        j_yt = con.execute("SELECT schedule_seconds FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll'", (yt_id,)).fetchone()
        j_dis = con.execute("SELECT schedule_seconds FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll'", (dis_id,)).fetchone()
        j_keep = con.execute("SELECT schedule_seconds FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll'", (keep_id,)).fetchone()
        assert j_rss is not None and int(j_rss["schedule_seconds"]) == 1800
        assert j_yt is not None and int(j_yt["schedule_seconds"]) == 600
        assert j_dis is None
        assert j_keep is not None and int(j_keep["schedule_seconds"]) == 900

        snap_jobs_1 = [tuple(r) for r in con.execute("SELECT id, source_id, job_type, schedule_seconds, next_run FROM sync_jobs ORDER BY id").fetchall()]
        snap_ds_1 = [tuple(r) for r in con.execute("SELECT id, source_key, enabled, archived FROM data_sources ORDER BY id").fetchall()]
        snap_ci_1 = [tuple(r) for r in con.execute("SELECT id, withdrawn, status FROM content_items ORDER BY id").fetchall()]
        snap_mig_1 = [tuple(r) for r in con.execute("SELECT version, name FROM schema_migrations ORDER BY version").fetchall()]

        # Second run: migrations.run(con) AND direct m039 call must be completely harmless
        migrations.run(con)
        with db.tx(con):
            migrations.m039_source_lifecycle_and_withdrawal(con)

        assert [tuple(r) for r in con.execute("SELECT id, source_id, job_type, schedule_seconds, next_run FROM sync_jobs ORDER BY id").fetchall()] == snap_jobs_1
        assert [tuple(r) for r in con.execute("SELECT id, source_key, enabled, archived FROM data_sources ORDER BY id").fetchall()] == snap_ds_1
        assert [tuple(r) for r in con.execute("SELECT id, withdrawn, status FROM content_items ORDER BY id").fetchall()] == snap_ci_1
        assert [tuple(r) for r in con.execute("SELECT version, name FROM schema_migrations ORDER BY version").fetchall()] == snap_mig_1
    finally:
        con.close()

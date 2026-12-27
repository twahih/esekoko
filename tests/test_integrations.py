import json
import sqlite3
import time

import pytest
from fastapi.testclient import TestClient

from app import connectors, db, main
from app.config import Settings


class FakeResponse:
    def __init__(self, text='{"data":{"value":22.0}}', status_code=200):
        self.text = text
        self.status_code = status_code

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError("HTTP error")

    def json(self):
        return json.loads(self.text)


def make_owner(app, path, phone="0781111001"):
    client = TestClient(app)
    response = client.post("/api/register", json={
        "phone": phone, "name": "Owner", "password": "password1", "adult": True,
    })
    assert response.status_code == 200
    con = db.connect(path)
    con.execute("UPDATE users SET is_admin=1,admin_role='owner' WHERE phone=?", (
        "250781111001",))
    con.close()
    return client


def test_connector_registry_redacts_secrets_and_proposes_raw_result(tmp_path, monkeypatch):
    path = str(tmp_path / "integrations.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)

    created = owner.post("/api/admin/connectors", json={
        "type": "generic_http_json",
        "name": "Demo JSON source",
        "enabled": True,
        "config": {
            "url": "https://example.com/data",
            "auth_header": "Bearer demo-secret",
            "json_path": "data.value",
            "comparison": ">",
            "threshold": 21.5,
            "market_id": 1,
            "schedule_seconds": 60,
        },
    })
    assert created.status_code == 200, created.text
    connector_id = created.json()["id"]

    listed = owner.get("/api/admin/connectors").json()
    instance = next(item for item in listed["instances"] if item["id"] == connector_id)
    assert instance["config"]["auth_header"] == "********"
    assert "demo-secret" not in json.dumps(instance)

    monkeypatch.setattr(connectors, "fetch_safe", lambda *args, **kwargs: FakeResponse())
    tested = owner.post(f"/api/admin/connectors/{connector_id}/test")
    assert tested.status_code == 200
    assert tested.json()["proposed_outcome"] == "yes"

    ran = owner.post(f"/api/admin/connectors/{connector_id}/run")
    assert ran.status_code == 200
    assert ran.json()["outcome"] == "yes"

    runs = owner.get(f"/api/admin/connectors/{connector_id}/runs").json()
    assert runs[0]["status"] == "success"
    proposals = owner.get("/api/admin/connectors/proposals").json()
    assert proposals[0]["proposed_outcome"] == "yes"
    assert proposals[0]["raw_response"] == '{"data":{"value":22.0}}'


def test_reusable_data_source_framework_dummy(tmp_path):
    path = str(tmp_path / "data_sources.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)

    listed = owner.get("/api/admin/data-sources")
    assert listed.status_code == 200
    assert "dummy" in listed.json()["registry"]

    created = owner.post("/api/admin/data-sources", json={
        "source_key": "dummy",
        "name": "Framework dummy",
        "enabled": True,
        "config": {"label": "Framework check", "api_token": "never-return-this"},
    })
    assert created.status_code == 200, created.text
    source_id = created.json()["id"]

    listed = owner.get("/api/admin/data-sources").json()
    instance = next(row for row in listed["instances"] if row["id"] == source_id)
    assert "never-return-this" not in str(instance)
    assert instance["config"]["api_token"] == "********"

    tested = owner.post(f"/api/admin/data-sources/{source_id}/test")
    assert tested.status_code == 200
    synced = owner.post(f"/api/admin/data-sources/{source_id}/sync")
    assert synced.status_code == 200
    runs = owner.get(f"/api/admin/data-sources/{source_id}/runs").json()
    assert [run["job_type"] for run in runs] == ["manual", "test"]


def test_data_source_routes_require_admin(tmp_path):
    path = str(tmp_path / "data_sources_permissions.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    client = TestClient(app)
    client.post("/api/register", json={
        "phone": "0789999000", "name": "Regular User",
        "password": "password1", "adult": True,
    })
    assert client.get("/api/admin/data-sources").status_code in (401, 403)


def test_private_url_is_blocked_and_real_interfaces_are_marked_unverified(tmp_path):
    path = str(tmp_path / "integrations.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)

    private = owner.post("/api/admin/connectors", json={
        "type": "generic_http_json",
        "name": "Private source",
        "enabled": False,
        "config": {
            "url": "http://127.0.0.1/data",
            "json_path": "value",
            "comparison": ">",
            "threshold": 1,
            "market_id": 1,
            "schedule_seconds": 60,
        },
    })
    assert private.status_code == 400

    registry = owner.get("/api/admin/connectors").json()["registry"]
    by_id = {item["id"]: item for item in registry}
    assert by_id["payment_momo"]["status"] == "unverified"
    assert by_id["sms_real"]["status"] == "unverified"
    assert by_id["payment_airtel"]["status"] == "planned"


def test_signed_webhook_and_read_only_api_key(tmp_path, monkeypatch):
    path = str(tmp_path / "integrations.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)

    webhook = owner.post("/api/admin/webhooks", json={
        "url": "https://example.com/hook",
        "secret": "webhook-signing-secret-123",
        "event_types": ["test"],
    })
    assert webhook.status_code == 200
    webhook_id = webhook.json()["id"]

    seen = {}

    def fake_fetch(url, headers=None, **kwargs):
        seen["url"] = url
        seen["headers"] = headers
        return FakeResponse("", 204)

    monkeypatch.setattr(connectors, "fetch_safe", fake_fetch)
    delivered = owner.post(f"/api/admin/webhooks/{webhook_id}/test")
    assert delivered.status_code == 200
    assert delivered.json()["status"] == "delivered"
    assert seen["headers"]["X-Esekoko-Signature"].startswith("sha256=")

    key = owner.post("/api/admin/api-keys", json={
        "name": "Partner read-only",
        "scopes": ["markets:read"],
        "rate_limit": 1,
    })
    assert key.status_code == 200
    token = key.json()["key"]
    public = TestClient(app)
    assert public.get("/api/v1/markets", headers={
        "X-API-Key": token,
    }).status_code == 200
    assert public.get("/api/v1/markets", headers={
        "X-API-Key": token,
    }).status_code == 429

    revoked = owner.delete(f"/api/admin/api-keys/{key.json()['id']}")
    assert revoked.status_code == 200
    assert public.get("/api/v1/markets", headers={
        "X-API-Key": token,
    }).status_code == 401

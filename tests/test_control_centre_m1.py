"""M1 Control Centre shell serving and auth-boundary tests."""
from fastapi.testclient import TestClient

from app import main
from app.config import Settings


def _make_app(tmp_path, monkeypatch):
    dist = tmp_path / "dist"
    assets = dist / "assets"
    assets.mkdir(parents=True)
    (dist / "index.html").write_text("<html><title>Public Market</title></html>", encoding="utf-8")
    (dist / "control.html").write_text("<html><title>Control Centre</title></html>", encoding="utf-8")
    (assets / "control.js").write_text("console.log('control');", encoding="utf-8")
    monkeypatch.setattr(main, "FRONTEND_DIST", dist)
    return main.create_app(Settings(db_path=str(tmp_path / "m1.sqlite")))


def test_control_routes_serve_control_html_and_keep_public_isolated(tmp_path, monkeypatch):
    app = _make_app(tmp_path, monkeypatch)
    client = TestClient(app)

    root = client.get("/")
    assert root.status_code == 200
    assert "Public Market" in root.text
    assert "Control Centre" not in root.text

    for path in (
        "/control",
        "/control/",
        "/control/login",
        "/control/markets",
        "/control/markets/42",
        "/control/resolutions/disputes",
        "/control/finance/ledger",
        "/control/health",
        "/control/governance/audit",
    ):
        resp = client.get(path)
        assert resp.status_code == 200, f"{path} returned {resp.status_code}"
        assert "Control Centre" in resp.text, f"{path} did not serve control.html"
        assert "Public Market" not in resp.text

    asset = client.get("/assets/control.js")
    assert asset.status_code == 200
    assert "console.log('control')" in asset.text

    # Unauthenticated API requests remain strictly protected.
    assert client.get("/api/admin/me").status_code == 401
    assert client.get("/api/admin/search?q=cpi").status_code == 401
    assert client.get("/api/does-not-exist").status_code == 404


def test_control_returns_503_when_control_html_not_built(tmp_path, monkeypatch):
    dist = tmp_path / "dist-empty"
    dist.mkdir(parents=True)
    (dist / "index.html").write_text("<html><title>Public Market</title></html>", encoding="utf-8")
    monkeypatch.setattr(main, "FRONTEND_DIST", dist)
    app = main.create_app(Settings(db_path=str(tmp_path / "m1-missing.sqlite")))
    client = TestClient(app)

    resp = client.get("/control")
    assert resp.status_code == 503

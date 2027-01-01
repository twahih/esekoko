"""Tests for paginated grouped GET /api/markets/browse endpoint."""
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app import main
from app.config import Settings


def _make_client(tmp_path: Path) -> tuple[TestClient, TestClient]:
    db_path = str(tmp_path / "browse_test.db")
    settings = Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=1)
    app = main.create_app(settings)
    anon = TestClient(app)
    authed = TestClient(app)
    r = authed.post("/api/register", json={"phone": "0781000099", "name": "Browser", "password": "password1", "adult": True})
    assert r.status_code == 200, r.text
    return anon, authed


def test_browse_markets_pagination_and_backward_compat(tmp_path: Path):
    anon, client = _make_client(tmp_path)
    assert anon.get("/api/markets").status_code == 401
    assert anon.get("/api/markets/browse").status_code == 401

    # Legacy /api/markets still returns a plain JSON array
    legacy = client.get("/api/markets")
    assert legacy.status_code == 200
    assert isinstance(legacy.json(), list)

    page1 = client.get("/api/markets/browse", params={"limit": 2, "offset": 0, "status": "all"})
    assert page1.status_code == 200
    body1 = page1.json()
    assert body1["limit"] == 2
    assert body1["offset"] == 0
    assert body1["total"] >= len(body1["items"])
    assert len(body1["items"]) <= 2

    if body1["total"] > 2:
        assert body1["has_more"] is True
        page2 = client.get("/api/markets/browse", params={"limit": 2, "offset": 2, "status": "all"})
        assert page2.status_code == 200
        body2 = page2.json()
        keys1 = {item["group_key"] for item in body1["items"]}
        keys2 = {item["group_key"] for item in body2["items"]}
        assert keys1.isdisjoint(keys2)
    else:
        assert body1["has_more"] is False


def test_browse_markets_filters_and_sorting(tmp_path: Path):
    _, client = _make_client(tmp_path)

    # Hide sports excludes all Sports markets
    no_sports = client.get("/api/markets/browse", params={"hide_sports": True, "status": "all", "limit": 60})
    assert no_sports.status_code == 200
    for item in no_sports.json()["items"]:
        for m in item["markets"]:
            assert m["category"].lower() != "sports"

    # Category filter returns only matching category
    econ = client.get("/api/markets/browse", params={"category": "Economy", "status": "all", "limit": 60})
    assert econ.status_code == 200
    for item in econ.json()["items"]:
        for m in item["markets"]:
            assert m["category"].lower() == "economy"

    # Sort options + reverse
    for sort_key in ("trending", "volatile", "new", "closing", "volume", "fifty"):
        r = client.get("/api/markets/browse", params={"sort": sort_key, "status": "all", "limit": 10})
        assert r.status_code == 200, f"sort={sort_key} failed: {r.text}"

    fwd = client.get("/api/markets/browse", params={"sort": "closing", "status": "all", "limit": 60}).json()["items"]
    rev = client.get(
        "/api/markets/browse",
        params={"sort": "closing", "reverse": True, "status": "all", "limit": 60},
    ).json()["items"]
    assert [i["group_key"] for i in fwd] == list(reversed([i["group_key"] for i in rev]))


def test_browse_markets_rejects_invalid_params(tmp_path: Path):
    _, client = _make_client(tmp_path)
    assert client.get("/api/markets/browse", params={"status": "bogus"}).status_code == 400
    assert client.get("/api/markets/browse", params={"sort": "drop_table"}).status_code == 400
    assert client.get("/api/markets/browse", params={"frequency": "century"}).status_code == 400

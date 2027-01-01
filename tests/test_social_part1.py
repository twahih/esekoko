"""Unit tests for Part 1 social migration, GIF adapter, and text safety helpers."""
from __future__ import annotations

import sqlite3
import tempfile
from pathlib import Path

from app import db, gifs, migrations


def test_social_migration_creates_all_tables():
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "test_social.db"
        con = db.connect(path)
        try:
            con.executescript(db.SCHEMA)
            migrations.run(con)
            tables = {
                r[0]
                for r in con.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
            for expected in (
                "social_posts",
                "social_likes",
                "social_saves",
                "social_blocks",
                "social_follows",
                "social_reports",
                "social_chat_messages",
                "support_messages",
            ):
                assert expected in tables, f"missing table {expected}"
        finally:
            con.close()


def test_gif_local_catalog_and_url_allowlist():
    res = gifs.search_gifs("clutch", limit=5)
    assert res["provider"] == "local"
    assert len(res["items"]) >= 1
    assert all(gifs.is_allowed_gif_url(item["url"]) for item in res["items"])
    assert gifs.is_allowed_gif_url("https://media.giphy.com/media/abc/giphy.gif")
    assert not gifs.is_allowed_gif_url("http://evil.example.com/x.gif")
    assert not gifs.is_allowed_gif_url("javascript:alert(1)")

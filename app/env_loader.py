"""Lightweight stdlib `.env` loader so Python processes load root `.env` natively.

Allows `uvicorn app.main:app`, `python -m app.worker`, and CLI tools to work on
Windows and Linux without requiring `server.ts` or external `python-dotenv`.
Existing process environment variables always take precedence.
"""
from __future__ import annotations

import os
from pathlib import Path

_PROJECT_ROOT = Path(__file__).resolve().parent.parent


def parse_env_file(path: Path) -> list[tuple[str, str]]:
    """Parse key=value pairs from a `.env` file."""
    if not path.is_file():
        return []
    raw = path.read_text(encoding="utf-8-sig")
    entries: list[tuple[str, str]] = []
    for raw_line in raw.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].strip()
        if "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        if not key:
            continue
        val = val.strip()
        if len(val) >= 2 and (
            (val[0] == '"' and val[-1] == '"') or (val[0] == "'" and val[-1] == "'")
        ):
            inner = val[1:-1]
            if val[0] == '"':
                inner = (
                    inner.replace('\\"', '"')
                    .replace("\\n", "\n")
                    .replace("\\r", "\r")
                    .replace("\\\\", "\\")
                )
            val = inner
        else:
            # Strip inline comments in unquoted values: FOO=bar # comment
            if " #" in val:
                val = val.split(" #", 1)[0].strip()
        entries.append((key, val))
    return entries


def load_dotenv(env_path: str | Path | None = None, *, override: bool = False) -> Path | None:
    """Load variables from `.env` into `os.environ`.

    Blank placeholders (`KEY=`) do not overwrite missing variables so `config.py`
    fallback defaults remain valid until a real value is provided.
    """
    target = Path(env_path) if env_path else Path(os.getenv("ENV_FILE") or (_PROJECT_ROOT / ".env"))
    if not target.is_file():
        return None
    for key, val in parse_env_file(target):
        if val == "" and not override:
            continue
        if override or key not in os.environ or os.environ.get(key, "") == "":
            os.environ[key] = val
    return target

"""Idempotent Windows-safe secret rotation and backup utility.

Usage:
    python -m app.secrets_tool rotate-connector-key [--db isoko.db] [--env .env] [--force-new]

What it does:
1. Loads `.env` (if present) and locates the SQLite database.
2. Creates a consistent `sqlite3.Connection.backup()` snapshot + `.sha256` sidecar BEFORE any change.
3. Determines the target `CONNECTOR_SECRET_KEY`:
   - Keeps an existing strong (32+ chars, non-default) `.env` / process key unless `--force-new` is passed.
   - Otherwise generates a strong random 64-hex-char (`secrets.token_hex(32)`) key.
4. Re-encrypts ALL Fernet-encrypted stores (`data_sources.config_encrypted`,
   `connectors.config_encrypted`, `webhooks.secret_encrypted`, `meta['llm_provider_config']`)
   idempotently inside a single SQLite transaction, rolling back cleanly if any ciphertext
   cannot be decrypted.
5. Atomically writes/updates `CONNECTOR_SECRET_KEY` in `.env` while preserving other entries.

Never touches `ID_PEPPER` (rotating `ID_PEPPER` invalidates `users.nid_hash` KYC uniqueness
hashes and active bearer CSRF HMACs unless all NIDs are re-hashed intentionally).
"""
from __future__ import annotations

import argparse
import hashlib
import os
import secrets
import sqlite3
import sys
import time
from pathlib import Path
from typing import Any

from . import ai_pipeline, connectors, env_loader

WEAK_CONNECTOR_KEYS = frozenset({
    "",
    "dev-only-connector-key",
    "dev-only-connector-secret-change-in-prod",
    "change-me",
})


def is_strong_connector_key(value: str | None) -> bool:
    v = (value or "").strip()
    return len(v) >= 32 and v not in WEAK_CONNECTOR_KEYS


def _read_env_dict(env_path: Path) -> dict[str, str]:
    return dict(env_loader.parse_env_file(env_path))


def _write_env_key(env_path: Path, key: str, value: str) -> None:
    lines: list[str] = []
    if env_path.is_file():
        lines = env_path.read_text(encoding="utf-8-sig").splitlines()
    replaced = False
    out_lines: list[str] = []
    for line in lines:
        stripped = line.strip()
        check = stripped[7:].strip() if stripped.startswith("export ") else stripped
        if check and not check.startswith("#") and "=" in check:
            k, _ = check.split("=", 1)
            if k.strip() == key:
                out_lines.append(f"{key}={value}")
                replaced = True
                continue
        out_lines.append(line)
    if not replaced:
        if out_lines and out_lines[-1].strip() != "":
            out_lines.append("")
        out_lines.append(f"{key}={value}")
    payload = "\n".join(out_lines) + "\n"
    tmp_path = env_path.with_name(f".{env_path.name}.tmp.{os.getpid()}")
    tmp_path.write_text(payload, encoding="utf-8")
    os.replace(tmp_path, env_path)


def backup_sqlite_db(db_path: Path, backup_dir: Path) -> Path:
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    dest = backup_dir / f"pre-rotate-{stamp}-{os.getpid()}.sqlite"
    src_con = sqlite3.connect(str(db_path), timeout=30.0)
    dst_con = sqlite3.connect(str(dest), timeout=30.0)
    try:
        src_con.backup(dst_con)
    finally:
        dst_con.close()
        src_con.close()
    h = hashlib.sha256()
    with dest.open("rb") as fh:
        while chunk := fh.read(65536):
            h.update(chunk)
    Path(f"{dest}.sha256").write_text(f"{h.hexdigest()}  {dest.name}\n", encoding="utf-8")
    return dest


def _decrypt_with_candidates(token_str: str, candidate_keys: list[str]) -> tuple[Any, str]:
    last_exc: Exception | None = None
    for key in candidate_keys:
        if not key:
            continue
        try:
            return connectors.decrypt_config(token_str, key), key
        except Exception as exc:
            last_exc = exc
    raise RuntimeError(
        "Could not decrypt stored secret with any known key; pass --old-key if rotating from a custom key"
    ) from last_exc


def _table_exists(con: sqlite3.Connection, name: str) -> bool:
    row = con.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=? LIMIT 1",
        (name,),
    ).fetchone()
    return row is not None


def rotate_connector_key(
    *,
    db_path: Path | None = None,
    env_path: Path | None = None,
    backup_dir: Path | None = None,
    force_new: bool = False,
    old_keys: list[str] | None = None,
) -> dict[str, Any]:
    project_root = Path(__file__).resolve().parent.parent
    resolved_env = env_path or (project_root / ".env")
    env_loader.load_dotenv(resolved_env)
    env_map = _read_env_dict(resolved_env)

    resolved_db = db_path or Path(env_map.get("ISOKO_DB") or os.getenv("ISOKO_DB", "isoko.db"))
    resolved_backup_dir = backup_dir or Path(
        env_map.get("BACKUP_DIRECTORY") or os.getenv("BACKUP_DIRECTORY", "backups")
    )

    existing_env_key = (env_map.get("CONNECTOR_SECRET_KEY") or "").strip()
    existing_proc_key = (os.getenv("CONNECTOR_SECRET_KEY") or "").strip()
    current_key = existing_env_key or existing_proc_key

    if not force_new and is_strong_connector_key(existing_env_key):
        target_key = existing_env_key
        generated_new = False
    elif not force_new and is_strong_connector_key(existing_proc_key):
        target_key = existing_proc_key
        generated_new = False
    else:
        target_key = secrets.token_hex(32)
        generated_new = True

    candidates: list[str] = []
    for k in [
        *(old_keys or []),
        existing_env_key,
        existing_proc_key,
        current_key,
        target_key,
        "dev-only-connector-key",
        "dev-only-connector-secret-change-in-prod",
    ]:
        clean = (k or "").strip()
        if clean and clean not in candidates:
            candidates.append(clean)

    backup_file: str | None = None
    counts = {
        "data_sources": 0,
        "connectors": 0,
        "webhooks": 0,
        "meta_llm": 0,
    }
    already_target_count = 0

    if resolved_db.is_file():
        bpath = backup_sqlite_db(resolved_db, resolved_backup_dir)
        backup_file = str(bpath)

        con = sqlite3.connect(str(resolved_db), timeout=30.0)
        con.row_factory = sqlite3.Row
        try:
            con.execute("BEGIN IMMEDIATE")
            if _table_exists(con, "data_sources"):
                rows = con.execute("SELECT id, config_encrypted FROM data_sources").fetchall()
                for row in rows:
                    raw_enc = (row["config_encrypted"] or "").strip()
                    if not raw_enc or raw_enc == "{}":
                        continue
                    cfg, used_key = _decrypt_with_candidates(raw_enc, candidates)
                    if used_key == target_key:
                        already_target_count += 1
                    else:
                        new_enc = connectors.encrypt_config(cfg, target_key)
                        con.execute(
                            "UPDATE data_sources SET config_encrypted=?, updated=? WHERE id=?",
                            (new_enc, time.time(), int(row["id"])),
                        )
                        counts["data_sources"] += 1

            if _table_exists(con, "connectors"):
                rows = con.execute("SELECT id, config_encrypted FROM connectors").fetchall()
                for row in rows:
                    raw_enc = (row["config_encrypted"] or "").strip()
                    if not raw_enc or raw_enc == "{}":
                        continue
                    cfg, used_key = _decrypt_with_candidates(raw_enc, candidates)
                    if used_key == target_key:
                        already_target_count += 1
                    else:
                        new_enc = connectors.encrypt_config(cfg, target_key)
                        con.execute(
                            "UPDATE connectors SET config_encrypted=?, updated=? WHERE id=?",
                            (new_enc, time.time(), int(row["id"])),
                        )
                        counts["connectors"] += 1

            if _table_exists(con, "webhooks"):
                rows = con.execute("SELECT id, secret_encrypted FROM webhooks").fetchall()
                for row in rows:
                    raw_enc = (row["secret_encrypted"] or "").strip()
                    if not raw_enc:
                        continue
                    cfg, used_key = _decrypt_with_candidates(raw_enc, candidates)
                    if used_key == target_key:
                        already_target_count += 1
                    else:
                        new_enc = connectors.encrypt_config(cfg, target_key)
                        con.execute(
                            "UPDATE webhooks SET secret_encrypted=? WHERE id=?",
                            (new_enc, int(row["id"])),
                        )
                        counts["webhooks"] += 1

            if _table_exists(con, "meta"):
                mrow = con.execute(
                    "SELECT value FROM meta WHERE key=?",
                    (ai_pipeline.META_CONFIG_KEY,),
                ).fetchone()
                if mrow and (mrow["value"] or "").strip():
                    cfg, used_key = _decrypt_with_candidates(str(mrow["value"]), candidates)
                    if used_key == target_key:
                        already_target_count += 1
                    else:
                        new_enc = connectors.encrypt_config(cfg, target_key)
                        con.execute(
                            "UPDATE meta SET value=? WHERE key=?",
                            (new_enc, ai_pipeline.META_CONFIG_KEY),
                        )
                        counts["meta_llm"] += 1

            con.commit()
        except BaseException:
            con.rollback()
            raise
        finally:
            con.close()

    _write_env_key(resolved_env, "CONNECTOR_SECRET_KEY", target_key)
    os.environ["CONNECTOR_SECRET_KEY"] = target_key

    return {
        "ok": True,
        "db_path": str(resolved_db),
        "db_exists": resolved_db.is_file(),
        "env_path": str(resolved_env),
        "backup_file": backup_file,
        "generated_new_key": generated_new,
        "key_length": len(target_key),
        "reencrypted": counts,
        "already_encrypted_with_target": already_target_count,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Esekoko secrets management utility")
    sub = parser.add_subparsers(dest="command", required=True)
    rot = sub.add_parser(
        "rotate-connector-key",
        help="Back up DB, ensure a strong CONNECTOR_SECRET_KEY in .env, and re-encrypt stored secrets idempotently.",
    )
    rot.add_argument("--db", default=None, help="Path to SQLite DB (defaults to ISOKO_DB or isoko.db)")
    rot.add_argument("--env", default=None, help="Path to .env file (defaults to project root .env)")
    rot.add_argument("--backup-dir", default=None, help="Backup directory (defaults to BACKUP_DIRECTORY or backups)")
    rot.add_argument("--old-key", action="append", default=[], help="Additional previous CONNECTOR_SECRET_KEY to try")
    rot.add_argument("--force-new", action="store_true", help="Rotate even if a strong key is already configured")

    args = parser.parse_args(argv)
    if args.command == "rotate-connector-key":
        result = rotate_connector_key(
            db_path=Path(args.db) if args.db else None,
            env_path=Path(args.env) if args.env else None,
            backup_dir=Path(args.backup_dir) if args.backup_dir else None,
            force_new=bool(args.force_new),
            old_keys=list(args.old_key or []),
        )
        print(
            f"Backup: {result['backup_file'] or 'none (new DB)'} | "
            f".env: {result['env_path']} | "
            f"Key generated: {result['generated_new_key']} | "
            f"Re-encrypted: {result['reencrypted']} | "
            f"Already current: {result['already_encrypted_with_target']}"
        )
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())

"""SQLite-consistent backup, integrity verification, off-server upload, and restore drill commands."""
import argparse
import datetime as dt
import hashlib
import json
import os
import sqlite3
import tempfile
import time
import urllib.request
from pathlib import Path


class OffsiteBackupError(RuntimeError):
    """Raised when an off-server backup provider is misconfigured or fails."""


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_sqlite_integrity(path):
    """Run PRAGMA integrity_check and return table row counts."""
    db_path = Path(path)
    if not db_path.is_file():
        raise FileNotFoundError(f"SQLite file not found: {db_path}")
    con = sqlite3.connect(str(db_path), timeout=15)
    try:
        checks = [row[0] for row in con.execute("PRAGMA integrity_check").fetchall()]
        if checks != ["ok"]:
            raise RuntimeError(f"SQLite integrity check failed for {db_path}: {checks}")
        tables = [
            row[0]
            for row in con.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            ).fetchall()
        ]
        counts = {}
        for table in tables:
            quoted = '"' + table.replace('"', '""') + '"'
            counts[table] = con.execute(f"SELECT COUNT(*) FROM {quoted}").fetchone()[0]
        return {"ok": True, "tables": counts, "table_count": len(tables)}
    finally:
        con.close()


def write_checksum_sidecar(backup_path):
    path = Path(backup_path)
    digest = sha256_file(path)
    sidecar = Path(f"{path}.sha256")
    sidecar.write_text(f"{digest}  {path.name}\n", encoding="utf-8")
    return digest, sidecar


def verify_checksum_sidecar(backup_path):
    path = Path(backup_path)
    sidecar = Path(f"{path}.sha256")
    if not sidecar.is_file():
        return {"present": False, "verified": False, "sha256": sha256_file(path)}
    expected = sidecar.read_text(encoding="utf-8").strip().split()[0]
    actual = sha256_file(path)
    if expected != actual:
        raise RuntimeError(
            f"Backup checksum mismatch for {path.name}: expected {expected}, got {actual}"
        )
    return {"present": True, "verified": True, "sha256": actual}


def upload_offsite(backup_path, provider=None, env=None):
    """Upload a verified SQLite backup to off-server storage.

    Supported providers:
      - none (default): local backups only; returns uploaded=False honestly.
      - http: PUTs backup binary + X-Backup-SHA256 to BACKUP_OFFSITE_URL with optional Bearer BACKUP_OFFSITE_TOKEN.
      - s3: uploads to BACKUP_S3_BUCKET (optional BACKUP_S3_PREFIX, BACKUP_S3_ENDPOINT) via boto3.
    """
    src = env if env is not None else os.environ
    mode = (provider if provider is not None else src.get("BACKUP_OFFSITE_PROVIDER", "none")).strip().lower()
    path = Path(backup_path)
    if not path.is_file():
        raise FileNotFoundError(f"Backup not found: {path}")
    digest = sha256_file(path)

    if mode in ("", "none", "local"):
        return {
            "provider": "none",
            "uploaded": False,
            "reason": "BACKUP_OFFSITE_PROVIDER is 'none'; stored locally only",
            "sha256": digest,
        }

    if mode == "http":
        url = (src.get("BACKUP_OFFSITE_URL") or "").strip()
        if not url:
            raise OffsiteBackupError("BACKUP_OFFSITE_PROVIDER=http requires BACKUP_OFFSITE_URL")
        target_url = url.rstrip("/") + "/" + path.name if url.endswith("/") else url
        headers = {
            "Content-Type": "application/octet-stream",
            "X-Backup-Filename": path.name,
            "X-Backup-SHA256": digest,
        }
        token = (src.get("BACKUP_OFFSITE_TOKEN") or "").strip()
        if token:
            headers["Authorization"] = f"Bearer {token}"
        data = path.read_bytes()
        req = urllib.request.Request(target_url, data=data, headers=headers, method="PUT")
        with urllib.request.urlopen(req, timeout=30) as resp:
            status_code = getattr(resp, "status", resp.getcode())
            if status_code >= 300:
                raise OffsiteBackupError(f"Off-server HTTP upload failed with status {status_code}")
        return {
            "provider": "http",
            "uploaded": True,
            "url": target_url,
            "status_code": status_code,
            "sha256": digest,
        }

    if mode == "s3":
        bucket = (src.get("BACKUP_S3_BUCKET") or "").strip()
        if not bucket:
            raise OffsiteBackupError("BACKUP_OFFSITE_PROVIDER=s3 requires BACKUP_S3_BUCKET")
        try:
            import boto3  # type: ignore
        except ImportError as exc:
            raise OffsiteBackupError(
                "BACKUP_OFFSITE_PROVIDER=s3 requires boto3 to be installed"
            ) from exc
        prefix = (src.get("BACKUP_S3_PREFIX") or "isoko-backups").strip("/")
        key = f"{prefix}/{path.name}" if prefix else path.name
        endpoint = (src.get("BACKUP_S3_ENDPOINT") or "").strip() or None
        client = boto3.client("s3", endpoint_url=endpoint)
        client.upload_file(
            str(path),
            bucket,
            key,
            ExtraArgs={"Metadata": {"sha256": digest}},
        )
        return {
            "provider": "s3",
            "uploaded": True,
            "bucket": bucket,
            "key": key,
            "sha256": digest,
        }

    raise OffsiteBackupError(f"Unknown BACKUP_OFFSITE_PROVIDER: {mode}")


def prune_backups(backup_directory, keep=14):
    if keep is None or keep < 1:
        return []
    directory = Path(backup_directory)
    if not directory.is_dir():
        return []
    files = sorted(
        directory.glob("isoko-*.sqlite"),
        key=lambda path: (path.stat().st_mtime_ns, path.name),
        reverse=True,
    )
    removed = []
    for stale in files[keep:]:
        try:
            stale.unlink()
            removed.append(stale)
        except OSError:
            pass
        sidecar = Path(f"{stale}.sha256")
        if sidecar.exists():
            try:
                sidecar.unlink()
            except OSError:
                pass
    return removed


def backup(db_path, backup_directory, keep=14, offsite=False):
    source_path = Path(db_path)
    if not source_path.is_file():
        raise FileNotFoundError(f"Database not found: {source_path}")
    directory = Path(backup_directory)
    directory.mkdir(parents=True, exist_ok=True)
    timestamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    target = directory / f"isoko-{timestamp}-{time.time_ns()}.sqlite"
    source = sqlite3.connect(str(source_path), timeout=15)
    destination = sqlite3.connect(str(target), timeout=15)
    try:
        source.backup(destination)
    finally:
        destination.close()
        source.close()
    verify_sqlite_integrity(target)
    write_checksum_sidecar(target)
    if offsite:
        upload_offsite(target)
    prune_backups(directory, keep=keep)
    return target


def restore(backup_path, db_path, verify=True):
    source_path = Path(backup_path)
    target_path = Path(db_path)
    if not source_path.is_file():
        raise FileNotFoundError(f"Backup not found: {source_path}")
    if verify:
        verify_checksum_sidecar(source_path)
        verify_sqlite_integrity(source_path)
    target_path.parent.mkdir(parents=True, exist_ok=True)
    source = sqlite3.connect(str(source_path), timeout=15)
    destination = sqlite3.connect(str(target_path), timeout=15)
    try:
        source.backup(destination)
    finally:
        destination.close()
        source.close()
    if verify:
        return verify_sqlite_integrity(target_path)
    return {"ok": True}


def drill(db_path, backup_directory=None, keep=14, offsite=False):
    """Run an end-to-end backup -> checksum -> restore -> integrity verification drill."""
    source_stats = verify_sqlite_integrity(db_path)
    with tempfile.TemporaryDirectory(prefix="isoko-restore-drill-") as tmp:
        bdir = Path(backup_directory) if backup_directory else Path(tmp) / "backups"
        backup_file = backup(db_path, bdir, keep=keep, offsite=False)
        checksum = verify_checksum_sidecar(backup_file)
        offsite_result = upload_offsite(backup_file) if offsite else None
        restored_db = Path(tmp) / "restored.sqlite"
        restored_stats = restore(backup_file, restored_db, verify=True)
        counts_match = source_stats["tables"] == restored_stats["tables"]
        if not counts_match:
            raise RuntimeError(
                "Restore drill table count mismatch: "
                f"source={source_stats['tables']} restored={restored_stats['tables']}"
            )
        return {
            "ok": True,
            "backup_file": str(backup_file),
            "sha256": checksum["sha256"],
            "checksum_verified": checksum["verified"],
            "table_count": restored_stats["table_count"],
            "counts_match": counts_match,
            "offsite": offsite_result,
        }


def main(argv=None):
    parser = argparse.ArgumentParser(description="Create, verify, upload, or restore SQLite backups")
    subcommands = parser.add_subparsers(dest="command", required=True)

    backup_parser = subcommands.add_parser("backup")
    backup_parser.add_argument("--db", required=True)
    backup_parser.add_argument("--dir", required=True)
    backup_parser.add_argument("--keep", type=int, default=14)
    backup_parser.add_argument("--offsite", action="store_true")

    restore_parser = subcommands.add_parser("restore")
    restore_parser.add_argument("--backup", required=True)
    restore_parser.add_argument("--db", required=True)
    restore_parser.add_argument("--skip-verify", action="store_true")

    drill_parser = subcommands.add_parser("drill")
    drill_parser.add_argument("--db", required=True)
    drill_parser.add_argument("--dir", required=False, default=None)
    drill_parser.add_argument("--offsite", action="store_true")

    args = parser.parse_args(argv)
    if args.command == "backup":
        print(backup(args.db, args.dir, keep=args.keep, offsite=args.offsite))
    elif args.command == "restore":
        restore(args.backup, args.db, verify=not args.skip_verify)
        print(args.db)
    else:
        print(json.dumps(drill(args.db, args.dir, offsite=args.offsite), indent=2))


if __name__ == "__main__":
    main()

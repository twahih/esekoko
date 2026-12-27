"""SQLite-consistent backup and restore commands."""
import argparse
import datetime as dt
import sqlite3
import time
from pathlib import Path


def backup(db_path, backup_directory):
    source_path = Path(db_path)
    if not source_path.is_file():
        raise FileNotFoundError(f"Database not found: {source_path}")
    directory = Path(backup_directory)
    directory.mkdir(parents=True, exist_ok=True)
    timestamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    target = directory / f"isoko-{timestamp}-{time.time_ns()}.sqlite"
    source = sqlite3.connect(str(source_path))
    destination = sqlite3.connect(str(target))
    try:
        source.backup(destination)
    finally:
        destination.close()
        source.close()
    return target


def restore(backup_path, db_path):
    source_path = Path(backup_path)
    target_path = Path(db_path)
    if not source_path.is_file():
        raise FileNotFoundError(f"Backup not found: {source_path}")
    target_path.parent.mkdir(parents=True, exist_ok=True)
    source = sqlite3.connect(str(source_path))
    destination = sqlite3.connect(str(target_path))
    try:
        source.backup(destination)
    finally:
        destination.close()
        source.close()


def main(argv=None):
    parser = argparse.ArgumentParser(description="Create or restore SQLite backups")
    subcommands = parser.add_subparsers(dest="command", required=True)
    backup_parser = subcommands.add_parser("backup")
    backup_parser.add_argument("--db", required=True)
    backup_parser.add_argument("--dir", required=True)
    restore_parser = subcommands.add_parser("restore")
    restore_parser.add_argument("--backup", required=True)
    restore_parser.add_argument("--db", required=True)
    args = parser.parse_args(argv)
    if args.command == "backup":
        print(backup(args.db, args.dir))
    else:
        restore(args.backup, args.db)
        print(args.db)


if __name__ == "__main__":
    main()

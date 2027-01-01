"""Manual source sync / dry-run inspection CLI: `python -m app.sources.cli`."""

import argparse
import json
from pathlib import Path
import sys

from .. import db
from . import bnr_fx, nisr_cpi, open_meteo, rpl_official, rse, worldbank
from .registry import registry


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Inspect or operator-run registered Esekoko data sources")
    parser.add_argument("--source", required=True, help="Registered source key (e.g. dummy, sportscore, nisr_cpi, rpl_official, bnr_fx, open_meteo, rse, worldbank)")
    parser.add_argument("--dry-run", action="store_true", help="Inspect or parse without DB writes (and without network unless --fetch-remote)")
    parser.add_argument("--db", default=None, help="SQLite DB path")
    parser.add_argument("--period", default=None, help="Observation period (e.g. 2026-12 or 2026-12-28)")
    parser.add_argument("--url", default=None, help="Canonical official source URL")
    parser.add_argument("--html-file", default=None, help="Local HTML/CSV/JSON snapshot file path")
    parser.add_argument("--pdf-file", default=None, help="Local PDF file path (for NISR CPI)")
    parser.add_argument("--target", default="fixtures", help="RPL target: fixtures or standings")
    parser.add_argument("--fetch-remote", action="store_true", help="Allow one-shot remote fetch from official host")
    args = parser.parse_args(argv)

    reg = registry()
    if args.source not in reg:
        print(json.dumps({"ok": False, "error": f"Unknown data source '{args.source}'", "available": sorted(reg)}))
        return 2

    html_bytes = Path(args.html_file).read_bytes() if args.html_file else None
    pdf_bytes = Path(args.pdf_file).read_bytes() if args.pdf_file else None

    def _run_with_con(fn):
        if args.dry_run:
            return fn(None)
        db_path = args.db or "isoko.db"
        con = db.connect(db_path)
        try:
            return fn(con)
        finally:
            con.close()

    try:
        if args.source == "nisr_cpi" and (args.period or html_bytes or pdf_bytes or args.fetch_remote):
            if not args.period:
                print(json.dumps({"ok": False, "error": "--period YYYY-MM is required when executing nisr_cpi"}))
                return 2
            result = _run_with_con(lambda con: nisr_cpi.run_nisr_cpi(
                con, period=args.period, url=args.url, html_bytes=html_bytes,
                pdf_bytes=pdf_bytes, fetch_remote=bool(args.fetch_remote), dry_run=bool(args.dry_run),
            ))
            print(json.dumps(result, indent=2, sort_keys=True, default=str))
            return 0

        if args.source == "rpl_official" and (html_bytes or args.fetch_remote):
            result = _run_with_con(lambda con: rpl_official.run_rpl_official(
                con, target=args.target, url=args.url, html_bytes=html_bytes,
                fetch_remote=bool(args.fetch_remote), dry_run=bool(args.dry_run),
            ))
            print(json.dumps(result, indent=2, sort_keys=True, default=str))
            return 0

        if args.source == "bnr_fx" and (html_bytes or args.fetch_remote):
            result = _run_with_con(lambda con: bnr_fx.run_bnr_fx(
                con, period=args.period, url=args.url, raw_bytes=html_bytes,
                fetch_remote=bool(args.fetch_remote), dry_run=bool(args.dry_run),
            ))
            print(json.dumps(result, indent=2, sort_keys=True, default=str))
            return 0

        if args.source == "open_meteo" and (html_bytes or args.fetch_remote):
            result = _run_with_con(lambda con: open_meteo.run_open_meteo(
                con, period=args.period, url=args.url, raw_bytes=html_bytes,
                fetch_remote=bool(args.fetch_remote), dry_run=bool(args.dry_run),
            ))
            print(json.dumps(result, indent=2, sort_keys=True, default=str))
            return 0

        if args.source == "rse" and (html_bytes or args.fetch_remote):
            result = _run_with_con(lambda con: rse.run_rse(
                con, period=args.period, url=args.url, html_bytes=html_bytes,
                fetch_remote=bool(args.fetch_remote), dry_run=bool(args.dry_run),
            ))
            print(json.dumps(result, indent=2, sort_keys=True, default=str))
            return 0

        if args.source == "worldbank" and (html_bytes or args.fetch_remote):
            result = _run_with_con(lambda con: worldbank.run_worldbank(
                con, url=args.url, raw_bytes=html_bytes,
                fetch_remote=bool(args.fetch_remote), dry_run=bool(args.dry_run),
            ))
            print(json.dumps(result, indent=2, sort_keys=True, default=str))
            return 0
    except (
        nisr_cpi.NisrCpiError,
        rpl_official.RplSourceError,
        bnr_fx.BnrSourceError,
        open_meteo.WeatherSourceError,
        rse.CorporateSourceError,
        worldbank.WorldBankSourceError,
    ) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))
        return 1

    info = reg[args.source]
    summary = {"ok": True, "dry_run": bool(args.dry_run), "source": info}
    if args.db:
        con = db.connect(args.db)
        try:
            obs_count = con.execute("SELECT COUNT(*) FROM observations WHERE source=?", (args.source,)).fetchone()[0]
            summary["observations_count"] = obs_count
        finally:
            con.close()
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())

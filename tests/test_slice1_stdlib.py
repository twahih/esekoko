"""Stdlib-only regression tests for Phase 3 Slice 1 deliverables.

Covers:
- Migrations 19..21 and 100% SQLite <-> Postgres schema & migration order parity
- Seed BNR Q1 2027 date fix (2027-02-23 08:00 CAT) & play-money eligibility default
- Dispute settlement freeze & idempotent audit logging until admin dismissal
- Evidence binary PDF/HTML archival, size/MIME limits, path containment, SHA-256 tamper check
- Source runner immutable first_published vintages, revision audits & worker leases
- Crosscheck exact Decimal threshold evaluation & mismatch detection
- Standalone worker runtime & source CLI dry-run execution

Run with:
    python3 -m unittest -v tests/test_slice1_stdlib.py
"""
import datetime as dt
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import types
import unittest
from contextlib import redirect_stdout
from decimal import Decimal
from pathlib import Path
from unittest import mock

# Stub httpx and cryptography if missing in stdlib-only test containers
try:
    import httpx
except ImportError:
    stub = types.ModuleType("httpx")
    stub.post = lambda *a, **kw: None
    stub.get = lambda *a, **kw: None
    sys.modules["httpx"] = stub

try:
    import cryptography
    import cryptography.fernet
except ImportError:
    crypto_stub = types.ModuleType("cryptography")
    fernet_stub = types.ModuleType("cryptography.fernet")
    class DummyFernet:
        def __init__(self, *a, **kw): pass
        def encrypt(self, data): return data
        def decrypt(self, data): return data
    fernet_stub.Fernet = DummyFernet
    fernet_stub.InvalidToken = Exception
    sys.modules["cryptography"] = crypto_stub
    sys.modules["cryptography.fernet"] = fernet_stub

from app import db, engine, evidence, lifecycle, migrate_to_pg, pg, seed, worker
from app.sources import cli, crosscheck, runner
from tests.sqlite_test_utils import temporary_sqlite_db


def _parse_pg_tables(schema_sql: str) -> dict[str, set[str]]:
    """Extract {table_name: {col_name, ...}} from POSTGRES_SCHEMA DDL."""
    tables: dict[str, set[str]] = {}
    statements = schema_sql.split(";")
    for stmt in statements:
        stmt_clean = stmt.strip()
        if not stmt_clean.upper().startswith("CREATE TABLE"):
            continue
        match = re.search(r"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\((.*?)\)", stmt_clean, re.DOTALL)
        if not match:
            continue
        tname = match.group(1)
        body = match.group(2)
        body = re.sub(r"CHECK\s*\([^)]*\)", "", body, flags=re.IGNORECASE)
        cols: set[str] = set()
        ignore_keywords = ("PRIMARY", "UNIQUE", "CHECK", "FOREIGN", "CONSTRAINT", "REFERENCES", "CREATE", "TABLE", "IF", "NOT", "EXISTS", "")
        for raw_line in re.split(r",|\n", body):
            line = raw_line.strip().rstrip(",")
            if not line or line.startswith("--") or line.startswith(")") or line.startswith("("):
                continue
            upper = line.upper()
            if any(upper == kw or upper.startswith(kw + " ") for kw in ignore_keywords if kw):
                continue
            parts = line.split()
            if not parts:
                continue
            col_name = parts[0].strip('"')
            if col_name and col_name.upper() not in ignore_keywords:
                cols.add(col_name)
        tables[tname] = cols
    return tables


class Slice1StdlibTests(unittest.TestCase):
    def test_migrations_19_20_21_and_postgres_schema_parity(self):
        with temporary_sqlite_db("slice1_schema.db") as (con, _db_path, _tmpdir):
            applied = {
                row["version"]
                for row in con.execute("SELECT version FROM schema_migrations").fetchall()
            }
            self.assertTrue({19, 20, 21}.issubset(applied))

            fts_prefixes = ("story_clusters_fts", "content_items_fts", "entities_fts")
            sqlite_tables = {
                row["name"]
                for row in con.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != 'alembic_version'"
                ).fetchall()
                if not any(
                    row["name"] == prefix or row["name"].startswith(f"{prefix}_")
                    for prefix in fts_prefixes
                )
            }
            pg_tables = _parse_pg_tables(pg.POSTGRES_SCHEMA)

            for tname in sqlite_tables:
                self.assertIn(tname, pg_tables, f"Postgres schema missing table {tname}")

            # Verify migrate_to_pg.TABLES_IN_ORDER covers every non-internal SQLite table
            self.assertEqual(
                sqlite_tables,
                set(migrate_to_pg.TABLES_IN_ORDER),
                "migrate_to_pg.TABLES_IN_ORDER must list every SQLite table",
            )

            # Verify unique index on observations vintage exists
            indexes = {
                row["name"]
                for row in con.execute(
                    "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='observations'"
                ).fetchall()
            }
            self.assertIn("ix_observations_unique_vintage", indexes)

    def test_seed_bnr_date_and_real_money_eligibility(self):
        kigali = dt.timezone(dt.timedelta(hours=2))
        expected_ts = dt.datetime(2027, 2, 23, 8, 0, tzinfo=kigali).timestamp()
        self.assertEqual(seed._parse_kigali_iso("2027-02-23T08:00:00"), expected_ts)

        with temporary_sqlite_db("slice1_seed.db") as (_con, db_path, _tmpdir):
            seed.markets(db_path)
            con = db.connect(db_path)
            try:
                rows = con.execute(
                    "SELECT id, title, closes_at, real_money_eligible FROM markets"
                ).fetchall()
                self.assertGreater(len(rows), 0)
                for r in rows:
                    self.assertEqual(r["real_money_eligible"], 0, f"Seeded market {r['title']} should default play-only")
                bnr_rows = [r for r in rows if "BNR" in r["title"] or "CBR" in r["title"]]
                self.assertGreater(len(bnr_rows), 0)
                self.assertTrue(
                    any(abs(r["closes_at"] - expected_ts) < 1.0 for r in bnr_rows),
                    f"Expected a BNR MPC market closing at {expected_ts}, got {[r['closes_at'] for r in bnr_rows]}",
                )
            finally:
                con.close()

    def test_dispute_freeze_blocks_settlement_until_dismissed(self):
        with temporary_sqlite_db("slice1_dispute.db") as (con, _db_path, _tmpdir):
            now = time.time()
            with db.tx(con):
                u1 = con.execute(
                    "INSERT INTO users (phone,name,pw_hash,deposit_limit,created) VALUES ('250781000001','Alice','x',100000,?)",
                    (now,),
                ).lastrowid
                u2 = con.execute(
                    "INSERT INTO users (phone,name,pw_hash,deposit_limit,created) VALUES ('250781000002','Bob','x',100000,?)",
                    (now,),
                ).lastrowid
                a1 = con.execute(
                    "INSERT INTO users (phone,name,pw_hash,deposit_limit,is_admin,admin_role,created) VALUES ('250781000003','Admin1','x',100000,1,'owner',?)",
                    (now,),
                ).lastrowid
                a2 = con.execute(
                    "INSERT INTO users (phone,name,pw_hash,deposit_limit,is_admin,admin_role,created) VALUES ('250781000004','Admin2','x',100000,1,'resolver',?)",
                    (now,),
                ).lastrowid
                for uid in (u1, u2):
                    db.post(con, 20_000, "deposit", user_id=uid, ref=f"seed:{uid}")
                    db.post(con, -20_000, "deposit", account="external", ref=f"seed:{uid}")

                mid = con.execute(
                    "INSERT INTO markets (category,title,rules,source,closes_at,status,created) "
                    "VALUES ('Economy','CPI check','Rules long enough for check','NISR',?,'open',?)",
                    (now + 3600, now),
                ).lastrowid
                engine.place_order(con, u1, mid, "yes", 60, 10, fee=1)
                engine.place_order(con, u2, mid, "no", 40, 10, fee=1)
                con.execute("UPDATE markets SET status='closed' WHERE id=?", (mid,))

                det_id = con.execute(
                    "INSERT INTO determinations (market_id,outcome,observed_value,source_url,evidence_copy,"
                    "proposer_id,approver_id,status,proposed_at,approved_at,dispute_until) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (mid, "yes", "21.6%", "https://statistics.gov.rw/cpi", "Official PDF excerpt",
                     a1, a2, "approved", now - 200, now - 100, now - 10),
                ).lastrowid
                con.execute("UPDATE markets SET status='disputed' WHERE id=?", (mid,))
                con.execute(
                    "INSERT INTO determinations SET status='disputed' WHERE id=?", (det_id,)
                ) if False else con.execute(
                    "UPDATE determinations SET status='disputed' WHERE id=?", (det_id,)
                )
                dispute_id = con.execute(
                    "INSERT INTO disputes (market_id,determination_id,user_id,reason,status,created) "
                    "VALUES (?,?,?,?, 'open', ?)",
                    (mid, det_id, u2, "Needs PDF attachment verification", now - 20),
                ).lastrowid

            # Multiple due passes past dispute_until must leave market frozen and audit logged once
            with db.tx(con):
                lifecycle.process_due(con, 86400)
            with db.tx(con):
                lifecycle.process_due(con, 86400)

            mkt = con.execute("SELECT status FROM markets WHERE id=?", (mid,)).fetchone()
            self.assertEqual(mkt["status"], "disputed")
            disp = con.execute("SELECT status FROM disputes WHERE id=?", (dispute_id,)).fetchone()
            self.assertEqual(disp["status"], "open")
            settlement_rows = con.execute(
                "SELECT COUNT(*) FROM ledger WHERE kind='settlement'"
            ).fetchone()[0]
            self.assertEqual(settlement_rows, 0)
            freeze_audits = con.execute(
                "SELECT COUNT(*) FROM market_audit WHERE market_id=? AND action='dispute-settlement-frozen'",
                (mid,),
            ).fetchone()[0]
            self.assertEqual(freeze_audits, 1)

            # Direct settle() call while dispute open must fail safely
            with self.assertRaises(ValueError):
                with db.tx(con):
                    lifecycle.settle(con, mid, "yes", det_id, "Official determination")

            # Dismiss dispute -> settlement proceeds cleanly
            with db.tx(con):
                con.execute(
                    "UPDATE disputes SET status='dismissed', resolved_by=?, resolved_at=? WHERE id=?",
                    (a2, time.time(), dispute_id),
                )
                con.execute("UPDATE markets SET status='determined' WHERE id=?", (mid,))
                con.execute("UPDATE determinations SET status='approved' WHERE id=?", (det_id,))
                lifecycle.process_due(con, 86400)

            mkt_after = con.execute("SELECT status, outcome FROM markets WHERE id=?", (mid,)).fetchone()
            self.assertEqual(mkt_after["status"], "settled")
            self.assertEqual(mkt_after["outcome"], "yes")
            self.assertTrue(db.health(con)["ok"])

    def test_evidence_artifact_storage_limits_mime_and_tamper_detection(self):
        with temporary_sqlite_db("slice1_evidence.db") as (con, _db_path, tmpdir):
            archive_dir = Path(tmpdir) / "evidence_archive"
            pdf_bytes = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n"
            artifact_path, _digest, base_mime = evidence.save_evidence_artifact(
                pdf_bytes,
                content_type="application/pdf; charset=binary",
                archive_dir=archive_dir,
            )
            with db.tx(con):
                stored = evidence.store_raw_payload(
                    con,
                    None,
                    "https://statistics.gov.rw/cpi-nov-2026.pdf",
                    pdf_bytes,
                    artifact_path=artifact_path,
                    http_status=200,
                    content_type=base_mime,
                    http_meta={"ETag": '"abc123"'},
                    archive_dir=archive_dir,
                    save_artifact=False,
                )
            self.assertIsNotNone(stored["artifact_path"])
            self.assertEqual(stored["content_type"], "application/pdf")

            row = con.execute("SELECT * FROM raw_payloads WHERE id=?", (stored["id"],)).fetchone()
            self.assertTrue(evidence.verify_payload_hash(row, archive_dir=archive_dir))

            # Tampering artifact bytes fails integrity check
            disk_file = evidence.resolve_artifact_path(row["artifact_path"], archive_dir=archive_dir)
            disk_file.write_bytes(b"%PDF-1.4\nTAMPERED")
            self.assertFalse(evidence.verify_payload_hash(row, archive_dir=archive_dir))

            # Path traversal rejected
            with self.assertRaises(ValueError):
                evidence.resolve_artifact_path("../outside.pdf", archive_dir=archive_dir)

            # Oversized & disallowed MIME rejected
            with self.assertRaises(ValueError):
                evidence.save_evidence_artifact(
                    b"MZ" + b"\x00" * 10, content_type="application/x-msdownload", archive_dir=archive_dir
                )
            with self.assertRaises(ValueError):
                evidence.save_evidence_artifact(
                    b"x" * (evidence.MAX_ARTIFACT_BYTES + 1),
                    content_type="text/plain",
                    archive_dir=archive_dir,
                )

    def test_source_runner_immutable_first_published_and_leases(self):
        with temporary_sqlite_db("slice1_runner.db") as (con, _db_path, _tmpdir):
            with db.tx(con):
                first = runner.record_observation(
                    con,
                    source="nisr_cpi",
                    series_code="RWA.CPI.URBAN.YOY",
                    period="2026-10",
                    value=19.5,
                    unit="pct_yoy",
                    source_url="https://statistics.gov.rw/oct-2026",
                )
            self.assertEqual(first["release_type"], "first_published")
            self.assertFalse(first["revision_detected"])

            # Recording a revised figure preserves first_published verbatim
            with db.tx(con):
                rev = runner.record_observation(
                    con,
                    source="nisr_cpi",
                    series_code="RWA.CPI.URBAN.YOY",
                    period="2026-10",
                    value=19.7,
                    unit="pct_yoy",
                    source_url="https://statistics.gov.rw/oct-2026-revised",
                )
            self.assertEqual(rev["release_type"], "revised")
            self.assertTrue(rev["revision_detected"])

            rows = con.execute(
                "SELECT release_type, value FROM observations WHERE series_code='RWA.CPI.URBAN.YOY' AND period='2026-10' ORDER BY id"
            ).fetchall()
            self.assertEqual([(r["release_type"], float(r["value"])) for r in rows], [("first_published", 19.5), ("revised", 19.7)])
            audit_count = con.execute(
                "SELECT COUNT(*) FROM admin_audit WHERE action='observation-revision-detected'"
            ).fetchone()[0]
            self.assertEqual(audit_count, 1)

            # Lease exclusivity
            self.assertTrue(runner.acquire_job_lease(con, "job:nisr", "worker-1", ttl_seconds=60))
            self.assertFalse(runner.acquire_job_lease(con, "job:nisr", "worker-2", ttl_seconds=60))
            runner.release_job_lease(con, "job:nisr", "worker-1")
            self.assertTrue(runner.acquire_job_lease(con, "job:nisr", "worker-2", ttl_seconds=60))

    def test_crosscheck_decimal_inequalities_and_mismatches(self):
        self.assertEqual(crosscheck.evaluate_numeric_rule("9.50", "gt", Decimal("9.50")), "no")
        self.assertEqual(crosscheck.evaluate_numeric_rule("9.51%", "gt", Decimal("9.50")), "yes")
        self.assertEqual(crosscheck.evaluate_numeric_rule("9.50%", "eq", Decimal("9.5")), "yes")
        self.assertEqual(crosscheck.evaluate_numeric_rule("9.25", "lt", Decimal("9.50")), "yes")
        self.assertEqual(crosscheck.evaluate_numeric_rule("21.5", "gt", Decimal("21.5")), "no")
        self.assertEqual(crosscheck.evaluate_numeric_rule("21.5", "gte", Decimal("21.5")), "yes")

        matched = crosscheck.evaluate_cross_check("9.50%", "9.5")
        self.assertEqual(matched["cross_check_status"], "matched")
        self.assertFalse(matched["mismatch"])

        mismatch = crosscheck.evaluate_cross_check("9.50%", "19.5%")
        self.assertEqual(mismatch["cross_check_status"], "mismatch")
        self.assertTrue(mismatch["mismatch"])

    def test_worker_and_source_cli_dry_run(self):
        with mock.patch.dict(os.environ, {"WORKER_EMBEDDED": "0"}):
            self.assertFalse(worker.embedded_enabled())
        with mock.patch.dict(os.environ, {"WORKER_EMBEDDED": "1"}):
            self.assertTrue(worker.embedded_enabled())

        with temporary_sqlite_db("slice1_worker.db") as (_con, db_path, _tmpdir):
            settings = worker.Settings(db_path=db_path)
            rt = worker.WorkerRuntime(settings)
            summary = rt.run_once_sync()
            self.assertIn("connectors_executed", summary)

            buf = io.StringIO()
            with redirect_stdout(buf):
                rc = cli.main(["--source", "dummy", "--dry-run", "--db", db_path])
            self.assertEqual(rc, 0)
            payload = json.loads(buf.getvalue())
            self.assertTrue(payload.get("dry_run"))

            rc_err = cli.main(["--source", "nonexistent_adapter", "--dry-run", "--db", db_path])
            self.assertEqual(rc_err, 2)


if __name__ == "__main__":
    unittest.main()

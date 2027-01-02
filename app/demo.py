"""Play-only demo seed and reset commands."""
import argparse
import os
import time
from pathlib import Path

from . import db, seed
from .security import hash_password


DEMO_ACCOUNTS = (
    ("250781111001", "Demo Admin One", "demo-password", "admin1"),
    ("250781111002", "Demo Admin Two", "demo-password", "admin2"),
    ("250781111003", "Demo Trader (simulated)", "demo-password", "user"),
)


def require_play():
    if os.getenv("ISOKO_MODE", "play") != "play":
        raise RuntimeError("Demo commands are play-mode only")


def seed_demo(db_path):
    require_play()
    db.init(db_path, "play")
    seed.markets(db_path)
    con = db.connect(db_path)
    try:
        with db.tx(con):
            ids = {}
            for phone, name, password, role in DEMO_ACCOUNTS:
                row = con.execute(
                    "SELECT id FROM users WHERE phone=?", (phone,)).fetchone()
                if row:
                    uid = row["id"]
                else:
                    uid = con.execute(
                        "INSERT INTO users "
                        "(phone,name,pw_hash,is_admin,admin_role,phone_verified,"
                        "balance,deposit_limit,created) "
                        "VALUES (?,?,?,?,?,?,?,?,?)",
                        (phone, name, hash_password(password),
                         int(role != "user"), "owner" if role != "user" else "owner",
                         1, 0, 100_000, time.time())).lastrowid
                    if role == "user":
                        db.post(con, 50_000, "demo-signup", user_id=uid)
                        db.post(con, -50_000, "demo-signup", account="external")
                ids[role] = uid

            title = "Demo: Will the simulated value exceed 21.5%?"
            market = con.execute(
                "SELECT id FROM markets WHERE title=?", (title,)).fetchone()
            if not market:
                now = time.time()
                market_id = seed.insert(
                    con, "Economy", title,
                    "YES if the synthetic demo value exceeds 21.5%. "
                    "This result is simulated and has no real-world value.",
                    "Demo source (simulated)", now - 120, status="closed",
                    open_at=now - 600,
                    title_translations={
                        "rw": "Igerageza: Ese agaciro k'igerageza kirenze 21.5%?",
                        "en": title,
                        "fr": "Demo : la valeur simulee excede-t-elle 21.5%?",
                    },
                    rule_translations={
                        "rw": "Yego niba agaciro k'igerageza kirenze 21.5%. "
                              "Iyi ni imbonerahamwe y'igerageza.",
                        "en": "YES if the synthetic demo value exceeds 21.5%. "
                              "This result is simulated and has no real-world value.",
                        "fr": "Oui si la valeur synthetique depasse 21.5%. "
                              "Ce resultat est simule.",
                    })
                determination_id = con.execute(
                    "INSERT INTO determinations "
                    "(market_id,outcome,observed_value,source_url,evidence_copy,"
                    "proposer_id,status,proposed_at) VALUES (?,?,?,?,?,?,?,?)",
                    (market_id, "yes", "Demo observed value: 22.0 (simulated)",
                     "https://example.com/demo-evidence",
                     "Synthetic demo evidence. This is not an official source.",
                     ids["admin1"], "proposed", now)).lastrowid
                con.execute(
                    "INSERT INTO market_audit "
                    "(market_id,action,from_status,to_status,details,created)"
                    " VALUES (?,'determination-proposed','closed','closed',?,?)",
                    (market_id, f'{{"determination_id":{determination_id}}}', now))
    finally:
        con.close()


def reset_demo(db_path):
    require_play()
    path = Path(db_path)
    for candidate in (path, Path(str(path) + "-wal"), Path(str(path) + "-shm")):
        if candidate.exists():
            candidate.unlink()
    seed_demo(db_path)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Seed or reset the play-money demo")
    subcommands = parser.add_subparsers(dest="command", required=True)
    seed_parser = subcommands.add_parser("seed")
    seed_parser.add_argument("--db", required=True)
    reset_parser = subcommands.add_parser("reset")
    reset_parser.add_argument("--db", required=True)
    args = parser.parse_args(argv)
    if args.command == "seed":
        seed_demo(args.db)
    else:
        reset_demo(args.db)
    print(args.db)


if __name__ == "__main__":
    main()

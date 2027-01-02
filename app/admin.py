"""Server-side commands.

  python -m app.admin make-admin 0781234567   (register the account first)
  python -m app.admin demo                    (play mode only: sample traders and orders)
"""
import random
import sys
import time

from . import db, engine, seed
from .config import Settings
from .security import hash_password, normalise_phone


def main(argv):
    s = Settings()
    s.validate()
    db.init(s.db_path, s.mode)
    if argv[:1] == ["make-admin"] and len(argv) == 2:
        con = db.connect(s.db_path)
        try:
            with db.tx(con):
                n = con.execute("UPDATE users SET is_admin=1 WHERE phone=?", (normalise_phone(argv[1]),)).rowcount
        finally:
            con.close()
        print("Done" if n else "No account with that number; register it in the app first")
    elif argv == ["demo"]:
        if s.mode != "play":
            sys.exit("Demo data is only for play mode")
        seed.markets(s.db_path)
        con = db.connect(s.db_path)
        rng = random.Random(7)
        with db.tx(con):
            ids = []
            for i in range(2):
                phone = f"25078000000{i}"
                if con.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
                    sys.exit("Demo data already exists")
                uid = con.execute(
                    "INSERT INTO users (phone, name, pw_hash, deposit_limit, created) VALUES (?,?,?,?,?)",
                    (phone, f"Demo trader {i + 1}", hash_password(str(rng.random())), 0, time.time())).lastrowid
                db.post(con, 500_000, "signup", user_id=uid)
                db.post(con, -500_000, "signup", account="external")
                ids.append(uid)
            for m in con.execute("SELECT id FROM markets WHERE status='open'").fetchall():
                mid = rng.randint(30, 70)
                for _ in range(12):  # a few trades around a made-up price
                    price = mid + rng.randint(-4, 4)
                    engine.place_order(con, ids[0], m["id"], "yes", price, 10, s.fee_per_contract)
                    engine.place_order(con, ids[1], m["id"], "no", 100 - price, 10, s.fee_per_contract)
                for gap in (2, 5, 9):
                    engine.place_order(con, ids[0], m["id"], "yes", mid - gap, 20 * gap, s.fee_per_contract)
                    engine.place_order(con, ids[1], m["id"], "no", 100 - mid - gap, 20 * gap, s.fee_per_contract)
        print("Demo traders and orders added (prices are invented)")
    else:
        print(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])

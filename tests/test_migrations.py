import sqlite3

from app import db


def test_existing_open_and_resolved_markets_migrate_without_losing_money_or_results(tmp_path):
    path = str(tmp_path / "legacy.db")
    con = sqlite3.connect(path)
    con.executescript("""
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE users (
            id INTEGER PRIMARY KEY, phone TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
            pw_hash TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0,
            kyc_status TEXT NOT NULL DEFAULT 'none', nid_hash TEXT UNIQUE, nid_last4 TEXT,
            balance INTEGER NOT NULL DEFAULT 0, deposit_limit INTEGER NOT NULL,
            excluded_until REAL NOT NULL DEFAULT 0, created REAL NOT NULL
        );
        CREATE TABLE events (
            id INTEGER PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '', created REAL NOT NULL
        );
        CREATE TABLE markets (
            id INTEGER PRIMARY KEY, event_id INTEGER, category TEXT NOT NULL,
            title TEXT NOT NULL, rules TEXT NOT NULL, source TEXT NOT NULL,
            closes_at REAL NOT NULL, status TEXT NOT NULL DEFAULT 'open',
            outcome TEXT, evidence TEXT, created REAL NOT NULL
        );
        CREATE TABLE orders (
            id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, market_id INTEGER NOT NULL,
            side TEXT NOT NULL, price INTEGER NOT NULL, qty INTEGER NOT NULL,
            remaining INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'open', created REAL NOT NULL
        );
        CREATE TABLE positions (
            user_id INTEGER NOT NULL, market_id INTEGER NOT NULL,
            yes INTEGER NOT NULL DEFAULT 0, no INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (user_id, market_id)
        );
        CREATE TABLE trades (
            id INTEGER PRIMARY KEY, market_id INTEGER NOT NULL, yes_price INTEGER NOT NULL,
            qty INTEGER NOT NULL, taker_order INTEGER NOT NULL, maker_order INTEGER NOT NULL,
            created REAL NOT NULL
        );
        CREATE TABLE system_accounts (name TEXT PRIMARY KEY, balance INTEGER NOT NULL);
        CREATE TABLE ledger (
            id INTEGER PRIMARY KEY, user_id INTEGER, account TEXT NOT NULL,
            amount INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT, created REAL NOT NULL
        );
        INSERT INTO meta VALUES ('mode', 'play');
        INSERT INTO users (id,phone,name,pw_hash,balance,deposit_limit,created)
            VALUES (1,'250781234567','Legacy user','x',50000,100000,1);
        INSERT INTO system_accounts VALUES ('collateral',0),('fees',0);
        INSERT INTO ledger VALUES (1,1,'user',50000,'signup','legacy',1);
        INSERT INTO ledger VALUES (2,NULL,'external',-50000,'signup','legacy',1);
        INSERT INTO markets VALUES
            (1,NULL,'Economy','Still open','Open rules','Official source',9999999999,'open',NULL,NULL,1),
            (2,NULL,'Sports','Old Yes result','Old rules','Official source',1,'resolved','yes','Saved result',2),
            (3,NULL,'Economy','Old void','Old rules','Official source',1,'resolved','void','Saved cancellation',3);
    """)
    con.commit()
    con.close()

    db.init(path, "play")
    con = db.connect(path)
    rows = con.execute("SELECT id,status,outcome,evidence FROM markets ORDER BY id").fetchall()
    assert [(r["status"], r["outcome"], r["evidence"]) for r in rows] == [
        ("open", None, None),
        ("settled", "yes", "Saved result"),
        ("voided", "void", "Saved cancellation"),
    ]
    assert con.execute("SELECT balance FROM users WHERE id=1").fetchone()[0] == 50_000
    assert con.execute("SELECT SUM(amount) FROM ledger").fetchone()[0] == 0
    assert con.execute("SELECT COUNT(*) FROM market_audit").fetchone()[0] == 3
    assert con.execute("SELECT COUNT(*) FROM markets WHERE latest_determination_at IS NOT NULL").fetchone()[0] == 3
    con.close()

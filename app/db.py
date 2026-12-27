"""SQLite storage. All money is integer RWF. All writes go through `tx`."""
import sqlite3
import time
from contextlib import contextmanager

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, phone TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  pw_hash TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0,
  kyc_status TEXT NOT NULL DEFAULT 'none', nid_hash TEXT UNIQUE, nid_last4 TEXT,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  deposit_limit INTEGER NOT NULL, excluded_until REAL NOT NULL DEFAULT 0,
  created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '', mutually_exclusive INTEGER NOT NULL DEFAULT 0
    CHECK (mutually_exclusive IN (0,1)), created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS markets (
  id INTEGER PRIMARY KEY, event_id INTEGER, category TEXT NOT NULL, title TEXT NOT NULL,
  rules TEXT NOT NULL, source TEXT NOT NULL, closes_at REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', outcome TEXT, evidence TEXT,
  created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, market_id INTEGER NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('yes','no')),
  price INTEGER NOT NULL CHECK (price BETWEEN 1 AND 99),
  qty INTEGER NOT NULL, remaining INTEGER NOT NULL CHECK (remaining >= 0),
  status TEXT NOT NULL DEFAULT 'open', created REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ix_book ON orders (market_id, status, side, price);
CREATE INDEX IF NOT EXISTS ix_user_orders ON orders (user_id, status);
CREATE TABLE IF NOT EXISTS positions (
  user_id INTEGER NOT NULL, market_id INTEGER NOT NULL,
  yes INTEGER NOT NULL DEFAULT 0 CHECK (yes >= 0),
  no INTEGER NOT NULL DEFAULT 0 CHECK (no >= 0),
  PRIMARY KEY (user_id, market_id));
CREATE TABLE IF NOT EXISTS trades (
  id INTEGER PRIMARY KEY, market_id INTEGER NOT NULL, yes_price INTEGER NOT NULL,
  qty INTEGER NOT NULL, taker_order INTEGER NOT NULL, maker_order INTEGER NOT NULL,
  created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS system_accounts (
  name TEXT PRIMARY KEY, balance INTEGER NOT NULL CHECK (balance >= 0));
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY, user_id INTEGER, account TEXT NOT NULL,
  amount INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT, created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('deposit','withdrawal')),
  amount INTEGER NOT NULL CHECK (amount > 0), reference TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS market_makers (
  market_id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL,
  fair_price INTEGER NOT NULL CHECK (fair_price BETWEEN 2 AND 98),
  spread INTEGER NOT NULL CHECK (spread BETWEEN 2 AND 98),
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 10000),
  inventory_cap INTEGER NOT NULL CHECK (inventory_cap BETWEEN 1 AND 100000),
  max_loss INTEGER NOT NULL CHECK (max_loss BETWEEN 1 AND 100000000),
  loss_used INTEGER NOT NULL DEFAULT 0 CHECK (loss_used >= 0));
"""


def connect(path):
    con = sqlite3.connect(path, timeout=15, isolation_level=None, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    return con


@contextmanager
def tx(con):
    """One serialised write transaction: everything commits, or nothing does."""
    con.execute("BEGIN IMMEDIATE")
    try:
        yield con
    except BaseException:
        con.execute("ROLLBACK")
        raise
    else:
        con.execute("COMMIT")


def init(path, mode):
    con = connect(path)
    con.executescript(SCHEMA)
    market_columns = {row["name"] for row in con.execute("PRAGMA table_info(markets)")}
    if "event_id" not in market_columns:
        con.execute("ALTER TABLE markets ADD COLUMN event_id INTEGER REFERENCES events(id)")
    user_columns = {row["name"] for row in con.execute("PRAGMA table_info(users)")}
    if "is_bot" not in user_columns:
        con.execute("ALTER TABLE users ADD COLUMN is_bot INTEGER NOT NULL DEFAULT 0")
    event_columns = {row["name"] for row in con.execute("PRAGMA table_info(events)")}
    if "mutually_exclusive" not in event_columns:
        con.execute("ALTER TABLE events ADD COLUMN mutually_exclusive INTEGER NOT NULL DEFAULT 0")
    with tx(con):
        con.execute("INSERT OR IGNORE INTO system_accounts VALUES ('collateral', 0), ('fees', 0)")
        con.execute("INSERT OR IGNORE INTO meta VALUES ('mode', ?)", (mode,))
        con.execute("INSERT OR IGNORE INTO meta VALUES ('liquidity_bot_enabled', '0')")
    stored = con.execute("SELECT value FROM meta WHERE key='mode'").fetchone()[0]
    con.close()
    if stored != mode:
        # Play balances must never turn into real money.
        raise RuntimeError(f"Database was created in '{stored}' mode; use a new database for '{mode}'")


def post(con, amount, kind, *, user_id=None, account="user", ref=None):
    """Move money into (+) or out of (-) a user or system account and record it."""
    if amount == 0:
        return
    if account == "user":
        con.execute("UPDATE users SET balance = balance + ? WHERE id = ?", (amount, user_id))
    elif account != "external":
        con.execute("UPDATE system_accounts SET balance = balance + ? WHERE name = ?", (amount, account))
    con.execute("INSERT INTO ledger (user_id, account, amount, kind, ref, created) VALUES (?,?,?,?,?,?)",
                (user_id, account, amount, kind, ref, time.time()))

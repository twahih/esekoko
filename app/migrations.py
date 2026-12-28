"""Small, ordered SQLite migrations for data-preserving upgrades."""
import time


MIGRATIONS = []


def migration(version, name):
    def decorator(function):
        MIGRATIONS.append((version, name, function))
        return function
    return decorator


@migration(1, "phase6-auth")
def phase6_auth(con):
    columns = {row["name"] for row in con.execute("PRAGMA table_info(users)").fetchall()}
    additions = {
        "phone_verified": "INTEGER NOT NULL DEFAULT 0",
        "verification_code_hash": "TEXT",
        "verification_expires": "REAL",
        "password_reset_token_hash": "TEXT",
        "password_reset_expires": "REAL",
    }
    for name, declaration in additions.items():
        if name not in columns:
            con.execute(f"ALTER TABLE users ADD COLUMN {name} {declaration}")


@migration(2, "data-source-framework")
def data_source_framework(con):
    statements = """
    CREATE TABLE IF NOT EXISTS data_sources (
      id INTEGER PRIMARY KEY,
      source_key TEXT NOT NULL,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      config_encrypted TEXT NOT NULL,
      health TEXT NOT NULL DEFAULT 'unknown',
      last_success REAL,
      last_error TEXT,
      requests_used_today INTEGER NOT NULL DEFAULT 0,
      request_day TEXT,
      created REAL NOT NULL,
      updated REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_jobs (
      id INTEGER PRIMARY KEY,
      source_id INTEGER NOT NULL,
      job_type TEXT NOT NULL,
      schedule_seconds INTEGER NOT NULL,
      next_run REAL NOT NULL,
      lease_owner TEXT,
      lease_expiry REAL,
      FOREIGN KEY(source_id) REFERENCES data_sources(id)
    );
    CREATE TABLE IF NOT EXISTS sync_runs (
      id INTEGER PRIMARY KEY,
      source_id INTEGER NOT NULL,
      job_type TEXT NOT NULL,
      started REAL NOT NULL,
      ended REAL,
      outcome TEXT,
      http_status INTEGER,
      requests_used INTEGER NOT NULL DEFAULT 0,
      records_changed INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      FOREIGN KEY(source_id) REFERENCES data_sources(id)
    );
    CREATE TABLE IF NOT EXISTS raw_payloads (
      id INTEGER PRIMARY KEY,
      run_id INTEGER,
      url TEXT NOT NULL,
      hash TEXT NOT NULL,
      body TEXT NOT NULL,
      fetched REAL NOT NULL,
      FOREIGN KEY(run_id) REFERENCES sync_runs(id)
    );
    CREATE TABLE IF NOT EXISTS teams (
      id INTEGER PRIMARY KEY,
      sport TEXT NOT NULL,
      league TEXT NOT NULL,
      name TEXT NOT NULL,
      abbreviation TEXT,
      provider_ref TEXT,
      updated REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY,
      sport TEXT NOT NULL,
      league TEXT NOT NULL,
      provider_ref TEXT,
      home_team_id INTEGER,
      away_team_id INTEGER,
      status TEXT,
      start_time REAL,
      home_score TEXT,
      away_score TEXT,
      updated REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS standings (
      id INTEGER PRIMARY KEY,
      sport TEXT NOT NULL,
      league TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS external_ids (
      source TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      entity_id INTEGER NOT NULL,
      PRIMARY KEY(source, entity_type, provider_id)
    );
    CREATE TABLE IF NOT EXISTS observations (
      id INTEGER PRIMARY KEY,
      series_code TEXT NOT NULL,
      period TEXT,
      value TEXT,
      unit TEXT,
      published REAL,
      source TEXT NOT NULL,
      updated REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS market_links (
      id INTEGER PRIMARY KEY,
      market_id INTEGER NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      outcome TEXT,
      comparison TEXT,
      series_code TEXT
    );
    """
    for statement in statements.split(";"):
        if statement.strip():
            con.execute(statement)


@migration(3, "admin-2fa-session")
def admin_2fa_session(con):
    columns = {row["name"] for row in con.execute("PRAGMA table_info(sessions)").fetchall()}
    if "admin_2fa_verified" not in columns:
        con.execute(
            "ALTER TABLE sessions ADD COLUMN admin_2fa_verified "
            "INTEGER NOT NULL DEFAULT 0")


@migration(4, "nba-source-cache")
def nba_source_cache(con):
    additions = {
        "provider_id": "TEXT",
        "provider_ref": "TEXT",
        "status_text": "TEXT",
        "venue": "TEXT",
        "periods_json": "TEXT",
        "box_score_json": "TEXT",
        "last_updated": "REAL",
        "freshness": "TEXT",
    }
    columns = {row["name"] for row in con.execute("PRAGMA table_info(games)").fetchall()}
    for name, declaration in additions.items():
        if name not in columns:
            con.execute(f"ALTER TABLE games ADD COLUMN {name} {declaration}")


@migration(5, "admin-no-wallet")
def admin_no_wallet(con):
    admins = con.execute("SELECT id FROM users WHERE is_admin=1").fetchall()
    now = time.time()
    for admin in admins:
        uid = admin["id"]
        ledger_total = con.execute(
            "SELECT COALESCE(SUM(amount),0) FROM ledger "
            "WHERE user_id=? AND account='user'", (uid,)).fetchone()[0]
        con.execute("UPDATE users SET balance=0,deposit_limit=0 WHERE id=?", (uid,))
        if ledger_total:
            con.execute(
                "INSERT INTO ledger "
                "(user_id,account,amount,kind,ref,created) VALUES (?,?,?,?,?,?)",
                (uid, "user", -ledger_total, "admin-wallet-reversal",
                 "admin-no-wallet", now))
            con.execute(
                "INSERT INTO ledger "
                "(user_id,account,amount,kind,ref,created) VALUES (?,?,?,?,?,?)",
                (None, "external", ledger_total, "admin-wallet-reversal",
                 "admin-no-wallet", now))


@migration(6, "source-request-budget")
def source_request_budget(con):
    columns = {row["name"] for row in con.execute("PRAGMA table_info(data_sources)").fetchall()}
    if "request_limit" not in columns:
        con.execute(
            "ALTER TABLE data_sources ADD COLUMN request_limit "
            "INTEGER NOT NULL DEFAULT 3000")


@migration(7, "nba-team-names")
def nba_team_names(con):
    columns = {row["name"] for row in con.execute("PRAGMA table_info(games)").fetchall()}
    for name in ("home_team_name", "away_team_name"):
        if name not in columns:
            con.execute(f"ALTER TABLE games ADD COLUMN {name} TEXT")


@migration(8, "nba-live-clock")
def nba_live_clock(con):
    columns = {row["name"] for row in con.execute("PRAGMA table_info(games)").fetchall()}
    if "live_minute" not in columns:
        con.execute("ALTER TABLE games ADD COLUMN live_minute TEXT")


def run(con):
    con.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations "
        "(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at REAL NOT NULL)")
    applied = {
        row["version"] for row in con.execute(
            "SELECT version FROM schema_migrations").fetchall()
    }
    for version, name, function in sorted(MIGRATIONS):
        if version in applied:
            continue
        con.execute("BEGIN IMMEDIATE")
        try:
            function(con)
            con.execute(
                "INSERT INTO schema_migrations (version,name,applied_at) VALUES (?,?,?)",
                (version, name, time.time()))
        except BaseException:
            con.execute("ROLLBACK")
            raise
        else:
            con.execute("COMMIT")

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

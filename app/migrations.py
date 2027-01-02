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


@migration(16, "web-push-outbox")
def web_push_outbox(con):
    alert_columns = {
        row["name"] for row in con.execute("PRAGMA table_info(price_alerts)").fetchall()
    }
    if "push_enabled" not in alert_columns:
        con.execute(
            "ALTER TABLE price_alerts ADD COLUMN push_enabled "
            "INTEGER NOT NULL DEFAULT 0 CHECK (push_enabled IN (0,1))"
        )
    statements = """
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('rw','en','fr')),
      expires REAL,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
      created REAL NOT NULL,
      updated REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_push_subscriptions_user
      ON push_subscriptions (user_id, active, id);
    CREATE TABLE IF NOT EXISTS push_outbox (
      event_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      created REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','processing','sent','failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt REAL NOT NULL DEFAULT 0,
      lease_until REAL,
      last_error TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_push_outbox_due
      ON push_outbox (status, next_attempt, created);
    CREATE TABLE IF NOT EXISTS push_deliveries (
      id INTEGER PRIMARY KEY,
      event_id TEXT NOT NULL,
      subscription_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','sent','invalid','failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt REAL NOT NULL DEFAULT 0,
      sent_at REAL,
      last_error TEXT,
      UNIQUE (event_id, subscription_id)
    );
    CREATE INDEX IF NOT EXISTS ix_push_deliveries_due
      ON push_deliveries (event_id, status, next_attempt);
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


@migration(9, "position-cost-basis")
def position_cost_basis(con):
    columns = {row["name"] for row in con.execute("PRAGMA table_info(positions)").fetchall()}
    # Leave legacy/existing rows NULL so we never invent historical cost basis.
    if "yes_cost_total" not in columns:
        con.execute("ALTER TABLE positions ADD COLUMN yes_cost_total INTEGER")
    if "no_cost_total" not in columns:
        con.execute("ALTER TABLE positions ADD COLUMN no_cost_total INTEGER")


@migration(10, "ledger-append-only")
def ledger_append_only(con):
    con.execute(
        "CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON ledger "
        "BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END"
    )
    con.execute(
        "CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON ledger "
        "BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END"
    )


@migration(11, "suggestions-and-price-alerts")
def suggestions_and_price_alerts(con):
    statements = """
    CREATE TABLE IF NOT EXISTS suggestions (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      question TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      determination_criteria TEXT NOT NULL,
      resolution_source TEXT NOT NULL DEFAULT '',
      target_close_at REAL,
      status TEXT NOT NULL DEFAULT 'submitted'
        CHECK (status IN ('submitted','under_review','needs_clarification','approved','rejected','published','withdrawn')),
      admin_note TEXT,
      clarification_response TEXT,
      published_market_id INTEGER,
      created REAL NOT NULL,
      updated REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_suggestions_status ON suggestions (status, id);
    CREATE TABLE IF NOT EXISTS suggestion_interests (
      suggestion_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created REAL NOT NULL,
      PRIMARY KEY (suggestion_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS suggestion_history (
      id INTEGER PRIMARY KEY,
      suggestion_id INTEGER NOT NULL,
      actor_id INTEGER,
      from_status TEXT,
      to_status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_suggestion_history ON suggestion_history (suggestion_id, id);
    CREATE TABLE IF NOT EXISTS suggestion_notes (
      id INTEGER PRIMARY KEY,
      suggestion_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL,
      body TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'internal' CHECK (visibility IN ('internal','public')),
      created REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_suggestion_notes ON suggestion_notes (suggestion_id, id);
    CREATE TABLE IF NOT EXISTS price_alerts (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      market_id INTEGER NOT NULL,
      side TEXT NOT NULL CHECK (side IN ('yes','no')),
      direction TEXT NOT NULL CHECK (direction IN ('above','below')),
      target_probability INTEGER NOT NULL CHECK (target_probability BETWEEN 1 AND 99),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','triggered')),
      triggered_at REAL,
      triggered_price INTEGER,
      created REAL NOT NULL,
      updated REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_price_alerts_user ON price_alerts (user_id, status, id);
    CREATE INDEX IF NOT EXISTS ix_price_alerts_market ON price_alerts (market_id, status);
    """
    for statement in statements.split(";"):
        if statement.strip():
            con.execute(statement)


@migration(12, "session-metadata")
def session_metadata(con):
    columns = {row["name"] for row in con.execute("PRAGMA table_info(sessions)").fetchall()}
    additions = {
        "created": "REAL",
        "user_agent": "TEXT",
        "ip": "TEXT",
    }
    for name, declaration in additions.items():
        if name not in columns:
            con.execute(f"ALTER TABLE sessions ADD COLUMN {name} {declaration}")


@migration(13, "watchlist")
def watchlist(con):
    con.execute(
        "CREATE TABLE IF NOT EXISTS watchlist ("
        "user_id INTEGER NOT NULL, "
        "market_id INTEGER NOT NULL, "
        "created REAL NOT NULL, "
        "PRIMARY KEY (user_id, market_id))"
    )


@migration(14, "evidence-sha256")
def evidence_sha256(con):
    columns = {row["name"] for row in con.execute("PRAGMA table_info(raw_payloads)").fetchall()}
    if "sha256" not in columns:
        con.execute("ALTER TABLE raw_payloads ADD COLUMN sha256 TEXT")


@migration(15, "contract-types-combos-and-rails")
def contract_types_combos_and_rails(con):
    market_cols = {row["name"] for row in con.execute("PRAGMA table_info(markets)").fetchall()}
    for name, decl in (
        ("contract_type", "TEXT NOT NULL DEFAULT 'moneyline'"),
        ("line", "REAL"),
        ("game_id", "INTEGER"),
    ):
        if name not in market_cols:
            con.execute(f"ALTER TABLE markets ADD COLUMN {name} {decl}")

    order_cols = {row["name"] for row in con.execute("PRAGMA table_info(orders)").fetchall()}
    for name, decl in (
        ("time_in_force", "TEXT NOT NULL DEFAULT 'gtc'"),
        ("post_only", "INTEGER NOT NULL DEFAULT 0"),
    ):
        if name not in order_cols:
            con.execute(f"ALTER TABLE orders ADD COLUMN {name} {decl}")

    pay_cols = {row["name"] for row in con.execute("PRAGMA table_info(payments)").fetchall()}
    for name, decl in (
        ("rail", "TEXT NOT NULL DEFAULT 'momo'"),
        ("account_hint", "TEXT NOT NULL DEFAULT ''"),
    ):
        if name not in pay_cols:
            con.execute(f"ALTER TABLE payments ADD COLUMN {name} {decl}")

    con.execute(
        "CREATE TABLE IF NOT EXISTS combos ("
        "id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, "
        "status TEXT NOT NULL DEFAULT 'placed', "
        "leg_count INTEGER NOT NULL CHECK (leg_count >= 2), "
        "total_cost INTEGER NOT NULL DEFAULT 0, "
        "total_fee INTEGER NOT NULL DEFAULT 0, "
        "created REAL NOT NULL)"
    )
    con.execute(
        "CREATE TABLE IF NOT EXISTS combo_legs ("
        "id INTEGER PRIMARY KEY, combo_id INTEGER NOT NULL, "
        "order_id INTEGER NOT NULL, market_id INTEGER NOT NULL, "
        "side TEXT NOT NULL CHECK (side IN ('yes','no')), "
        "price INTEGER NOT NULL, qty INTEGER NOT NULL, "
        "filled INTEGER NOT NULL DEFAULT 0, "
        "contract_type TEXT NOT NULL DEFAULT 'moneyline', "
        "FOREIGN KEY(combo_id) REFERENCES combos(id))"
    )
    con.execute("CREATE INDEX IF NOT EXISTS ix_combos_user ON combos (user_id, id)")
    con.execute("CREATE INDEX IF NOT EXISTS ix_markets_game ON markets (game_id, contract_type)")


@migration(17, "social-and-support")
def social_and_support(con):
    statements = """
    CREATE TABLE IF NOT EXISTS social_posts (
      id INTEGER PRIMARY KEY,
      target_type TEXT NOT NULL DEFAULT 'market' CHECK (target_type IN ('market','event','nba_game','global')),
      target_id TEXT NOT NULL,
      parent_id INTEGER,
      author_id INTEGER NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      gif_url TEXT,
      gif_title TEXT,
      position_json TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','hidden')),
      hidden_reason TEXT,
      hidden_by INTEGER,
      hidden_at REAL,
      created REAL NOT NULL,
      FOREIGN KEY(parent_id) REFERENCES social_posts(id),
      FOREIGN KEY(author_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS ix_social_posts_target ON social_posts (target_type, target_id, status, created);
    CREATE INDEX IF NOT EXISTS ix_social_posts_parent ON social_posts (parent_id, status, created);
    CREATE INDEX IF NOT EXISTS ix_social_posts_author ON social_posts (author_id, status, created);

    CREATE TABLE IF NOT EXISTS social_likes (
      post_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created REAL NOT NULL,
      PRIMARY KEY (post_id, user_id),
      FOREIGN KEY(post_id) REFERENCES social_posts(id),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS social_saves (
      post_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created REAL NOT NULL,
      PRIMARY KEY (post_id, user_id),
      FOREIGN KEY(post_id) REFERENCES social_posts(id),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS social_blocks (
      blocker_id INTEGER NOT NULL,
      blocked_user_id INTEGER NOT NULL,
      created REAL NOT NULL,
      PRIMARY KEY (blocker_id, blocked_user_id),
      FOREIGN KEY(blocker_id) REFERENCES users(id),
      FOREIGN KEY(blocked_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS social_follows (
      follower_id INTEGER NOT NULL,
      followed_user_id INTEGER NOT NULL,
      created REAL NOT NULL,
      PRIMARY KEY (follower_id, followed_user_id),
      FOREIGN KEY(follower_id) REFERENCES users(id),
      FOREIGN KEY(followed_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS social_reports (
      id INTEGER PRIMARY KEY,
      post_id INTEGER NOT NULL,
      reporter_id INTEGER NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
      resolved_by INTEGER,
      resolved_at REAL,
      note TEXT,
      created REAL NOT NULL,
      FOREIGN KEY(post_id) REFERENCES social_posts(id),
      FOREIGN KEY(reporter_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS ix_social_reports_status ON social_reports (status, created);

    CREATE TABLE IF NOT EXISTS social_chat_messages (
      id INTEGER PRIMARY KEY,
      scope_type TEXT NOT NULL DEFAULT 'global' CHECK (scope_type IN ('market','event','nba_game','global')),
      scope_id TEXT NOT NULL,
      author_id INTEGER NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      gif_url TEXT,
      gif_title TEXT,
      position_json TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','hidden')),
      created REAL NOT NULL,
      FOREIGN KEY(author_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS ix_social_chat_scope ON social_chat_messages (scope_type, scope_id, status, id);

    CREATE TABLE IF NOT EXISTS support_messages (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      topic TEXT NOT NULL DEFAULT 'general',
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en','fr','rw')),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved')),
      admin_note TEXT NOT NULL DEFAULT '',
      resolved_by INTEGER,
      resolved_at REAL,
      created REAL NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS ix_support_status ON support_messages (status, created);
    """
    for statement in statements.split(";"):
        if statement.strip():
            con.execute(statement)


@migration(18, "social-hub-extensions")
def social_hub_extensions(con):
    statements = """
    CREATE TABLE IF NOT EXISTS social_chat_rooms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Sports',
      description TEXT NOT NULL DEFAULT '',
      scope_type TEXT NOT NULL DEFAULT 'global' CHECK (scope_type IN ('market','event','nba_game','global')),
      scope_id TEXT NOT NULL,
      created_by INTEGER,
      created REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_social_rooms_cat ON social_chat_rooms (category, created);

    CREATE TABLE IF NOT EXISTS social_chat_members (
      room_id TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      joined_at REAL NOT NULL,
      PRIMARY KEY (room_id, user_id),
      FOREIGN KEY(room_id) REFERENCES social_chat_rooms(id),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS social_profile_settings (
      user_id INTEGER PRIMARY KEY,
      bio TEXT NOT NULL DEFAULT '',
      leaderboard_opt_in INTEGER NOT NULL DEFAULT 0,
      updated REAL NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id)
    );
    """
    for statement in statements.split(";"):
        if statement.strip():
            con.execute(statement)


def _add_missing_columns(con, table, additions):
    columns = {row["name"] for row in con.execute(f"PRAGMA table_info({table})").fetchall()}
    for name, declaration in additions.items():
        if name not in columns:
            con.execute(f"ALTER TABLE {table} ADD COLUMN {name} {declaration}")


@migration(19, "determination-evidence-and-observations")
def determination_evidence_and_observations(con):
    _add_missing_columns(con, "determinations", {
        "raw_payload_id": "INTEGER",
        "evidence_sha256": "TEXT",
        "evidence_artifact_path": "TEXT",
        "retrieved_at": "REAL",
        "cross_check_status": "TEXT NOT NULL DEFAULT 'unverified'",
        "secondary_source": "TEXT",
        "secondary_value": "TEXT",
        "checklist_json": "TEXT",
    })
    _add_missing_columns(con, "observations", {
        "release_type": "TEXT NOT NULL DEFAULT 'first_published'",
        "raw_payload_id": "INTEGER",
        "source_url": "TEXT",
        "retrieved_at": "REAL",
    })
    con.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_observations_unique_vintage "
        "ON observations (source, series_code, period, release_type)"
    )


@migration(20, "market-links-games-and-raw-payloads")
def market_links_games_and_raw_payloads(con):
    _add_missing_columns(con, "market_links", {
        "threshold_value": "REAL",
        "unit": "TEXT",
        "period": "TEXT",
        "release_type": "TEXT NOT NULL DEFAULT 'first_published'",
    })
    _add_missing_columns(con, "games", {
        "season": "TEXT",
        "matchweek": "INTEGER",
        "postponed_from": "REAL",
        "regulation_only": "INTEGER NOT NULL DEFAULT 1",
    })
    _add_missing_columns(con, "raw_payloads", {
        "artifact_path": "TEXT",
        "http_status": "INTEGER",
        "content_type": "TEXT",
        "http_meta_json": "TEXT",
    })


@migration(21, "real-money-eligibility-and-worker-leases")
def real_money_eligibility_and_worker_leases(con):
    _add_missing_columns(con, "markets", {
        "real_money_eligible": "INTEGER NOT NULL DEFAULT 0",
    })
    _add_missing_columns(con, "connector_proposals", {
        "raw_payload_id": "INTEGER",
        "promoted_determination_id": "INTEGER",
    })
    _add_missing_columns(con, "sync_jobs", {
        "backoff_until": "REAL",
    })
    con.execute(
        "CREATE TABLE IF NOT EXISTS worker_leases ("
        "job_name TEXT PRIMARY KEY, "
        "lease_owner TEXT NOT NULL, "
        "lease_expiry REAL NOT NULL, "
        "updated REAL NOT NULL)"
    )


@migration(22, "market-links-upper-threshold")
def market_links_upper_threshold(con):
    _add_missing_columns(con, "market_links", {
        "upper_threshold_value": "REAL",
    })


@migration(23, "source-automation-gates")
def source_automation_gates(con):
    con.execute(
        "CREATE TABLE IF NOT EXISTS source_automation_gates ("
        "source_key TEXT PRIMARY KEY, "
        "auto_propose_enabled INTEGER NOT NULL DEFAULT 0, "
        "manual_confirmations_count INTEGER NOT NULL DEFAULT 0, "
        "required_confirmations INTEGER NOT NULL DEFAULT 6, "
        "shadow_parity_days INTEGER NOT NULL DEFAULT 0, "
        "always_manual INTEGER NOT NULL DEFAULT 0, "
        "consecutive_errors INTEGER NOT NULL DEFAULT 0, "
        "last_error TEXT, "
        "updated REAL NOT NULL)"
    )


@migration(24, "control-centre-indexes-and-audit-fields")
def control_centre_indexes_and_audit_fields(con):
    _add_missing_columns(con, "admin_audit", {
        "reason": "TEXT",
        "outcome": "TEXT NOT NULL DEFAULT 'success'",
        "before_json": "TEXT",
        "after_json": "TEXT",
        "request_id": "TEXT",
    })
    # Ensure append-only triggers exist even on upgraded legacy SQLite databases.
    con.execute(
        "CREATE TRIGGER IF NOT EXISTS market_audit_no_update BEFORE UPDATE ON market_audit "
        "BEGIN SELECT RAISE(ABORT, 'market audit is append-only'); END"
    )
    con.execute(
        "CREATE TRIGGER IF NOT EXISTS market_audit_no_delete BEFORE DELETE ON market_audit "
        "BEGIN SELECT RAISE(ABORT, 'market audit is append-only'); END"
    )
    con.execute(
        "CREATE TRIGGER IF NOT EXISTS admin_audit_no_update BEFORE UPDATE ON admin_audit "
        "BEGIN SELECT RAISE(ABORT, 'admin audit is append-only'); END"
    )
    con.execute(
        "CREATE TRIGGER IF NOT EXISTS admin_audit_no_delete BEFORE DELETE ON admin_audit "
        "BEGIN SELECT RAISE(ABORT, 'admin audit is append-only'); END"
    )
    # Operational indexes matched to Control Centre pagination, filtering, search, and reconciliation.
    statements = (
        "CREATE INDEX IF NOT EXISTS ix_users_created_id ON users (created DESC, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_users_kyc_status ON users (kyc_status, id)",
        "CREATE INDEX IF NOT EXISTS ix_markets_status_closes ON markets (status, closes_at, id)",
        "CREATE INDEX IF NOT EXISTS ix_markets_category_status ON markets (category, status, id)",
        "CREATE INDEX IF NOT EXISTS ix_orders_created_id ON orders (created DESC, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_orders_status_id ON orders (status, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_trades_market_id ON trades (market_id, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_trades_created_id ON trades (created DESC, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_ledger_user_id ON ledger (user_id, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_ledger_account_id ON ledger (account, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_ledger_created_id ON ledger (created DESC, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_ledger_kind_id ON ledger (kind, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_ledger_ref ON ledger (ref)",
        "CREATE INDEX IF NOT EXISTS ix_payments_status_created ON payments (status, created DESC, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_payments_user_id ON payments (user_id, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_settlement_adjustments_status ON settlement_adjustments (status, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_determinations_status_proposed ON determinations (status, proposed_at, id)",
        "CREATE INDEX IF NOT EXISTS ix_disputes_status_created ON disputes (status, created DESC, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_admin_audit_target ON admin_audit (target_type, target_id, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_admin_audit_actor ON admin_audit (actor_id, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_admin_audit_action ON admin_audit (action, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_market_audit_created_id ON market_audit (created DESC, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_market_audit_actor ON market_audit (actor_id, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_sync_runs_source_id ON sync_runs (source_id, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_webhook_deliveries_webhook_id ON webhook_deliveries (webhook_id, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_observations_source_id ON observations (source, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_observations_series_id ON observations (series_code, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_raw_payloads_fetched_id ON raw_payloads (fetched DESC, id DESC)",
        "CREATE INDEX IF NOT EXISTS ix_push_deliveries_status ON push_deliveries (status, id DESC)",
    )
    for stmt in statements:
        con.execute(stmt)


@migration(25, "rbac-expansion-and-step-up-auth")
def rbac_expansion_and_step_up_auth(con):
    _add_missing_columns(con, "sessions", {
        "admin_2fa_verified_at": "REAL",
    })


@migration(26, "event-catalogue-and-templates")
def event_catalogue_and_templates(con):
    _add_missing_columns(con, "games", {
        "source_key": "TEXT",
    })
    _add_missing_columns(con, "events", {
        "source_key": "TEXT",
    })
    con.execute(
        "UPDATE games SET source_key='sportscore' "
        "WHERE source_key IS NULL AND sport='basketball' AND league='national-basketball-association'"
    )
    con.execute(
        "UPDATE games SET source_key='rpl_official' "
        "WHERE source_key IS NULL AND sport='football' AND provider_ref LIKE 'rpl:%'"
    )
    con.execute(
        "CREATE TABLE IF NOT EXISTS market_templates ("
        "template_key TEXT PRIMARY KEY,"
        "name TEXT NOT NULL,"
        "category TEXT NOT NULL,"
        "event_kind TEXT NOT NULL,"
        "outcome_mode TEXT NOT NULL,"
        "resolution_source TEXT NOT NULL,"
        "title_pattern TEXT NOT NULL,"
        "rules_pattern TEXT NOT NULL,"
        "required_inputs_json TEXT NOT NULL DEFAULT '[]',"
        "default_open_offset_seconds INTEGER NOT NULL DEFAULT 0,"
        "default_close_offset_seconds INTEGER NOT NULL DEFAULT 0,"
        "default_real_money_eligible INTEGER NOT NULL DEFAULT 0,"
        "enabled INTEGER NOT NULL DEFAULT 1,"
        "description TEXT NOT NULL DEFAULT '',"
        "updated REAL NOT NULL)"
    )
    # Dedupe any legacy duplicate (sport, league, provider_ref) rows before creating unique index.
    dup_groups = con.execute(
        "SELECT sport, league, provider_ref, MIN(id) AS keep_id, COUNT(*) AS cnt "
        "FROM games WHERE provider_ref IS NOT NULL AND provider_ref != '' "
        "GROUP BY sport, league, provider_ref HAVING COUNT(*) > 1"
    ).fetchall()
    for grp in dup_groups:
        keep_id = grp["keep_id"]
        dups = con.execute(
            "SELECT id FROM games WHERE sport=? AND league=? AND provider_ref=? AND id!=?",
            (grp["sport"], grp["league"], grp["provider_ref"], keep_id),
        ).fetchall()
        for d in dups:
            con.execute(
                "UPDATE market_links SET entity_id=? WHERE entity_type='game' AND entity_id=?",
                (keep_id, d["id"]),
            )
            con.execute("UPDATE markets SET game_id=? WHERE game_id=?", (keep_id, d["id"]))
            con.execute("DELETE FROM games WHERE id=?", (d["id"],))
    con.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_games_unique_provider_ref "
        "ON games (sport, league, provider_ref) "
        "WHERE provider_ref IS NOT NULL AND provider_ref != ''"
    )
    con.execute("CREATE INDEX IF NOT EXISTS ix_games_source_key ON games (source_key, status, id)")
    con.execute("CREATE INDEX IF NOT EXISTS ix_events_source_key ON events (source_key, id)")


@migration(27, "canonical-event-market-outcomes")
def canonical_event_market_outcomes(con):
    from . import market_events

    _add_missing_columns(con, "events", {
        "event_kind": "TEXT NOT NULL DEFAULT 'group'",
        "external_ref": "TEXT",
        "starts_at": "REAL",
        "metadata_json": "TEXT NOT NULL DEFAULT '{}'",
    })
    _add_missing_columns(con, "markets", {
        "outcome_key": "TEXT",
        "short_label_en": "TEXT",
        "short_label_rw": "TEXT",
        "short_label_fr": "TEXT",
        "metadata_json": "TEXT NOT NULL DEFAULT '{}'",
    })
    con.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_events_external_ref "
        "ON events (external_ref) WHERE external_ref IS NOT NULL AND external_ref != ''"
    )
    con.execute("CREATE INDEX IF NOT EXISTS ix_markets_event_id ON markets (event_id, id)")
    market_events.backfill_canonical_events_and_labels(con)


@migration(28, "liquidity-profiles-and-trading-controls")
def liquidity_profiles_and_trading_controls(con):
    from . import liquidity

    con.execute(
        "CREATE TABLE IF NOT EXISTS liquidity_profiles ("
        "id INTEGER PRIMARY KEY,"
        "profile_key TEXT NOT NULL UNIQUE,"
        "name TEXT NOT NULL,"
        "description TEXT NOT NULL DEFAULT '',"
        "category_scope TEXT NOT NULL DEFAULT 'all',"
        "mode TEXT NOT NULL DEFAULT 'automated' "
        "  CHECK (mode IN ('disabled','manual','automated','hybrid')),"
        "default_fair_price INTEGER NOT NULL DEFAULT 50 CHECK (default_fair_price BETWEEN 2 AND 98),"
        "spread INTEGER NOT NULL DEFAULT 6 CHECK (spread BETWEEN 2 AND 98),"
        "quote_size INTEGER NOT NULL DEFAULT 20 CHECK (quote_size BETWEEN 1 AND 10000),"
        "max_order_size INTEGER CHECK (max_order_size IS NULL OR max_order_size BETWEEN 1 AND 10000),"
        "inventory_cap INTEGER NOT NULL DEFAULT 200 CHECK (inventory_cap BETWEEN 1 AND 100000),"
        "max_loss INTEGER NOT NULL DEFAULT 10000 CHECK (max_loss BETWEEN 1 AND 100000000),"
        "replenishment_enabled INTEGER NOT NULL DEFAULT 1 CHECK (replenishment_enabled IN (0,1)),"
        "is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),"
        "status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','disabled')),"
        "created_by INTEGER,"
        "updated_by INTEGER,"
        "created_at REAL NOT NULL,"
        "updated_at REAL NOT NULL)"
    )
    _add_missing_columns(con, "market_makers", {
        "profile_id": "INTEGER",
        "mode": "TEXT NOT NULL DEFAULT 'automated'",
        "enabled": "INTEGER NOT NULL DEFAULT 1",
        "paused": "INTEGER NOT NULL DEFAULT 0",
        "override_profile": "INTEGER NOT NULL DEFAULT 0",
        "max_order_size": "INTEGER",
        "replenishment_enabled": "INTEGER NOT NULL DEFAULT 1",
        "last_refreshed_at": "REAL",
        "last_status": "TEXT NOT NULL DEFAULT 'idle'",
        "last_reason": "TEXT NOT NULL DEFAULT ''",
        "updated_at": "REAL",
        "updated_by": "INTEGER",
    })
    _add_missing_columns(con, "markets", {
        "max_order_size": "INTEGER",
        "halt_reason": "TEXT NOT NULL DEFAULT ''",
    })
    con.execute(
        "CREATE INDEX IF NOT EXISTS ix_market_makers_profile ON market_makers (profile_id)"
    )
    con.execute(
        "CREATE INDEX IF NOT EXISTS ix_liquidity_profiles_scope ON liquidity_profiles (category_scope, is_default, status)"
    )
    liquidity.seed_default_profiles(con)


@migration(29, "notification-read-state")
def notification_read_state(con):
    con.execute(
        "CREATE TABLE IF NOT EXISTS notification_reads ("
        "user_id INTEGER NOT NULL,"
        "notification_id TEXT NOT NULL,"
        "read_at REAL NOT NULL,"
        "PRIMARY KEY (user_id, notification_id))"
    )
    con.execute(
        "CREATE INDEX IF NOT EXISTS ix_notification_reads_user ON notification_reads (user_id)"
    )


@migration(30, "unique-game-market-links")
def unique_game_market_links(con):
    con.execute(
        "DELETE FROM market_links "
        "WHERE entity_type='game' AND entity_id IS NOT NULL "
        "AND id NOT IN ("
        "  SELECT MIN(id) FROM market_links "
        "  WHERE entity_type='game' AND entity_id IS NOT NULL "
        "  GROUP BY entity_type, entity_id, COALESCE(outcome, '')"
        ")"
    )
    con.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ux_market_links_game_outcome "
        "ON market_links (entity_type, entity_id, COALESCE(outcome, '')) "
        "WHERE entity_type='game' AND entity_id IS NOT NULL"
    )


@migration(31, "determination-void-scope")
def determination_void_scope(con):
    _add_missing_columns(con, "determinations", {
        "void_scope": "TEXT NOT NULL DEFAULT 'market'",
    })


@migration(32, "unique-data-source-key")
def unique_data_source_key(con):
    dup_keys = con.execute(
        "SELECT source_key FROM data_sources GROUP BY source_key HAVING COUNT(*) > 1"
    ).fetchall()
    for row in dup_keys:
        sk = row["source_key"]
        ranked = con.execute(
            "SELECT id FROM data_sources WHERE source_key=? ORDER BY enabled DESC, id ASC",
            (sk,),
        ).fetchall()
        keep_id = ranked[0]["id"]
        for dup in ranked[1:]:
            dup_id = dup["id"]
            con.execute("UPDATE sync_jobs SET source_id=? WHERE source_id=?", (keep_id, dup_id))
            con.execute("UPDATE sync_runs SET source_id=? WHERE source_id=?", (keep_id, dup_id))
            con.execute("DELETE FROM data_sources WHERE id=?", (dup_id,))
    con.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ux_data_sources_source_key "
        "ON data_sources (source_key)"
    )


@migration(33, "position-fee-columns-and-backfill")
def position_fee_columns_and_backfill(con):
    _add_missing_columns(con, "positions", {
        "yes_fee_total": "INTEGER",
        "no_fee_total": "INTEGER",
    })
    rows = con.execute(
        "SELECT user_id, market_id, yes, no, yes_cost_total, no_cost_total, "
        "yes_fee_total, no_fee_total FROM positions"
    ).fetchall()
    for row in rows:
        uid = row["user_id"]
        mid = row["market_id"]
        y_fee = row["yes_fee_total"]
        n_fee = row["no_fee_total"]
        if row["yes"] == 0 and y_fee is None:
            y_fee = 0
        elif row["yes"] > 0 and y_fee is None:
            # Read-only reconstruction from fee ledger entries if available; otherwise 0 or qty*1? Leave NULL if unknown unless no trades.
            fee_sum = con.execute(
                "SELECT COALESCE(SUM(-l.amount), 0) FROM ledger l "
                "JOIN orders o ON l.ref='order:' || o.id "
                "WHERE l.user_id=? AND l.account='user' AND l.kind='fee' "
                "AND o.market_id=? AND o.side='yes'",
                (uid, mid),
            ).fetchone()[0]
            if row["yes_cost_total"] is not None:
                y_fee = min(int(fee_sum), int(row["yes"]) * 10) if fee_sum else 0
        if row["no"] == 0 and n_fee is None:
            n_fee = 0
        elif row["no"] > 0 and n_fee is None:
            fee_sum = con.execute(
                "SELECT COALESCE(SUM(-l.amount), 0) FROM ledger l "
                "JOIN orders o ON l.ref='order:' || o.id "
                "WHERE l.user_id=? AND l.account='user' AND l.kind='fee' "
                "AND o.market_id=? AND o.side='no'",
                (uid, mid),
            ).fetchone()[0]
            if row["no_cost_total"] is not None:
                n_fee = min(int(fee_sum), int(row["no"]) * 10) if fee_sum else 0
        con.execute(
            "UPDATE positions SET yes_fee_total=?, no_fee_total=? WHERE user_id=? AND market_id=?",
            (y_fee, n_fee, uid, mid),
        )


@migration(34, "canonical-wording-and-rules-backfill")
def canonical_wording_and_rules_backfill(con):
    from . import market_copy

    existing_cols = {r["name"] for r in con.execute("PRAGMA table_info(markets)").fetchall()}
    needed_text_cols = (
        "title_rw", "title_en", "title_fr",
        "rules_rw", "rules_en", "rules_fr",
        "short_label_en", "short_label_fr", "short_label_rw",
        "yes_label_en", "yes_label_fr", "yes_label_rw",
        "no_label_en", "no_label_fr", "no_label_rw",
        "yes_condition_en", "yes_condition_fr", "yes_condition_rw",
        "no_condition_en", "no_condition_fr", "no_condition_rw",
    )
    for col in needed_text_cols:
        if col not in existing_cols:
            con.execute(f"ALTER TABLE markets ADD COLUMN {col} TEXT")
    if "wording_reviewed" not in existing_cols:
        con.execute("ALTER TABLE markets ADD COLUMN wording_reviewed INTEGER NOT NULL DEFAULT 0")

    wording_cols = (
        "yes_label_en", "yes_label_fr", "yes_label_rw",
        "no_label_en", "no_label_fr", "no_label_rw",
        "yes_condition_en", "yes_condition_fr", "yes_condition_rw",
        "no_condition_en", "no_condition_fr", "no_condition_rw",
    )
    rows = con.execute("SELECT * FROM markets").fetchall()
    for row in rows:
        rdict = dict(row)
        has_trades = bool(
            con.execute("SELECT 1 FROM trades WHERE market_id=? LIMIT 1", (row["id"],)).fetchone()
        )
        copy = market_copy.backfill_market_wording_dict(rdict, con)
        updates = {}
        for col in wording_cols:
            if not (rdict.get(col) or "").strip() and (copy.get(col) or "").strip():
                updates[col] = copy[col]
        for col in ("short_label_en", "short_label_fr", "short_label_rw"):
            if not (rdict.get(col) or "").strip() and (copy.get(col) or "").strip():
                updates[col] = copy[col]
        # Never change rules on any market with existing trades, and preserve explicit empty draft translations
        if not has_trades and rdict.get("status") != "draft":
            r_en = (rdict.get("rules_en") or rdict.get("rules") or "").strip()
            r_fr = (rdict.get("rules_fr") or "").strip()
            r_rw = (rdict.get("rules_rw") or "").strip()
            if (not r_fr or r_fr == r_en) and copy.get("rules_fr"):
                updates["rules_fr"] = copy["rules_fr"]
            if (not r_rw or r_rw == r_en) and copy.get("rules_rw"):
                updates["rules_rw"] = copy["rules_rw"]
            if not (rdict.get("title_fr") or "").strip() and copy.get("title_fr"):
                updates["title_fr"] = copy["title_fr"]
            if not (rdict.get("title_rw") or "").strip() and copy.get("title_rw"):
                updates["title_rw"] = copy["title_rw"]
        if updates:
            set_sql = ", ".join(f"{k}=?" for k in updates.keys())
            con.execute(
                f"UPDATE markets SET {set_sql} WHERE id=?",
                (*updates.values(), row["id"]),
            )


@migration(35, "discovery-platform-schema")
def discovery_platform_schema(con):
    ddl = """
        CREATE TABLE IF NOT EXISTS entities (
          id INTEGER PRIMARY KEY,
          entity_type TEXT NOT NULL CHECK (entity_type IN ('team','league','company','institution','person','place','festival','metric')),
          slug TEXT UNIQUE NOT NULL,
          name_en TEXT NOT NULL,
          name_fr TEXT NOT NULL DEFAULT '',
          name_rw TEXT NOT NULL DEFAULT '',
          category TEXT NOT NULL DEFAULT '',
          logo_url TEXT,
          external_ref TEXT,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','hidden','archived')),
          created_at REAL NOT NULL,
          updated_at REAL NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_entities_type_cat ON entities (entity_type, category, status);

        CREATE TABLE IF NOT EXISTS entity_aliases (
          entity_id INTEGER NOT NULL REFERENCES entities(id),
          alias TEXT NOT NULL,
          locale TEXT NOT NULL DEFAULT 'any',
          PRIMARY KEY (entity_id, alias, locale)
        );
        CREATE INDEX IF NOT EXISTS ix_entity_aliases_alias ON entity_aliases (alias);

        CREATE TABLE IF NOT EXISTS world_events (
          id INTEGER PRIMARY KEY,
          category TEXT NOT NULL,
          title_en TEXT NOT NULL,
          title_fr TEXT NOT NULL DEFAULT '',
          title_rw TEXT NOT NULL DEFAULT '',
          summary_en TEXT NOT NULL DEFAULT '',
          summary_fr TEXT NOT NULL DEFAULT '',
          summary_rw TEXT NOT NULL DEFAULT '',
          external_ref TEXT,
          starts_at REAL,
          ends_at REAL,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled','archived')),
          metadata_json TEXT NOT NULL DEFAULT '{}',
          created_at REAL NOT NULL,
          updated_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS story_clusters (
          id INTEGER PRIMARY KEY,
          world_event_id INTEGER REFERENCES world_events(id),
          category TEXT NOT NULL,
          title_en TEXT NOT NULL,
          title_fr TEXT NOT NULL DEFAULT '',
          title_rw TEXT NOT NULL DEFAULT '',
          summary_en TEXT NOT NULL DEFAULT '',
          summary_fr TEXT NOT NULL DEFAULT '',
          summary_rw TEXT NOT NULL DEFAULT '',
          summary_origin TEXT NOT NULL DEFAULT 'editorial' CHECK (summary_origin IN ('editorial','ai_assisted')),
          status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','conflict','published','retracted','rejected')),
          lead_source_id INTEGER REFERENCES data_sources(id),
          source_count INTEGER NOT NULL DEFAULT 1,
          merged_into_cluster_id INTEGER REFERENCES story_clusters(id),
          first_seen_at REAL NOT NULL,
          last_updated_at REAL NOT NULL,
          published_at REAL,
          reviewed_by INTEGER REFERENCES users(id),
          reviewed_at REAL
        );
        CREATE INDEX IF NOT EXISTS ix_story_clusters_status_upd ON story_clusters (status, last_updated_at DESC, id DESC);
        CREATE INDEX IF NOT EXISTS ix_story_clusters_cat ON story_clusters (category, status, published_at DESC);

        CREATE TABLE IF NOT EXISTS content_items (
          id INTEGER PRIMARY KEY,
          item_type TEXT NOT NULL CHECK (item_type IN ('article','official_data','youtube_video','x_post')),
          data_source_id INTEGER REFERENCES data_sources(id),
          raw_payload_id INTEGER REFERENCES raw_payloads(id),
          canonical_url TEXT UNIQUE NOT NULL,
          external_id TEXT,
          content_hash TEXT NOT NULL,
          title TEXT NOT NULL,
          excerpt TEXT NOT NULL DEFAULT '',
          language TEXT NOT NULL DEFAULT 'en',
          publisher_name TEXT NOT NULL DEFAULT '',
          attribution_text TEXT NOT NULL DEFAULT '',
          author TEXT NOT NULL DEFAULT '',
          channel_id TEXT,
          duration_seconds INTEGER,
          thumbnail_url TEXT,
          published_at REAL NOT NULL,
          fetched_at REAL NOT NULL,
          cluster_id INTEGER REFERENCES story_clusters(id),
          cluster_lock INTEGER NOT NULL DEFAULT 0 CHECK (cluster_lock IN (0,1)),
          ai_confidence REAL,
          deleted_upstream INTEGER NOT NULL DEFAULT 0 CHECK (deleted_upstream IN (0,1)),
          is_test_data INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0,1)),
          status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','conflict','published','retracted','rejected'))
        );
        CREATE INDEX IF NOT EXISTS ix_content_items_cluster ON content_items (cluster_id, published_at DESC);
        CREATE INDEX IF NOT EXISTS ix_content_items_hash ON content_items (content_hash);
        CREATE INDEX IF NOT EXISTS ix_content_items_type_status ON content_items (item_type, status, published_at DESC);

        CREATE TABLE IF NOT EXISTS content_links (
          id INTEGER PRIMARY KEY,
          source_type TEXT NOT NULL CHECK (source_type IN ('cluster','content_item','observation')),
          source_id INTEGER NOT NULL,
          target_type TEXT NOT NULL CHECK (target_type IN ('entity','world_event','market','event')),
          target_id INTEGER NOT NULL,
          link_kind TEXT NOT NULL DEFAULT 'about' CHECK (link_kind IN ('about','official_release','prediction_card')),
          confidence REAL NOT NULL DEFAULT 1.0,
          origin TEXT NOT NULL DEFAULT 'human' CHECK (origin IN ('rule','ai_suggested','human')),
          approved_by INTEGER REFERENCES users(id),
          approved_at REAL,
          status TEXT NOT NULL DEFAULT 'suggested' CHECK (status IN ('suggested','approved','rejected')),
          created_at REAL NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_content_links_source ON content_links (source_type, source_id, status);
        CREATE INDEX IF NOT EXISTS ix_content_links_target ON content_links (target_type, target_id, status);

        CREATE TABLE IF NOT EXISTS user_follows (
          user_id INTEGER NOT NULL REFERENCES users(id),
          target_type TEXT NOT NULL CHECK (target_type IN ('entity','category','world_event')),
          target_id TEXT NOT NULL,
          created_at REAL NOT NULL,
          PRIMARY KEY (user_id, target_type, target_id)
        );

        CREATE TABLE IF NOT EXISTS watch_queue_items (
          id INTEGER PRIMARY KEY,
          content_item_id INTEGER NOT NULL REFERENCES content_items(id),
          batch_date TEXT NOT NULL,
          position INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','published','archived')),
          curated_by INTEGER REFERENCES users(id),
          created_at REAL NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_watch_queue_batch ON watch_queue_items (batch_date, status, position);

        CREATE TABLE IF NOT EXISTS user_watch_progress (
          user_id INTEGER NOT NULL REFERENCES users(id),
          watch_queue_item_id INTEGER NOT NULL REFERENCES watch_queue_items(id),
          completed_at REAL NOT NULL,
          skipped INTEGER NOT NULL DEFAULT 0 CHECK (skipped IN (0,1)),
          PRIMARY KEY (user_id, watch_queue_item_id)
        );

        CREATE TABLE IF NOT EXISTS agent_jobs (
          id INTEGER PRIMARY KEY,
          job_type TEXT NOT NULL CHECK (job_type IN ('collect','process','cluster','link_suggest','conflict_check','x_sync_deletes')),
          payload_json TEXT NOT NULL DEFAULT '{}',
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','completed','failed','cancelled')),
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 3,
          run_after REAL NOT NULL,
          error TEXT,
          provider TEXT,
          model_version TEXT,
          created_at REAL NOT NULL,
          updated_at REAL NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_agent_jobs_status ON agent_jobs (status, run_after);

        CREATE TABLE IF NOT EXISTS ai_usage_ledger (
          id INTEGER PRIMARY KEY,
          service TEXT NOT NULL CHECK (service IN ('gemini','openai','anthropic','x_api')),
          model_or_endpoint TEXT NOT NULL,
          input_tokens_or_units INTEGER NOT NULL DEFAULT 0,
          output_tokens INTEGER NOT NULL DEFAULT 0,
          estimated_usd REAL NOT NULL DEFAULT 0.0,
          job_id INTEGER REFERENCES agent_jobs(id),
          created_at REAL NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_ai_usage_created ON ai_usage_ledger (service, created_at DESC);

        CREATE TABLE IF NOT EXISTS content_revisions (
          id INTEGER PRIMARY KEY,
          target_type TEXT NOT NULL,
          target_id INTEGER NOT NULL,
          action TEXT NOT NULL CHECK (action IN ('draft','edit','split','merge','approve','reject','retract','link','watch_curate')),
          actor_type TEXT NOT NULL DEFAULT 'human' CHECK (actor_type IN ('human','agent','system')),
          actor_id INTEGER,
          before_json TEXT,
          after_json TEXT,
          reason TEXT NOT NULL DEFAULT '',
          created_at REAL NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_content_revisions_target ON content_revisions (target_type, target_id, created_at DESC);
        """
    for stmt in ddl.split(";"):
        cleaned = stmt.strip()
        if cleaned:
            con.execute(cleaned)
    event_cols = {r["name"] for r in con.execute("PRAGMA table_info(events)").fetchall()}
    if "world_event_id" not in event_cols:
        con.execute("ALTER TABLE events ADD COLUMN world_event_id INTEGER REFERENCES world_events(id)")
    market_cols = {r["name"] for r in con.execute("PRAGMA table_info(markets)").fetchall()}
    if "world_event_id" not in market_cols:
        con.execute("ALTER TABLE markets ADD COLUMN world_event_id INTEGER REFERENCES world_events(id)")

    from . import discovery_entities
    discovery_entities.seed_initial_entities(con)


@migration(36, "discovery-fts5-search")
def m036_discovery_fts5_search(con):
    """Add SQLite FTS5 full-text search virtual tables and sync triggers for Discovery."""
    statements = [
        # Story clusters FTS5 index (EN/FR/RW titles, summaries, category)
        """
        CREATE VIRTUAL TABLE IF NOT EXISTS story_clusters_fts USING fts5(
          title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, category,
          content='story_clusters', content_rowid='id',
          tokenize='unicode61 remove_diacritics 2'
        )
        """,
        """
        CREATE TRIGGER IF NOT EXISTS trg_story_clusters_fts_ai AFTER INSERT ON story_clusters BEGIN
          INSERT INTO story_clusters_fts(rowid, title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, category)
          VALUES (new.id, new.title_en, new.title_fr, new.title_rw, new.summary_en, new.summary_fr, new.summary_rw, new.category);
        END
        """,
        """
        CREATE TRIGGER IF NOT EXISTS trg_story_clusters_fts_ad AFTER DELETE ON story_clusters BEGIN
          INSERT INTO story_clusters_fts(story_clusters_fts, rowid, title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, category)
          VALUES ('delete', old.id, old.title_en, old.title_fr, old.title_rw, old.summary_en, old.summary_fr, old.summary_rw, old.category);
        END
        """,
        """
        CREATE TRIGGER IF NOT EXISTS trg_story_clusters_fts_au AFTER UPDATE OF title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, category ON story_clusters BEGIN
          INSERT INTO story_clusters_fts(story_clusters_fts, rowid, title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, category)
          VALUES ('delete', old.id, old.title_en, old.title_fr, old.title_rw, old.summary_en, old.summary_fr, old.summary_rw, old.category);
          INSERT INTO story_clusters_fts(rowid, title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, category)
          VALUES (new.id, new.title_en, new.title_fr, new.title_rw, new.summary_en, new.summary_fr, new.summary_rw, new.category);
        END
        """,
        # Content items FTS5 index (title, excerpt, publisher, attribution)
        """
        CREATE VIRTUAL TABLE IF NOT EXISTS content_items_fts USING fts5(
          title, excerpt, publisher_name, attribution_text,
          content='content_items', content_rowid='id',
          tokenize='unicode61 remove_diacritics 2'
        )
        """,
        """
        CREATE TRIGGER IF NOT EXISTS trg_content_items_fts_ai AFTER INSERT ON content_items BEGIN
          INSERT INTO content_items_fts(rowid, title, excerpt, publisher_name, attribution_text)
          VALUES (new.id, new.title, new.excerpt, new.publisher_name, new.attribution_text);
        END
        """,
        """
        CREATE TRIGGER IF NOT EXISTS trg_content_items_fts_ad AFTER DELETE ON content_items BEGIN
          INSERT INTO content_items_fts(content_items_fts, rowid, title, excerpt, publisher_name, attribution_text)
          VALUES ('delete', old.id, old.title, old.excerpt, old.publisher_name, old.attribution_text);
        END
        """,
        """
        CREATE TRIGGER IF NOT EXISTS trg_content_items_fts_au AFTER UPDATE OF title, excerpt, publisher_name, attribution_text ON content_items BEGIN
          INSERT INTO content_items_fts(content_items_fts, rowid, title, excerpt, publisher_name, attribution_text)
          VALUES ('delete', old.id, old.title, old.excerpt, old.publisher_name, old.attribution_text);
          INSERT INTO content_items_fts(rowid, title, excerpt, publisher_name, attribution_text)
          VALUES (new.id, new.title, new.excerpt, new.publisher_name, new.attribution_text);
        END
        """,
        # Entities FTS5 index (EN/FR/RW names, slug, category)
        """
        CREATE VIRTUAL TABLE IF NOT EXISTS entities_fts USING fts5(
          name_en, name_fr, name_rw, slug, category,
          content='entities', content_rowid='id',
          tokenize='unicode61 remove_diacritics 2'
        )
        """,
        """
        CREATE TRIGGER IF NOT EXISTS trg_entities_fts_ai AFTER INSERT ON entities BEGIN
          INSERT INTO entities_fts(rowid, name_en, name_fr, name_rw, slug, category)
          VALUES (new.id, new.name_en, new.name_fr, new.name_rw, new.slug, new.category);
        END
        """,
        """
        CREATE TRIGGER IF NOT EXISTS trg_entities_fts_ad AFTER DELETE ON entities BEGIN
          INSERT INTO entities_fts(entities_fts, rowid, name_en, name_fr, name_rw, slug, category)
          VALUES ('delete', old.id, old.name_en, old.name_fr, old.name_rw, old.slug, old.category);
        END
        """,
        """
        CREATE TRIGGER IF NOT EXISTS trg_entities_fts_au AFTER UPDATE OF name_en, name_fr, name_rw, slug, category ON entities BEGIN
          INSERT INTO entities_fts(entities_fts, rowid, name_en, name_fr, name_rw, slug, category)
          VALUES ('delete', old.id, old.name_en, old.name_fr, old.name_rw, old.slug, old.category);
          INSERT INTO entities_fts(rowid, name_en, name_fr, name_rw, slug, category)
          VALUES (new.id, new.name_en, new.name_fr, new.name_rw, new.slug, new.category);
        END
        """,
        # Initial rebuild so pre-existing rows are indexed immediately
        "INSERT INTO story_clusters_fts(story_clusters_fts) VALUES('rebuild')",
        "INSERT INTO content_items_fts(content_items_fts) VALUES('rebuild')",
        "INSERT INTO entities_fts(entities_fts) VALUES('rebuild')",
    ]
    for stmt in statements:
        con.execute(stmt.strip())


@migration(37, "ai-usage-ledger-llm-providers")
def m037_ai_usage_ledger_llm_providers(con):
    """Expand ai_usage_ledger.service CHECK constraint to support nvidia and openai_compatible."""
    con.execute("PRAGMA foreign_keys = OFF")
    con.execute(
        """
        CREATE TABLE ai_usage_ledger_new (
          id INTEGER PRIMARY KEY,
          service TEXT NOT NULL CHECK (service IN ('gemini','openai','anthropic','nvidia','openai_compatible','x_api')),
          model_or_endpoint TEXT NOT NULL,
          input_tokens_or_units INTEGER NOT NULL DEFAULT 0,
          output_tokens INTEGER NOT NULL DEFAULT 0,
          estimated_usd REAL NOT NULL DEFAULT 0.0,
          job_id INTEGER REFERENCES agent_jobs(id),
          created_at REAL NOT NULL
        )
        """
    )
    con.execute(
        """
        INSERT INTO ai_usage_ledger_new
          (id, service, model_or_endpoint, input_tokens_or_units, output_tokens, estimated_usd, job_id, created_at)
        SELECT
          id, service, model_or_endpoint, input_tokens_or_units, output_tokens, estimated_usd, job_id, created_at
        FROM ai_usage_ledger
        """
    )
    con.execute("DROP TABLE ai_usage_ledger")
    con.execute("ALTER TABLE ai_usage_ledger_new RENAME TO ai_usage_ledger")
    con.execute("CREATE INDEX IF NOT EXISTS ix_ai_usage_created ON ai_usage_ledger (service, created_at DESC)")
    con.execute("PRAGMA foreign_keys = ON")


@migration(38, "discovery-today-engagement")
def m038_discovery_today_engagement(con):
    """Add story likes/saves, cluster comments/reports, embeddable flag, and category_lock."""
    from . import discovery_text

    sc_cols = {r[1] for r in con.execute("PRAGMA table_info(story_clusters)").fetchall()}
    if "category_lock" not in sc_cols:
        con.execute(
            "ALTER TABLE story_clusters ADD COLUMN category_lock INTEGER NOT NULL DEFAULT 0 "
            "CHECK (category_lock IN (0,1))"
        )

    ci_cols = {r[1] for r in con.execute("PRAGMA table_info(content_items)").fetchall()}
    if "embeddable" not in ci_cols:
        con.execute(
            "ALTER TABLE content_items ADD COLUMN embeddable INTEGER NOT NULL DEFAULT 1 "
            "CHECK (embeddable IN (0,1))"
        )

    con.execute("PRAGMA foreign_keys = OFF")

    # Rebuild social_posts so target_type allows 'cluster' (preserving all rows and indexes)
    con.execute(
        """
        CREATE TABLE social_posts_new (
          id INTEGER PRIMARY KEY,
          target_type TEXT NOT NULL DEFAULT 'market' CHECK (target_type IN ('market','event','nba_game','global','cluster')),
          target_id TEXT NOT NULL,
          parent_id INTEGER,
          author_id INTEGER NOT NULL,
          body TEXT NOT NULL DEFAULT '',
          gif_url TEXT,
          gif_title TEXT,
          position_json TEXT,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','hidden')),
          hidden_reason TEXT,
          hidden_by INTEGER,
          hidden_at REAL,
          created REAL NOT NULL,
          FOREIGN KEY(parent_id) REFERENCES social_posts(id),
          FOREIGN KEY(author_id) REFERENCES users(id)
        )
        """
    )
    con.execute(
        """
        INSERT INTO social_posts_new
          (id, target_type, target_id, parent_id, author_id, body, gif_url, gif_title,
           position_json, status, hidden_reason, hidden_by, hidden_at, created)
        SELECT
          id, target_type, target_id, parent_id, author_id, body, gif_url, gif_title,
          position_json, status, hidden_reason, hidden_by, hidden_at, created
        FROM social_posts
        """
    )
    con.execute("DROP TABLE social_posts")
    con.execute("ALTER TABLE social_posts_new RENAME TO social_posts")
    con.execute("CREATE INDEX IF NOT EXISTS ix_social_posts_target ON social_posts (target_type, target_id, status, created)")
    con.execute("CREATE INDEX IF NOT EXISTS ix_social_posts_parent ON social_posts (parent_id, status, created)")
    con.execute("CREATE INDEX IF NOT EXISTS ix_social_posts_author ON social_posts (author_id, status, created)")

    # Rebuild social_reports to support reporting either social posts or story clusters
    con.execute(
        """
        CREATE TABLE social_reports_new (
          id INTEGER PRIMARY KEY,
          post_id INTEGER,
          target_type TEXT NOT NULL DEFAULT 'post' CHECK (target_type IN ('post','cluster')),
          cluster_id INTEGER,
          reporter_id INTEGER NOT NULL,
          reason TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
          resolved_by INTEGER,
          resolved_at REAL,
          note TEXT,
          created REAL NOT NULL,
          FOREIGN KEY(post_id) REFERENCES social_posts(id),
          FOREIGN KEY(cluster_id) REFERENCES story_clusters(id),
          FOREIGN KEY(reporter_id) REFERENCES users(id)
        )
        """
    )
    con.execute(
        """
        INSERT INTO social_reports_new
          (id, post_id, target_type, cluster_id, reporter_id, reason, status, resolved_by, resolved_at, note, created)
        SELECT
          id, post_id, 'post', NULL, reporter_id, reason, status, resolved_by, resolved_at, note, created
        FROM social_reports
        """
    )
    con.execute("DROP TABLE social_reports")
    con.execute("ALTER TABLE social_reports_new RENAME TO social_reports")
    con.execute("CREATE INDEX IF NOT EXISTS ix_social_reports_status ON social_reports (status, created)")
    con.execute("CREATE INDEX IF NOT EXISTS ix_social_reports_cluster ON social_reports (cluster_id, status, created)")

    con.execute(
        """
        CREATE TABLE IF NOT EXISTS social_story_likes (
          cluster_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          created REAL NOT NULL,
          PRIMARY KEY (cluster_id, user_id),
          FOREIGN KEY(cluster_id) REFERENCES story_clusters(id),
          FOREIGN KEY(user_id) REFERENCES users(id)
        )
        """
    )
    con.execute("CREATE INDEX IF NOT EXISTS ix_social_story_likes_user ON social_story_likes (user_id, created DESC)")

    con.execute(
        """
        CREATE TABLE IF NOT EXISTS social_story_saves (
          cluster_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          created REAL NOT NULL,
          PRIMARY KEY (cluster_id, user_id),
          FOREIGN KEY(cluster_id) REFERENCES story_clusters(id),
          FOREIGN KEY(user_id) REFERENCES users(id)
        )
        """
    )
    con.execute("CREATE INDEX IF NOT EXISTS ix_social_story_saves_user ON social_story_saves (user_id, created DESC)")

    con.execute("PRAGMA foreign_keys = ON")

    # Non-destructive category check on existing unlocked clusters so obvious misclassifications
    # (e.g. dating/love video tagged Economy) move cleanly to their inferred topic or 'Uncategorised'.
    rows = con.execute(
        "SELECT id, category, title_en, summary_en, category_lock FROM story_clusters "
        "WHERE merged_into_cluster_id IS NULL"
    ).fetchall()
    for r in rows:
        if int(r["category_lock"] or 0) == 1:
            continue
        inferred = discovery_text.infer_category(r["title_en"], r["summary_en"], default_category="")
        curr = (r["category"] or "").strip()
        if inferred != curr and (inferred == "Uncategorised" or curr not in discovery_text.ALLOWED_CATEGORIES):
            con.execute(
                "UPDATE story_clusters SET category=? WHERE id=?",
                (inferred, int(r["id"])),
            )


@migration(39, "source-lifecycle-and-withdrawal")
def m039_source_lifecycle_and_withdrawal(con):
    """Add source archive columns, item withdrawal columns, and backfill Discovery poll jobs."""
    import os

    _add_missing_columns(con, "data_sources", {
        "archived": "INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))",
        "archived_at": "REAL",
    })
    _add_missing_columns(con, "content_items", {
        "withdrawn": "INTEGER NOT NULL DEFAULT 0 CHECK (withdrawn IN (0,1))",
        "withdrawn_at": "REAL",
    })
    con.execute("CREATE INDEX IF NOT EXISTS ix_data_sources_archived ON data_sources (archived, enabled)")
    con.execute("CREATE INDEX IF NOT EXISTS ix_content_items_withdrawn ON content_items (withdrawn, cluster_id)")

    # Best-effort backfill of missing `discovery_poll` jobs on upgrade for all enabled Discovery sources
    now = time.time()
    candidate_keys = [
        (os.getenv("CONNECTOR_SECRET_KEY") or "").strip(),
        "dev-only-connector-key",
        "dev-only-connector-secret-change-in-prod",
    ]
    rows = con.execute(
        "SELECT id, source_key, enabled, archived, config_encrypted FROM data_sources "
        "WHERE enabled=1 AND COALESCE(archived, 0)=0"
    ).fetchall()
    for row in rows:
        sk = str(row["source_key"] or "")
        if not (
            sk == "rss_atom"
            or sk.startswith("rss_atom_")
            or sk == "youtube_data_api"
            or sk.startswith("youtube_data_api_")
            or sk == "x_api"
            or sk.startswith("x_api_")
        ):
            continue
        cfg = {}
        raw_enc = (row["config_encrypted"] or "").strip()
        if raw_enc and raw_enc != "{}":
            from . import connectors
            for key in candidate_keys:
                if not key:
                    continue
                try:
                    cfg = connectors.decrypt_config(raw_enc, key)
                    break
                except Exception:
                    continue
        try:
            poll_secs = int(cfg.get("poll_interval_seconds") or 0)
        except (TypeError, ValueError):
            poll_secs = 0
        if poll_secs <= 0:
            # Default RSS/YouTube/X sources without explicit pause to 1800s so polling runs
            poll_secs = 1800
        elif poll_secs < 300:
            poll_secs = 300

        job = con.execute(
            "SELECT id, schedule_seconds FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll'",
            (int(row["id"]),),
        ).fetchone()
        if not job:
            con.execute(
                "INSERT INTO sync_jobs (source_id, job_type, schedule_seconds, next_run) "
                "VALUES (?, 'discovery_poll', ?, ?)",
                (int(row["id"]), poll_secs, now),
            )
        elif int(job["schedule_seconds"] or 0) <= 0:
            con.execute(
                "UPDATE sync_jobs SET schedule_seconds=?, next_run=MIN(next_run, ?) WHERE id=?",
                (poll_secs, now, int(job["id"])),
            )


@migration(40, "stage2-secondary-indexes")
def m040_stage2_secondary_indexes(con):
    con.execute(
        "CREATE INDEX IF NOT EXISTS ix_sync_jobs_schedule "
        "ON sync_jobs (source_id, job_type, next_run)"
    )
    con.execute(
        "CREATE INDEX IF NOT EXISTS ix_sessions_user_exp "
        "ON sessions (user_id, expires)"
    )
    con.execute(
        "CREATE INDEX IF NOT EXISTS ix_positions_market "
        "ON positions (market_id)"
    )


@migration(41, "discovery-source-logos")
def m041_discovery_source_logos(con):
    _add_missing_columns(con, "data_sources", {
        "logo_url": "TEXT",
    })


@migration(42, "unified-outbox-events")
def m042_unified_outbox_events(con):
    con.execute(
        """
        CREATE TABLE IF NOT EXISTS outbox_events (
          id INTEGER PRIMARY KEY,
          event_id TEXT UNIQUE NOT NULL,
          event_type TEXT NOT NULL,
          aggregate_type TEXT NOT NULL,
          aggregate_id TEXT NOT NULL,
          payload_json TEXT NOT NULL DEFAULT '{}',
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','dispatched','failed')),
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 8,
          lease_owner TEXT,
          lease_until REAL,
          next_attempt_at REAL NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at REAL NOT NULL,
          dispatched_at REAL
        )
        """
    )
    con.execute(
        "CREATE INDEX IF NOT EXISTS ix_outbox_events_due "
        "ON outbox_events (status, next_attempt_at, lease_until)"
    )
    con.execute(
        "CREATE INDEX IF NOT EXISTS ix_outbox_events_agg "
        "ON outbox_events (aggregate_type, aggregate_id, created_at DESC)"
    )


def ensure_schema(db_path: str):
    from . import db_core as db

    con = db.connect(db_path)
    try:
        run(con)
        with db.tx(con):
            canonical_wording_and_rules_backfill(con)
    finally:
        con.close()


def run(con):
    con.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations "
        "(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at REAL NOT NULL)")
    applied = {
        row["version"] for row in con.execute(
            "SELECT version FROM schema_migrations").fetchall()
    }
    ran_any = False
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
            ran_any = True
    if ran_any:
        per_con = getattr(con, "_table_cols_cache", None)
        if isinstance(per_con, dict):
            per_con.clear()
        from . import db_core
        db_core.clear_table_columns_cache(getattr(con, "_db_path", None))

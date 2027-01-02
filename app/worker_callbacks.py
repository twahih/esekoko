"""Shared lifecycle, NBA game-state, and data-source callbacks for API lifespan and standalone workers.

Extracted out of `app/main.py` to break the `main <-> worker` import cycle and
route all worker database connections through `db_core.open_connection(settings)`.
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import os
import time

from . import connectors, db_core as db, engine, lifecycle
from .config import Settings
from .sources import rss_atom, runner, sportscore, x_api, youtube_api


def _game_timestamp(raw):
    if raw is None:
        return None
    try:
        return float(raw)
    except (TypeError, ValueError):
        try:
            parsed = dt.datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        except ValueError:
            return None
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.timestamp()


def _upsert_sportscore_game(
    con,
    *,
    competition_slug: str,
    record: dict,
    now: float,
    keep_live_minute_if_missing: bool = False,
    protect_live_from_upcoming: bool = False,
) -> tuple[int, bool, bool]:
    """Insert or diff-update a SportScore game row. Returns `(game_id, row_changed, score_changed)`."""
    provider_ref = str(record["provider_ref"])
    existing = con.execute(
        "SELECT * FROM games WHERE sport='basketball' AND league=? AND provider_ref=?",
        (competition_slug, provider_ref),
    ).fetchone()
    periods_json = (
        json.dumps(record["periods"], separators=(",", ":"))
        if record.get("periods") is not None else None
    )
    live_min = (
        str(record["live_minute"])
        if record.get("live_minute") is not None else None
    )
    desired_freshness = "final" if record["status"] in ("finished", "final", "ft") else "fresh"

    if existing:
        if (
            protect_live_from_upcoming
            and existing["status"] == "live"
            and record["status"] in ("upcoming", "scheduled")
        ):
            return int(existing["id"]), False, False

        next_start = record["start_time"] if record.get("start_time") is not None else existing["start_time"]
        next_live_min = (
            live_min if (not keep_live_minute_if_missing or live_min is not None) else existing["live_minute"]
        )
        next_periods = periods_json if periods_json is not None else existing["periods_json"]
        score_changed = (
            str(existing["home_score"]) != str(record["home_score"])
            or str(existing["away_score"]) != str(record["away_score"])
        )
        row_changed = any((
            score_changed,
            existing["status"] != record["status"],
            existing["status_text"] != record["status_text"],
            existing["start_time"] != next_start,
            existing["home_team_name"] != record["home"],
            existing["away_team_name"] != record["away"],
            existing["live_minute"] != next_live_min,
            existing["periods_json"] != next_periods,
            existing["source_key"] != "sportscore",
            existing["freshness"] != desired_freshness,
        ))
        if row_changed:
            con.execute(
                "UPDATE games SET status=?,status_text=?,home_score=?,away_score=?,"
                "start_time=?,home_team_name=?,away_team_name=?,live_minute=?,"
                "periods_json=?,source_key='sportscore',last_updated=?,freshness=?,updated=? WHERE id=?",
                (
                    record["status"],
                    record["status_text"],
                    record["home_score"],
                    record["away_score"],
                    next_start,
                    record["home"],
                    record["away"],
                    next_live_min,
                    next_periods,
                    now,
                    desired_freshness,
                    now,
                    existing["id"],
                ),
            )
        elif record["status"] == "live" and (now - float(existing["last_updated"] or 0.0)) >= 20.0:
            # Keep active live games fresh across long timeouts so quoting doesn't stall after 45s.
            con.execute(
                "UPDATE games SET last_updated=?,updated=? WHERE id=?",
                (now, now, existing["id"]),
            )
        return int(existing["id"]), row_changed, score_changed

    game_id = con.execute(
        "INSERT INTO games "
        "(sport,league,provider_ref,status,status_text,home_score,away_score,"
        "start_time,home_team_name,away_team_name,live_minute,periods_json,"
        "source_key,last_updated,freshness,updated) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            "basketball",
            competition_slug,
            provider_ref,
            record["status"],
            record["status_text"],
            record["home_score"],
            record["away_score"],
            record["start_time"],
            record["home"],
            record["away"],
            live_min,
            periods_json,
            "sportscore",
            now,
            desired_freshness,
            now,
        ),
    ).lastrowid
    return int(game_id), True, True


def _build_worker_helpers(s: Settings) -> dict:
    """Build lifecycle/NBA/data-source worker callbacks shared by embedded and standalone workers."""

    def _close_or_pause_single_game_market(con, pair, game_id, now):
        if pair["void_due"]:
            con.execute(
                "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                (pair["id"],))
            lifecycle.transition(
                con, pair["id"], pair["status"], "closed",
                "nba-market-void-deadline-reached",
                details={"game_id": game_id, "closed_at": now})
            return
        if pair["status"] == "draft":
            return
        latest_halt = con.execute(
            "SELECT action FROM market_audit WHERE market_id=? "
            "AND action IN ('nba-game-halted','nba-game-reopened') "
            "ORDER BY id DESC LIMIT 1", (pair["id"],)).fetchone()
        provider_halted = engine.nba_game_halted(
            pair["game_status"], pair["status_text"])
        if provider_halted and (not latest_halt or latest_halt["action"] != "nba-game-halted"):
            lifecycle.audit(
                con, pair["id"], "nba-game-halted", pair["status"], pair["status"],
                details={"game_id": game_id, "status": pair["game_status"],
                         "status_text": pair["status_text"], "at": now})
            latest_halt = {"action": "nba-game-halted"}
        admin_reopen_required = bool(
            latest_halt and latest_halt["action"] == "nba-game-halted")
        if pair["closes_at"] <= now and not provider_halted and not admin_reopen_required:
            con.execute(
                "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                (pair["id"],))
            lifecycle.transition(
                con, pair["id"], pair["status"], "closed", "nba-market-expired",
                details={"game_id": game_id, "closed_at": now})
            return
        game_allowed = engine.nba_game_quote_allowed(con, pair["id"], now)
        desired = "open" if game_allowed and not admin_reopen_required else "paused"
        if pair["status"] != desired:
            if desired == "paused":
                con.execute(
                    "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                    (pair["id"],))
            lifecycle.transition(
                con, pair["id"], pair["status"], desired,
                "nba-live-trading-resumed" if desired == "open"
                else "nba-live-trading-paused",
                details={"game_id": game_id, "status_text": pair["status_text"],
                         "live_minute": pair["live_minute"], "at": now})
            if desired == "open":
                engine.refresh_liquidity(con, pair["id"], s.fee_per_contract)

    def close_or_pause_game_market(con, game_id, now=None):
        now = time.time() if now is None else now
        pairs = con.execute(
            "SELECT m.*,g.status AS game_status,g.status_text,g.live_minute,g.last_updated "
            "FROM market_links ml JOIN markets m ON m.id=ml.market_id "
            "JOIN games g ON g.id=ml.entity_id "
            "WHERE ml.entity_type='game' AND ml.entity_id=? ORDER BY ml.id",
            (game_id,)).fetchall()
        for pair in pairs:
            if pair["status"] not in ("open", "paused", "scheduled"):
                continue
            if pair["game_status"] in ("finished", "final", "ft"):
                con.execute(
                    "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                    (pair["id"],))
                lifecycle.transition(
                    con, pair["id"], pair["status"], "closed",
                    "nba-game-final",
                    details={"game_id": game_id, "closed_at": now})
                continue
            _close_or_pause_single_game_market(con, pair, game_id, now)

    def sync_nba_games(con):
        for game in con.execute(
                "SELECT id FROM games WHERE sport='basketball' "
                "AND league='national-basketball-association'").fetchall():
            close_or_pause_game_market(con, game["id"])

    def process_data_source_jobs_with_connection(con):
        now = time.time()
        if x_api.has_bearer_token():
            del_interval = max(
                300,
                int(getattr(s, "x_delete_sync_interval_seconds", x_api.DEFAULT_DELETE_SYNC_INTERVAL_SECONDS)),
            )
            last_del = con.execute(
                "SELECT updated_at FROM agent_jobs WHERE job_type='x_sync_deletes' "
                "ORDER BY id DESC LIMIT 1"
            ).fetchone()
            if not last_del or (now - float(last_del["updated_at"] or 0.0)) >= del_interval:
                lease_owner = f"worker-{os.getpid()}"
                try:
                    acquired = db.tx_retry(
                        con,
                        lambda c: runner.acquire_job_lease(
                            c, "x_sync_deletes", lease_owner, ttl_seconds=120.0, now=now
                        ),
                    )
                    if acquired:
                        try:
                            # Network call runs strictly outside any DB write transaction
                            x_api.sync_deletions(
                                con,
                                budget_usd=float(getattr(s, "x_monthly_budget_usd", x_api.get_monthly_budget_usd())),
                                now=now,
                            )
                        finally:
                            db.tx_retry(
                                con,
                                lambda c: runner.release_job_lease(c, "x_sync_deletes", lease_owner),
                            )
                except Exception as exc:
                    logging.getLogger("esekoko.sources").warning("X delete sync skipped: %s", exc)
        for source in con.execute(
                "SELECT * FROM data_sources WHERE enabled=1 AND COALESCE(archived, 0)=0").fetchall():
            skey = str(source["source_key"] or "")
            if skey.startswith("x_api"):
                try:
                    cfg = connectors.decrypt_config(
                        source["config_encrypted"], s.connector_secret_key)
                except Exception:
                    cfg = {}
                raw_poll = cfg.get("poll_interval_seconds")
                if raw_poll is None:
                    poll_secs = int(getattr(s, "x_poll_interval_seconds", x_api.DEFAULT_POLL_INTERVAL_SECONDS))
                else:
                    poll_secs = x_api._normalize_poll_interval(raw_poll)
                if poll_secs > 0:
                    job = con.execute(
                        "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll' "
                        "ORDER BY next_run LIMIT 1",
                        (source["id"],),
                    ).fetchone()
                    if not job:
                        with db.tx(con):
                            con.execute(
                                "INSERT INTO sync_jobs "
                                "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                                "VALUES (?,?,?,?,NULL,NULL)",
                                (source["id"], "discovery_poll", poll_secs, now),
                            )
                        job = con.execute(
                            "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll' "
                            "ORDER BY next_run LIMIT 1",
                            (source["id"],),
                        ).fetchone()
                    if job:
                        runner.run_source_job(
                            con,
                            source,
                            job,
                            handler=lambda c, sr, jr, cf: x_api.run_scheduled_poll(
                                c,
                                sr,
                                jr,
                                cf,
                                secret_key=s.connector_secret_key,
                                bearer_token=str(cf.get("bearer_token") or "").strip(),
                                budget_usd=float(getattr(s, "x_monthly_budget_usd", x_api.get_monthly_budget_usd())),
                            ),
                            secret_key=s.connector_secret_key,
                            owner=f"worker-{os.getpid()}",
                            now=now,
                        )
                continue
            if skey.startswith("youtube_data_api") or skey.startswith("rss_atom"):
                try:
                    cfg = connectors.decrypt_config(
                        source["config_encrypted"], s.connector_secret_key)
                except Exception:
                    cfg = {}
                feed_kind = str(cfg.get("feed_kind") or "")
                is_yt_api = skey.startswith("youtube_data_api") or feed_kind == "youtube_api"
                raw_poll = cfg.get("poll_interval_seconds")
                if is_yt_api:
                    poll_secs = youtube_api._normalize_poll_interval(
                        raw_poll, youtube_api.DEFAULT_POLL_INTERVAL_SECONDS
                    )
                else:
                    poll_secs = rss_atom._normalize_poll_interval(
                        raw_poll, rss_atom.DEFAULT_POLL_INTERVAL_SECONDS
                    )
                if poll_secs > 0:
                    job = con.execute(
                        "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll' "
                        "ORDER BY next_run LIMIT 1",
                        (source["id"],),
                    ).fetchone()
                    if not job:
                        with db.tx(con):
                            con.execute(
                                "INSERT INTO sync_jobs "
                                "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                                "VALUES (?,?,?,?,NULL,NULL)",
                                (source["id"], "discovery_poll", poll_secs, now),
                            )
                        job = con.execute(
                            "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll' "
                            "ORDER BY next_run LIMIT 1",
                            (source["id"],),
                        ).fetchone()
                    if job:
                        if is_yt_api:
                            runner.run_source_job(
                                con,
                                source,
                                job,
                                handler=lambda c, sr, jr, cf: youtube_api.run_scheduled_poll(
                                    c,
                                    sr,
                                    jr,
                                    cf,
                                    secret_key=s.connector_secret_key,
                                    api_key=(str(cf.get("api_key") or "").strip() or None),
                                ),
                                secret_key=s.connector_secret_key,
                                owner=f"worker-{os.getpid()}",
                                now=now,
                            )
                        else:
                            runner.run_source_job(
                                con,
                                source,
                                job,
                                handler=lambda c, sr, jr, cf: rss_atom.run_scheduled_poll(
                                    c,
                                    sr,
                                    jr,
                                    cf,
                                    secret_key=s.connector_secret_key,
                                ),
                                secret_key=s.connector_secret_key,
                                owner=f"worker-{os.getpid()}",
                                now=now,
                            )
                continue
            if skey != "sportscore":
                continue
            for job_type, schedule_seconds in (("live", 900), ("full", 21600)):
                exists = con.execute(
                    "SELECT 1 FROM sync_jobs WHERE source_id=? AND job_type=? LIMIT 1",
                    (source["id"], job_type)).fetchone()
                if not exists:
                    with db.tx(con):
                        con.execute(
                            "INSERT INTO sync_jobs "
                            "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                            "VALUES (?,?,?,?,NULL,NULL)",
                            (source["id"], job_type, schedule_seconds, now))
            owner = f"worker-{os.getpid()}"
            job = con.execute(
                "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='live' "
                "ORDER BY next_run LIMIT 1", (source["id"],)).fetchone()
            live_backoff_ok = job and (job["backoff_until"] is None or job["backoff_until"] <= now)
            if job and live_backoff_ok and job["next_run"] <= now and not (job["lease_owner"] and (job["lease_expiry"] or 0) > now):
                def _claim_live(c):
                    cur = c.execute(
                        "UPDATE sync_jobs SET lease_owner=?,lease_expiry=? "
                        "WHERE id=? AND (lease_owner IS NULL OR lease_expiry IS NULL OR lease_expiry<=? OR lease_owner=?)",
                        (owner, now + 120, job["id"], now, owner),
                    )
                    return cur.rowcount == 1
                if db.tx_retry(con, _claim_live):
                    started = time.time()
                    actual_requests = 0
                    try:
                        today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
                        used = source["requests_used_today"] if source["request_day"] == today else 0
                        if used + 1 > source["request_limit"]:
                            def _live_budget(c):
                                c.execute(
                                    "UPDATE data_sources SET health='paused',last_error=?,updated=? WHERE id=?",
                                    ("Request budget exhausted", time.time(), source["id"]))
                                c.execute(
                                    "UPDATE sync_jobs SET schedule_seconds=?,next_run=?,"
                                    "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                                    (900, time.time() + 900, job["id"]))
                                c.execute(
                                    "INSERT INTO sync_runs "
                                    "(source_id,job_type,started,ended,outcome,http_status,"
                                    "requests_used,error) "
                                    "VALUES (?,?,?,?,?,?,?,?)",
                                    (source["id"], "scheduled-live", started, time.time(),
                                     "budget_exhausted", 429, 0, "Request budget exhausted"))
                            db.tx_retry(con, _live_budget)
                        else:
                            sportscore.LAST_REQUEST_ATTEMPTS = 0
                            payload = sportscore.live()
                            actual_requests = max(
                                1, int(getattr(sportscore, "LAST_REQUEST_ATTEMPTS", 1)))
                            records = [
                                r for r in sportscore.normalize_matches(payload)
                                if r.get("competition_slug") == "national-basketball-association"
                            ]
                            stale_cutoff = now - 6 * 3600
                            has_active_live = any(
                                r["status"] == "live"
                                and ((_game_timestamp(r.get("start_time")) is None)
                                     or (_game_timestamp(r.get("start_time")) >= stale_cutoff))
                                for r in records
                            )
                            interval = 20 if has_active_live else 900
                            with db.tx(con):
                                con.execute(
                                    "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
                                    "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                                    (time.time(), used + actual_requests, today, time.time(), source["id"]))
                                records_changed = 0
                                for r in records:
                                    updated_at = time.time()
                                    game_id, row_changed, score_changed = _upsert_sportscore_game(
                                        con,
                                        competition_slug="national-basketball-association",
                                        record=r,
                                        now=updated_at,
                                    )
                                    if row_changed:
                                        records_changed += 1
                                    linked_m = con.execute(
                                        "SELECT market_id FROM market_links WHERE entity_type='game' AND entity_id=? ORDER BY id LIMIT 1",
                                        (game_id,),
                                    ).fetchone()
                                    market_id = linked_m["market_id"] if linked_m else None
                                    if r["status"] in ("finished", "final", "ft"):
                                        close_or_pause_game_market(con, game_id, updated_at)
                                    elif market_id and score_changed:
                                        engine.refresh_liquidity(con, market_id, s.fee_per_contract)
                                con.execute(
                                    "UPDATE sync_jobs SET schedule_seconds=?,next_run=?,backoff_until=NULL,"
                                    "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                                    (interval, time.time() + interval, job["id"]))
                                con.execute(
                                    "INSERT INTO sync_runs "
                                    "(source_id,job_type,started,ended,outcome,http_status,"
                                    "requests_used,records_changed) "
                                    "VALUES (?,?,?,?,?,?,?,?)",
                                    (source["id"], "scheduled-live", started, time.time(),
                                     "success", 200, actual_requests, records_changed))
                    except Exception as exc:
                        actual_requests = max(
                            actual_requests,
                            int(getattr(sportscore, "LAST_REQUEST_ATTEMPTS", 0)))
                        err_ts = time.time()
                        today_err = dt.datetime.fromtimestamp(err_ts, tz=dt.timezone.utc).strftime("%Y-%m-%d")
                        used_err = source["requests_used_today"] if source["request_day"] == today_err else 0
                        try:
                            prior_live_errs = con.execute(
                                "SELECT COUNT(*) FROM sync_runs WHERE source_id=? AND job_type='scheduled-live' "
                                "AND outcome='error' AND id>COALESCE((SELECT MAX(id) FROM sync_runs "
                                "WHERE source_id=? AND job_type='scheduled-live' AND outcome='success'), 0)",
                                (source["id"], source["id"]),
                            ).fetchone()[0]
                        except Exception:
                            prior_live_errs = 0
                        backoff_secs = runner.compute_backoff_seconds(900, int(prior_live_errs or 0) + 1)
                        backoff_until = err_ts + backoff_secs
                        def _live_err(c):
                            c.execute(
                                "UPDATE data_sources SET health='error',last_error=?,"
                                "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                                (str(exc)[:500], used_err + actual_requests, today_err, err_ts, source["id"]))
                            c.execute(
                                "UPDATE sync_jobs SET next_run=?,backoff_until=?,lease_owner=NULL,"
                                "lease_expiry=NULL,schedule_seconds=? WHERE id=?",
                                (backoff_until, backoff_until, 900, job["id"]))
                            c.execute(
                                "INSERT INTO sync_runs "
                                "(source_id,job_type,started,ended,outcome,http_status,"
                                "requests_used,error) "
                                "VALUES (?,?,?,?,?,?,?,?)",
                                (source["id"], "scheduled-live", started, err_ts,
                                 "error", None, actual_requests, str(exc)[:500]))
                        db.tx_retry(con, _live_err)

            full_job = con.execute(
                "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='full' "
                "ORDER BY next_run LIMIT 1", (source["id"],)).fetchone()
            full_backoff_ok = full_job and (full_job["backoff_until"] is None or full_job["backoff_until"] <= now)
            if full_job and full_backoff_ok and full_job["next_run"] <= now:
                if not (full_job["lease_owner"] and (full_job["lease_expiry"] or 0) > now):
                    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
                    source_budget = con.execute(
                        "SELECT requests_used_today,request_day,request_limit "
                        "FROM data_sources WHERE id=?", (source["id"],)).fetchone()
                    used = (source_budget["requests_used_today"]
                            if source_budget["request_day"] == today else 0)
                    if used + 10 > source_budget["request_limit"]:
                        def _full_budget(c):
                            c.execute(
                                "UPDATE data_sources SET health='paused',last_error=?,updated=? "
                                "WHERE id=?",
                                ("Request budget cannot cover the full NBA sync",
                                 time.time(), source["id"]))
                            c.execute(
                                "UPDATE sync_jobs SET schedule_seconds=900,next_run=?,"
                                "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                                (time.time() + 900, full_job["id"]))
                            c.execute(
                                "INSERT INTO sync_runs "
                                "(source_id,job_type,started,ended,outcome,http_status,"
                                "requests_used,error) VALUES (?,?,?,?,?,?,?,?)",
                                (source["id"], "scheduled-full", now, time.time(),
                                 "budget_exhausted", 429, 0,
                                 "Request budget cannot cover the full NBA sync"))
                        db.tx_retry(con, _full_budget)
                        continue
                    def _claim_full(c):
                        cur = c.execute(
                            "UPDATE sync_jobs SET lease_owner=?,lease_expiry=? "
                            "WHERE id=? AND (lease_owner IS NULL OR lease_expiry IS NULL OR lease_expiry<=? OR lease_owner=?)",
                            (owner, now + 120, full_job["id"], now, owner),
                        )
                        return cur.rowcount == 1
                    if not db.tx_retry(con, _claim_full):
                        continue
                    started = time.time()
                    requests_used = 0
                    records_changed = 0
                    try:
                        fixture_records = []
                        for offset in range(-1, 8):
                            day_dt = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=offset)
                            day = day_dt.strftime("%Y-%m-%d")
                            day_epoch = day_dt.replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
                            sportscore.LAST_REQUEST_ATTEMPTS = 0
                            try:
                                payload = sportscore.fixtures(
                                    day, "national-basketball-association", retries=1)
                            finally:
                                requests_used += max(
                                    1, sportscore.LAST_REQUEST_ATTEMPTS)
                            for rec in sportscore.normalize_matches(payload):
                                if rec.get("start_time") is None:
                                    rec["start_time"] = day_epoch
                                fixture_records.append(rec)
                        sportscore.LAST_REQUEST_ATTEMPTS = 0
                        try:
                            standings_payload = sportscore.standings(
                                "national-basketball-association", retries=1)
                        finally:
                            requests_used += max(1, sportscore.LAST_REQUEST_ATTEMPTS)
                        with db.tx(con):
                            for record in fixture_records:
                                game_id, row_changed, _ = _upsert_sportscore_game(
                                    con,
                                    competition_slug="national-basketball-association",
                                    record=record,
                                    now=time.time(),
                                    keep_live_minute_if_missing=True,
                                    protect_live_from_upcoming=True,
                                )
                                if row_changed:
                                    records_changed += 1
                                if record["status"] in ("finished", "final", "ft"):
                                    close_or_pause_game_market(con, game_id)
                            con.execute(
                                "INSERT INTO standings (sport,league,payload,updated) "
                                "VALUES (?,?,?,?)",
                                ("basketball", "national-basketball-association",
                                 json.dumps(standings_payload, separators=(",", ":")),
                                 time.time()))
                            now_ts = time.time()
                            has_stale_in_flight = any(
                                r["status"] in ("upcoming", "scheduled", "live")
                                and (_game_timestamp(r["start_time"]) or now_ts + 1) <= now_ts - 1800
                                for r in fixture_records
                            )
                            full_interval = 900 if has_stale_in_flight else 21600
                            con.execute(
                                "UPDATE data_sources SET health='healthy',last_success=?,"
                                "last_error=NULL,requests_used_today=?,request_day=?,updated=? "
                                "WHERE id=?",
                                (now_ts, used + requests_used, today, now_ts,
                                 source["id"]))
                            con.execute(
                                "UPDATE sync_jobs SET next_run=?,schedule_seconds=?,backoff_until=NULL,"
                                "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                                (now_ts + full_interval, full_interval, full_job["id"]))
                            con.execute(
                                "INSERT INTO sync_runs "
                                "(source_id,job_type,started,ended,outcome,http_status,"
                                "requests_used,records_changed) VALUES (?,?,?,?,?,?,?,?)",
                                (source["id"], "scheduled-full", started, time.time(),
                                 "success", 200, requests_used, records_changed))
                    except Exception as exc:
                        requests_used = max(
                            requests_used,
                            int(getattr(sportscore, "LAST_REQUEST_ATTEMPTS", 0)))
                        err_ts = time.time()
                        try:
                            prior_full_errs = con.execute(
                                "SELECT COUNT(*) FROM sync_runs WHERE source_id=? AND job_type='scheduled-full' "
                                "AND outcome='error' AND id>COALESCE((SELECT MAX(id) FROM sync_runs "
                                "WHERE source_id=? AND job_type='scheduled-full' AND outcome='success'), 0)",
                                (source["id"], source["id"]),
                            ).fetchone()[0]
                        except Exception:
                            prior_full_errs = 0
                        full_backoff = runner.compute_backoff_seconds(
                            int(full_job["schedule_seconds"] or 900), int(prior_full_errs or 0) + 1
                        )
                        full_backoff_until = err_ts + full_backoff
                        def _full_err(c):
                            c.execute(
                                "UPDATE data_sources SET health='error',last_error=?,"
                                "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                                (str(exc)[:500], used + requests_used, today,
                                 err_ts, source["id"]))
                            c.execute(
                                "UPDATE sync_jobs SET next_run=?,backoff_until=?,lease_owner=NULL,"
                                "lease_expiry=NULL WHERE id=?",
                                (full_backoff_until, full_backoff_until, full_job["id"]))
                            c.execute(
                                "INSERT INTO sync_runs "
                                "(source_id,job_type,started,ended,outcome,http_status,"
                                "requests_used,error) "
                                "VALUES (?,?,?,?,?,?,?,?)",
                                (source["id"], "scheduled-full", started, err_ts,
                                 "error", None, requests_used, str(exc)[:500]))
                        db.tx_retry(con, _full_err)

        try:
            prune_meta = con.execute(
                "SELECT value FROM meta WHERE key='last_sync_run_prune'"
            ).fetchone()
            last_prune = float(prune_meta["value"]) if prune_meta else 0.0
        except Exception:
            last_prune = 0.0
        if now - last_prune >= 3600:
            def _do_prune(c):
                runner.prune_sync_runs(c, now=now)
                c.execute(
                    "INSERT INTO meta (key, value) VALUES ('last_sync_run_prune', ?) "
                    "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (str(int(now)),),
                )
            try:
                db.tx_retry(con, _do_prune)
            except Exception:
                pass

    def process_data_source_jobs(db_path_or_settings=None):
        if isinstance(db_path_or_settings, Settings):
            con = db.open_connection(db_path_or_settings)
        elif db_path_or_settings is None or str(db_path_or_settings) == str(s.db_path):
            con = db.open_connection(s)
        else:
            con = db.connect(db_path_or_settings)
        try:
            process_data_source_jobs_with_connection(con)
        finally:
            con.close()

    return {
        "close_or_pause_game_market": close_or_pause_game_market,
        "sync_nba_games": sync_nba_games,
        "process_data_source_jobs_with_connection": process_data_source_jobs_with_connection,
        "process_data_source_jobs": process_data_source_jobs,
    }


def build_worker_callbacks(settings: Settings):
    """Return `(sync_nba_games_fn, process_data_sources_fn)` for standalone `python -m app.worker`."""
    helpers = _build_worker_helpers(settings)
    return helpers["sync_nba_games"], helpers["process_data_source_jobs"]

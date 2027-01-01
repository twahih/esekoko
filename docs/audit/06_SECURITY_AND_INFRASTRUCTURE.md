# 06 — Security, Concurrency, Reliability & Infrastructure Audit

Every area is assessed on verified code paths (`app/main.py`, `app/db.py`, `app/connectors.py`, `app/payments.py`, `Dockerfile`, `docker-compose.yml`, `Caddyfile`).

---

## 1. Authentication, Authorization & Session Security

| Control | Status | Evidence | Vulnerability / Findings & Required Fix |
|---|---|---|---|
| Password Hashing | **Complete** | `app/main.py` | PBKDF2-SHA256 with random salt and `hmac.compare_digest`. Solid baseline; recommend Argon2id long-term. |
| Cookie Security & CSRF | **Complete** | `app/main.py`, `frontend/src/api/client/httpClient.ts` | `HttpOnly`, `SameSite=Strict`, configurable `COOKIE_SECURE=1` (in `docker-compose.yml`), CSRF double-submit cookie verified on all mutating `POST/PUT/PATCH/DELETE` routes when `CSRF_REQUIRED=1`. |
| Admin RBAC & TOTP 2FA | **Complete** | `app/main.py`, `tests/test_phase6.py:207` | 6 RBAC roles (`owner`, `market_creator`, `resolver`, `support`, `finance`, `read_only`). TOTP enforced across all `/api/admin/*` routes once authenticated; TOTP rotation (`replace=True`) verified; admins blocked from trading (`is_admin=1`). |
| **Session Invalidation on Password Reset** | **Broken** | `app/main.py:1692-1760` (`/api/password-reset/confirm`) | Updating `pw_hash` does **not** revoke existing rows in `sessions` for that `user_id`. Compromised sessions remain active up to 7 days. **Fix:** `DELETE FROM sessions WHERE user_id=?` inside reset confirmation transaction. |
| **Session & Order Cleanup on Admin Suspension** | **Broken** | `app/main.py:2830` (`/api/admin/users/{id}/suspend`) | Sets `excluded_until` without deleting `sessions` or cancelling open resting orders (unlike user `/api/limits/exclude`, which does cancel orders). **Fix:** Cancel all open orders via `engine.cancel()` and purge `sessions`. |
| **In-Memory Rate Limiter Behind Proxy** | **Partial / Weak** | `app/main.py:381`, `Caddyfile` | Rate limiter stores buckets in a single Python `dict` in memory (lost on restart, fails across multiple workers) and keys off `request.client.host`, which behind Caddy (`reverse_proxy app:8000`) is the Docker bridge IP `172.x.x.x`, meaning **all users share one rate-limit bucket** or bypass per-IP limits! **Fix:** Trust `X-Forwarded-For` strictly from Caddy's trusted subnet, move rate limits to Redis / SQLite token buckets when scaling. |
| Secret Encryption & Redaction | **Complete** | `app/connectors.py` | Encrypts connector secrets using `CONNECTOR_SECRET_KEY` (PBKDF2 -> Fernet/AES) and redacts keys in API responses. **Gap:** If `CONNECTOR_SECRET_KEY` rotates, there is no key-versioning/re-encryption migration script. |
| SSRF Protection (`fetch_safe`) | **Complete** (DNS-Rebinding Caveat) | `app/connectors.py` | Blocks private/loopback/link-local/reserved IPs via `socket.getaddrinfo`, enforces `http`/`https`, disables redirects. **Minor Caveat:** Standard TOCTOU DNS rebinding exists between pre-flight resolution and `httpx` socket dial unless pinned to resolved IP; keep `allow_redirects=False`. |
| **Outbound Webhook Dispatch** | **Broken** | `app/connectors.py:355-358` | Calls `fetch_safe(row["url"], headers=...)` (an **HTTP `GET`** without sending `row["payload"]`) instead of `POST` with the signed JSON body! Partners never receive webhook payloads. **Fix:** Support `method="POST", content=row["payload"]` in `fetch_safe`. |
| **SMS & Password Reset Exposure** | **Partial** | `app/sms.py`, `app/config.py` (`expose_demo_codes`) | Default `expose_demo_codes=0` safely returns `503` in prod rather than leaking codes, **but** no real SMS provider exists yet (`UnverifiedSms` raises `RuntimeError`). |
| Security Headers & CSP | **Complete** | `app/main.py` | Sets `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `X-Request-ID`. |

---

## 2. Database, Concurrency & Background Worker Reliability

### 2.1 Current SQLite Architecture & Write-Lock Contention
- **Configuration (`app/db.py`):** `journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=10000` (10s), `with db.tx(con):` issuing `BEGIN IMMEDIATE`.
- **Critical Lock Contention Bug (`app/main.py:852-876`):**
  - `lifecycle_worker` wakes every `1` second and opens a **global SQLite write transaction (`with db.tx(con):`) BEFORE running network I/O** (`connectors.process_webhook_deliveries`, `payments.reconcile`, `sportscore` HTTP fetches, `connector.run`).
  - Because `BEGIN IMMEDIATE` locks the **entire SQLite database for all writers**, every 20-second SportScore live poll or stalled webhook HTTP timeout freezes **all trading (`POST /api/orders`, `POST /api/quick-bets`, `DELETE /api/orders/{id}`), deposits, logins, and cancellations** across the platform!
- **Required Fix (Phase 1):**
  1. Never perform network I/O inside `with db.tx(con):`.
  2. Read due jobs (`SELECT ...`), release connection, execute `httpx` asynchronously (`httpx.AsyncClient` or threadpool) with strict timeouts (`3–5s`), then open a brief `<5ms` `with db.tx(con):` to commit state updates idempotently.

### 2.2 When SQLite Must Move to PostgreSQL (Explicit Thresholds)
SQLite WAL is adequate for single-node MVP/play-money (~1–5k DAU, low write concurrency), **but hits structural walls** under growth. Trigger the PostgreSQL migration (**Phase 4**) as soon as **any** threshold is reached:
1. **Multi-Process / Horizontal Scaling:** More than 1 Uvicorn worker (`--workers > 1`) or separating API and worker containers (SQLite cannot lock cleanly across containers/network volumes).
2. **Write Throughput & Tail Latency:** Sustained `> 50` matching/order-book writes per second or P99 order write latency exceeding `100 ms` due to global database write lock contention.
3. **Zero-Downtime Maintenance & Replication:** Need for streaming read replicas (analytics/Admin Ops queries isolated from live trading) or online PITR (Point-in-Time Recovery) without copying single files.
4. **Row-Level Concurrency:** Need for per-market row locks (`SELECT ... FROM markets WHERE id=$1 FOR UPDATE`) so market A matching never blocks market B settlement.

### 2.3 Worker Reliability, Crash Recovery & Scheduling
- **What Works:** `sync_jobs` stores `lease_owner`, `lease_expiry`, and `next_run` (`tests/test_integrations.py` covers budget exhaustion & immediate due scheduling). `lifecycle.tick()` reconciles overdue market opens, closes, and `void_due` deadlines on every loop iteration, surviving downtime cleanly.
- **Gaps:**
  1. Hardcoded `national-basketball-association` slug in SportScore scheduler (`app/main.py`).
  2. `GET /api/nba/games?date=` slices `start_time` as string even though schema/rows mix ISO timestamps and numeric epochs (`app/main.py`).
  3. `close_or_pause_game_market` (`main.py:809-812`) cancels ALL resting orders whenever a live game pauses (`status == 'paused'`), instead of keeping orders suspended/open or respecting `pause` vs `close`.
  4. **Sync Run Pruning vs Audit:** Keeps latest 20 `sync_runs` per source; fine for UI, needs log archival if debugging historical settlement discrepancies.

---

## 3. Deployment, Backups & Observability

| Area | Status | Evidence | Gaps & Recommendations |
|---|---|---|---|
| **Containerization (`Dockerfile`, `docker-compose.yml`)** | **Partial** | `Dockerfile`, `docker-compose.yml`, `Caddyfile` | Clean multi-stage build + Caddy auto-HTTPS + `/api/health` Docker healthcheck (`30s`). **Gaps:** Runs single `uvicorn` worker as root user inside `python:3.14-slim` (`Dockerfile` lacks non-root `USER`); relies on single local volume `isoko-data`. |
| **Backups (`app/backups.py`)** | **Partial** | `app/backups.py`, `docker-compose.yml` (`BACKUP_DIRECTORY=/backups`) | Implements safe SQLite online `con.backup()` + gzip + restore CLI (`test_phase6.py:358`). **Gap:** **No automatic cron/worker invokes `backups.backup()`!** If the server dies, `/backups` is empty unless an operator manually ran CLI backups or host cron. Also no off-site S3/R2 replication or automated restore drill. |
| **Observability (`app/logging.py`, `/api/health`)** | **Partial** | `app/logging.py`, `app/main.py` | Structured JSON request logging with `X-Request-ID`, `/api/health` checking DB schema version and ledger zero-sum. **Gaps:** No Prometheus `/metrics` endpoint (order latency, queue depth, worker loop lag, HTTP 5xx rate), no Sentry/error tracking, and `db.health()` skips `is_bot=1` ledger balances! |

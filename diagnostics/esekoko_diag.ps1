<#
.SYNOPSIS
  Read-only diagnostic collector for Esekoko Markets on Windows.
  Safe to run while the application is running. Never modifies the database,
  configuration, or application files.

.PRIVACY & SECURITY
  Excludes ALL names, phone numbers, emails, passwords, tokens, API keys,
  config_encrypted blobs, LLM configs, webhook secrets, messages, article text,
  and raw error strings (only redacted error class labels and counts are kept).

.USAGE
  cd C:\dev\esekoko-markets
  powershell -NoProfile -ExecutionPolicy Bypass -File .\diagnostics\esekoko_diag.ps1
  # The project folder is found from where this script is saved.
  # Optional overrides: -ProjectRoot "C:\path\to\project" -DbPath "C:\path\to\isoko.db"
#>
param(
  [string]$ProjectRoot = "",
  [string]$DbPath = "",
  [string]$OutFile = ""
)

$ErrorActionPreference = "Stop"

# Project folder: the script's folder, or its parent when saved in .\diagnostics.
# (Do not use the current directory: a PowerShell profile can change it.)
if (-not $ProjectRoot) {
  $ProjectRoot = $PSScriptRoot
  if ((Split-Path -Leaf $ProjectRoot) -eq "diagnostics") {
    $ProjectRoot = Split-Path -Parent $ProjectRoot
  }
}
$ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path

if (-not $DbPath) {
  $candidates = @(
    (Join-Path $ProjectRoot "isoko.db"),
    (Join-Path $ProjectRoot "data\isoko.db"),
    (Join-Path $ProjectRoot "app.db")
  )
  foreach ($c in $candidates) {
    if (Test-Path -LiteralPath $c) { $DbPath = $c; break }
  }
}

if (-not $DbPath -or -not (Test-Path -LiteralPath $DbPath)) {
  Write-Host "ERROR: database not found. ProjectRoot: $ProjectRoot" -ForegroundColor Red
  Write-Host 'Run again with -DbPath "C:\full\path\to\isoko.db"'
  exit 1
}
$DbPath = (Resolve-Path -LiteralPath $DbPath).Path

$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
if (-not $OutFile) {
  $OutFile = Join-Path $ProjectRoot "esekoko_diag_$stamp.json"
}

Write-Host "Collecting read-only diagnostics (takes ~10-25 seconds)..."
Write-Host "ProjectRoot: $ProjectRoot"
Write-Host "DbPath:      $DbPath"

# 1) Find Python executable (prefer local venv)
$pyExe = $null
foreach ($p in @(
  (Join-Path $ProjectRoot ".venv\Scripts\python.exe"),
  (Join-Path $ProjectRoot "venv\Scripts\python.exe"),
  "python",
  "py"
)) {
  if ($p -like "*\*" -and (Test-Path -LiteralPath $p)) { $pyExe = $p; break }
  $cmd = Get-Command $p -ErrorAction SilentlyContinue
  if ($cmd) { $pyExe = $cmd.Source; break }
}

# 2) OS, Disk, Memory, Path & Antivirus context
$os = Get-CimInstance Win32_OperatingSystem
$driveLetter = (Split-Path -Qualifier $ProjectRoot)
$disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$driveLetter'" -ErrorAction SilentlyContinue
$onedriveHint = ($ProjectRoot -match "OneDrive|Dropbox|Google Drive|iCloud")

$defenderExclusions = "unknown"
try {
  $mp = Get-MpPreference -ErrorAction Stop
  $ep = @($mp.ExclusionPath)
  $defenderExclusions = if ($ep -match "administrator") {
    "not_readable_without_admin"
  } elseif ($ep -and ($ep | Where-Object { $ProjectRoot.StartsWith($_, [System.StringComparison]::OrdinalIgnoreCase) })) {
    "project_path_excluded"
  } elseif ($ep.Count -gt 0) {
    "other_exclusions_present"
  } else {
    "no_exclusions_detected"
  }
} catch {
  $defenderExclusions = "not_readable_without_admin"
}

# 3) Running python / uvicorn / node processes (NO full command lines or secrets)
$procs = @()
Get-CimInstance Win32_Process | Where-Object {
  $_.Name -match "^(python|pythonw|py|uvicorn|node)(\.exe)?$"
} | ForEach-Object {
  $cmdRole = "other"
  $cl = [string]$_.CommandLine
  if ($cl -match "uvicorn|app\.main|main:app") { $cmdRole = "api_server" }
  elseif ($cl -match "app\.worker") { $cmdRole = "standalone_worker" }
  elseif ($cl -match "vite|dev") { $cmdRole = "frontend_dev" }
  elseif ($cl -match "esekoko_diag") { $cmdRole = "this_diag_script" }
  $procs += [ordered]@{
    pid = $_.ProcessId
    name = $_.Name
    role = $cmdRole
    working_set_mb = [math]::Round(($_.WorkingSetSize / 1MB), 1)
    thread_count = $_.ThreadCount
    created_utc = if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString("o") } else { $null }
  }
}

# 4) File sizes (DB, WAL, SHM, backups, logs)
function Get-FileSizeInfo([string]$path) {
  if ($path -and (Test-Path -LiteralPath $path)) {
    $it = Get-Item -LiteralPath $path
    return [ordered]@{
      exists = $true
      size_mb = [math]::Round($it.Length / 1MB, 3)
      last_write_utc = $it.LastWriteTimeUtc.ToString("o")
      attributes = [string]$it.Attributes
    }
  }
  return [ordered]@{ exists = $false; size_mb = 0; last_write_utc = $null; attributes = $null }
}

$files = [ordered]@{
  db = Get-FileSizeInfo $DbPath
  wal = Get-FileSizeInfo "$DbPath-wal"
  shm = Get-FileSizeInfo "$DbPath-shm"
  backups_dir_count = 0
  backups_total_mb = 0
}
foreach ($bd in @((Join-Path $ProjectRoot "backups"), (Join-Path $ProjectRoot "data\backups"))) {
  if (Test-Path -LiteralPath $bd) {
    $bfiles = Get-ChildItem -LiteralPath $bd -File -ErrorAction SilentlyContinue
    $files.backups_dir_count += @($bfiles).Count
    $sumBytes = ($bfiles | Measure-Object -Property Length -Sum).Sum
    if ($sumBytes) { $files.backups_total_mb = [math]::Round($sumBytes / 1MB, 2) }
  }
}

# 5) Check .env presence and ONLY boolean/non-secret operational flags (NEVER values of keys/secrets)
$envFlags = [ordered]@{ env_file_exists = (Test-Path -LiteralPath (Join-Path $ProjectRoot ".env")) }
$envPath = Join-Path $ProjectRoot ".env"
if ($envFlags.env_file_exists) {
  $allowFlags = @("WORKER_EMBEDDED", "MODE", "DB_BACKEND", "SEED_DEMO", "SMS_PROVIDER", "LOG_LEVEL")
  $lines = Get-Content -LiteralPath $envPath -ErrorAction SilentlyContinue
  $envFlags["has_database_url"] = [bool]($lines | Where-Object { $_ -match "^\s*DATABASE_URL\s*=\s*.+" })
  $envFlags["has_redis_url"] = [bool]($lines | Where-Object { $_ -match "^\s*REDIS_URL\s*=\s*.+" })
  $envFlags["has_x_bearer_token"] = [bool]($lines | Where-Object { $_ -match "^\s*X_BEARER_TOKEN\s*=\s*.+" })
  $envFlags["has_youtube_api_key"] = [bool]($lines | Where-Object { $_ -match "^\s*YOUTUBE_API_KEY\s*=\s*.+" })
  $envFlags["has_vapid_keys"] = [bool]($lines | Where-Object { $_ -match "^\s*WEBPUSH_VAPID_PUBLIC_KEY\s*=\s*.+" })
  foreach ($line in $lines) {
    if ($line -match "^\s*([A-Z0-9_]+)\s*=\s*(.*)$") {
      $k = $Matches[1]
      $v = $Matches[2].Trim().Trim('"').Trim("'")
      if ($allowFlags -contains $k) { $envFlags[$k] = $v }
    }
  }
}

# 6) Read-only SQLite inspection via Python stdlib (mode=ro, zero writes)
$sqliteJson = $null
if ($pyExe -and $DbPath -and (Test-Path -LiteralPath $DbPath)) {
  $pyCode = @'
import datetime, json, os, pathlib, sqlite3, sys, time, platform

def fatal(kind, exc, tb):
    # Report where the script failed, without any data values
    while tb and tb.tb_next:
        tb = tb.tb_next
    print(json.dumps({"fatal_error": kind.__name__, "fatal_line": tb.tb_lineno if tb else None}))
    sys.stdout.flush()
    os._exit(1)

sys.excepthook = fatal

db_path = sys.argv[1]
uri = pathlib.Path(db_path).resolve().as_uri() + "?mode=ro"
t0 = time.perf_counter()
out = {
    "python_version": platform.python_version(),
    "sqlite_version": sqlite3.sqlite_version,
    "connect_ok": False,
    "connect_ms": None,
}
try:
    con = sqlite3.connect(uri, uri=True, timeout=5.0)
    con.row_factory = sqlite3.Row
    out["connect_ok"] = True
    out["connect_ms"] = round((time.perf_counter() - t0) * 1000, 1)
except Exception as exc:
    out["connect_error_class"] = type(exc).__name__
    print(json.dumps(out))
    sys.exit(0)

query_errors = []

def note_error(sql, exc):
    # SQLite messages here name tables/columns only, never row values
    item = {"query": sql[:80], "error": str(exc)[:120]}
    if item not in query_errors:
        query_errors.append(item)

def safe_one(sql, args=()):
    try:
        r = con.execute(sql, args).fetchone()
        return r[0] if r is not None else None
    except Exception as exc:
        note_error(sql, exc)
        return None

def safe_all(sql, args=()):
    try:
        return [dict(r) for r in con.execute(sql, args).fetchall()]
    except Exception as exc:
        note_error(sql, exc)
        return []

def num(v):
    # Timestamps may be stored as numbers or ISO text
    if v is None or v == "":
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        pass
    try:
        d = datetime.datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        if d.tzinfo is None:
            d = d.replace(tzinfo=datetime.timezone.utc)
        return d.timestamp()
    except ValueError:
        return None

def age(v):
    n = num(v)
    return round(now - n, 1) if n else None

def classify_err(text):
    if not text:
        return "none"
    low = str(text).lower()
    if "database is locked" in low or "locked" in low:
        return "database_is_locked"
    if "timeout" in low or "timed out" in low:
        return "timeout"
    if "429" in low or "rate" in low or "quota" in low:
        return "rate_limit_or_quota"
    if "401" in low or "403" in low or "auth" in low or "key" in low:
        return "auth_error"
    if "ssl" in low or "certificate" in low:
        return "ssl_error"
    if "connect" in low or "dns" in low or "network" in low or "getaddrinfo" in low:
        return "network_error"
    if "500" in low or "502" in low or "503" in low or "504" in low:
        return "upstream_5xx"
    if "json" in low or "parse" in low or "schema" in low:
        return "parse_or_schema"
    return "other"

now = time.time()

# PRAGMAs (read-only)
pragmas = {}
for p in ("journal_mode", "synchronous", "wal_autocheckpoint", "foreign_keys", "page_size", "page_count", "freelist_count", "busy_timeout", "cache_size"):
    pragmas[p] = safe_one(f"PRAGMA {p}")
out["pragmas"] = pragmas

# Table list & row counts
tables = [r["name"] for r in safe_all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
out["table_count"] = len(tables)
row_counts = {}
for t in tables:
    if t.endswith("_fts") or "_fts_" in t:
        continue
    row_counts[t] = safe_one(f'SELECT COUNT(*) FROM "{t}"')
out["row_counts"] = row_counts

# Hot index check
hot_tables = ("sync_jobs", "sessions", "positions", "orders", "trades", "ledger", "content_items", "story_clusters", "agent_jobs", "sync_runs")
indexes = {}
for t in hot_tables:
    if t in tables:
        indexes[t] = [r["name"] for r in safe_all(f"PRAGMA index_list({t})")]
out["hot_table_indexes"] = indexes

# Non-secret meta keys ONLY (strict allowlist)
meta_allow = ("liquidity_bot_enabled", "schema_version", "mode")
out["meta_allowlisted"] = {
    r["key"]: r["value"]
    for r in safe_all("SELECT key, value FROM meta WHERE key IN ('liquidity_bot_enabled','schema_version','mode')")
}

# Worker leases (no PII)
leases = safe_all("SELECT job_name, lease_owner, lease_expiry, updated FROM worker_leases")
out["worker_leases"] = [
    {
        "job_name": r.get("job_name"),
        "has_owner": bool(r.get("lease_owner")),
        "lease_active": (num(r.get("lease_expiry")) or 0) > now,
        "expires_in_s": round(num(r.get("lease_expiry")) - now, 1) if num(r.get("lease_expiry")) else None,
    }
    for r in leases
]

# Data sources (NO config_encrypted, NO raw last_error)
out["data_sources"] = [
    {
        "id": r.get("id"),
        "source_key": r.get("source_key"),
        "enabled": bool(r.get("enabled")),
        "health": r.get("health"),
        "requests_used_today": r.get("requests_used_today"),
        "request_limit": r.get("request_limit"),
        "last_success_age_s": age(r.get("last_success")),
        "last_error_class": classify_err(r.get("last_error")),
    }
    for r in safe_all("SELECT id, source_key, enabled, health, requests_used_today, request_limit, last_success, last_error FROM data_sources ORDER BY id")
]

# Sync jobs
out["sync_jobs"] = [
    {
        "id": r.get("id"),
        "source_id": r.get("source_id"),
        "job_type": r.get("job_type"),
        "schedule_seconds": r.get("schedule_seconds"),
        "overdue_s": max(0.0, age(r.get("next_run")) or 0.0),
        "lease_active": bool(r.get("lease_owner")) and (num(r.get("lease_expiry")) or 0) > now,
        "backoff_active": (num(r.get("backoff_until")) or 0) > now,
    }
    for r in safe_all("SELECT id, source_id, job_type, schedule_seconds, next_run, lease_owner, lease_expiry, backoff_until FROM sync_jobs ORDER BY id")
]

# Sync runs aggregates (last 24h, NO raw error text)
since_24h = now - 86400
runs_24h = safe_all(
    "SELECT source_id, job_type, outcome, started, ended, requests_used, records_changed, error "
    "FROM sync_runs WHERE started >= ?",
    (since_24h,),
)
err_classes = {}
durations = []
by_outcome = {}
for r in runs_24h:
    oc = r.get("outcome") or "unknown"
    by_outcome[oc] = by_outcome.get(oc, 0) + 1
    if r.get("error"):
        cls = classify_err(r["error"])
        err_classes[cls] = err_classes.get(cls, 0) + 1
    t1, t2 = num(r.get("started")), num(r.get("ended"))
    if t1 and t2 and t2 >= t1:
        durations.append((t2 - t1) * 1000)
durations.sort()
out["sync_runs_24h"] = {
    "count": len(runs_24h),
    "by_outcome": by_outcome,
    "error_classes": err_classes,
    "duration_p50_ms": round(durations[len(durations)//2], 1) if durations else 0.0,
    "duration_p95_ms": round(durations[min(len(durations)-1, int(len(durations)*0.95))], 1) if durations else 0.0,
    "duration_max_ms": round(durations[-1], 1) if durations else 0.0,
}

# Agent jobs (NO payload_json, NO raw error text)
aj = safe_all("SELECT job_type, status, attempts, created_at, updated_at, error FROM agent_jobs")
aj_by_status = {}
aj_err_classes = {}
aj_durations = []
for r in aj:
    st = f"{r.get('job_type')}:{r.get('status')}"
    aj_by_status[st] = aj_by_status.get(st, 0) + 1
    if r.get("error"):
        cls = classify_err(r["error"])
        aj_err_classes[cls] = aj_err_classes.get(cls, 0) + 1
    t1, t2 = num(r.get("created_at")), num(r.get("updated_at"))
    if t1 and t2 and t2 >= t1:
        aj_durations.append((t2 - t1) * 1000)
aj_durations.sort()
out["agent_jobs"] = {
    "total": len(aj),
    "by_type_status": aj_by_status,
    "error_classes": aj_err_classes,
    "elapsed_p50_ms": round(aj_durations[len(aj_durations)//2], 1) if aj_durations else 0.0,
    "elapsed_p95_ms": round(aj_durations[min(len(aj_durations)-1, int(len(aj_durations)*0.95))], 1) if aj_durations else 0.0,
    "elapsed_max_ms": round(aj_durations[-1], 1) if aj_durations else 0.0,
}

# Connectors (NO config/secrets)
out["connectors"] = [
    {
        "id": r.get("id"),
        "connector_type": r.get("connector_type"),
        "enabled": bool(r.get("enabled")),
        "last_run_age_s": age(r.get("last_run")),
        "last_error_class": classify_err(r.get("last_error")),
    }
    for r in safe_all("SELECT id, connector_type, enabled, last_run, last_error FROM connectors ORDER BY id")
]

# Markets & overdue status
mkt_status = {r["status"]: r["cnt"] for r in safe_all("SELECT status, COUNT(*) AS cnt FROM markets GROUP BY status")}
overdue_open = safe_one("SELECT COUNT(*) FROM markets WHERE status='open' AND closes_at <= ?", (now,))
overdue_settle = safe_one(
    "SELECT COUNT(*) FROM determinations d JOIN markets m ON m.id=d.market_id "
    "WHERE d.status='approved' AND m.status='determined' AND d.dispute_until <= ?",
    (now,),
)
out["markets"] = {
    "by_status": mkt_status,
    "overdue_open_count": overdue_open,
    "overdue_settlement_count": overdue_settle,
    "active_makers": safe_one("SELECT COUNT(*) FROM market_makers WHERE enabled=1 AND paused=0"),
    "live_games": safe_one("SELECT COUNT(*) FROM games WHERE status='live'"),
}

# Ledger integrity (counts/sums only, zero user info)
t_leg = time.perf_counter()
out["ledger_health"] = {
    "ledger_sum": safe_one("SELECT COALESCE(SUM(amount),0) FROM ledger"),
    "user_mismatches": safe_one(
        "SELECT COUNT(*) FROM users u WHERE u.balance <> ("
        "SELECT COALESCE(SUM(amount),0) FROM ledger l WHERE l.user_id=u.id AND l.account='user')"
    ),
    "system_mismatches": safe_one(
        "SELECT COUNT(*) FROM system_accounts s WHERE s.balance <> ("
        "SELECT COALESCE(SUM(amount),0) FROM ledger l WHERE l.account=s.name)"
    ),
    "schema_version": safe_one("SELECT COALESCE(MAX(version),0) FROM schema_migrations"),
    "check_ms": round((time.perf_counter() - t_leg) * 1000, 1),
}

# Probe read-only latency (5 sequential reads)
read_ms = []
for _ in range(5):
    tr = time.perf_counter()
    con.execute("SELECT COUNT(*) FROM markets").fetchone()
    read_ms.append(round((time.perf_counter() - tr) * 1000, 2))
out["read_probe_ms"] = read_ms

out["query_errors"] = query_errors
con.close()
print(json.dumps(out))
'@
  # Feed the code through stdin: Windows PowerShell 5.1 strips double quotes from -c arguments
  $rawPy = $pyCode | & $pyExe - $DbPath
  if ($rawPy) {
    $sqliteJson = ($rawPy -join "`n") | ConvertFrom-Json
  }
}
$sqliteOk = [bool]($sqliteJson -and $sqliteJson.connect_ok -and -not $sqliteJson.fatal_error)

$report = [ordered]@{
  collected_utc = (Get-Date).ToUniversalTime().ToString("o")
  environment = [ordered]@{
    os_caption = $os.Caption
    os_version = $os.Version
    cpu_count = [Environment]::ProcessorCount
    ram_total_gb = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
    ram_free_gb = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
    disk_free_gb = if ($disk) { [math]::Round($disk.FreeSpace / 1GB, 1) } else { $null }
    disk_total_gb = if ($disk) { [math]::Round($disk.Size / 1GB, 1) } else { $null }
    cloud_sync_path_hint = $onedriveHint
    defender_exclusion_status = $defenderExclusions
    python_exe_found = [bool]$pyExe
  }
  processes = $procs
  files = $files
  env_flags = $envFlags
  sqlite = $sqliteJson
}

$report | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $OutFile -Encoding UTF8
Write-Host ""
if (-not $sqliteOk) {
  Write-Host "INCOMPLETE: the database section failed. See any Python error above." -ForegroundColor Red
  Write-Host "  Partial report: $OutFile"
  exit 1
}
Write-Host "Done! Read-only diagnostic report saved to:" -ForegroundColor Green
Write-Host "  $OutFile"
if ($sqliteJson.query_errors.Count -gt 0) {
  Write-Host "Note: $($sqliteJson.query_errors.Count) queries did not match the database; they are listed under query_errors."
}
Write-Host "Please review it before sharing. It is designed to leave out secrets, personal details and article text."
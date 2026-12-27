# Deployment guide

## Clean-machine demo

1. Install Docker Desktop or Docker Engine with Compose.
2. Copy `.env.example` to `.env`.
3. Set `DOMAIN` to `localhost` for local HTTPS or your DNS hostname for public HTTPS.
4. Replace `CONNECTOR_SECRET_KEY` and `ID_PEPPER` with independent random secrets.
5. Run:

```powershell
docker compose up --build
```

The app is available through Caddy on ports 80 and 443. The app container
health-checks `/api/health`.

## Play mode

Keep `ISOKO_MODE=play` for demonstrations. Play money has no cash value. The
demo reset command is play-only:

```powershell
docker compose exec app python -m app.demo reset --db /data/isoko.db
```

## Backups and restore

The app creates SQLite-consistent backups in `/backups` on the configured
interval. Create one manually:

```powershell
docker compose exec app python -m app.backups backup --db /data/isoko.db --dir /backups
```

Restore a specific backup into a stopped app:

```powershell
docker compose stop app
docker compose exec app python -m app.backups restore --backup /backups/<file> --db /data/isoko.db
docker compose start app
```

Test restores in a separate temporary database before using them in production.

## Real mode

Real mode refuses to start unless licence, live MoMo, RWF currency, secure cookies,
ID pepper and connector key are fully configured. The current MoMo and SMS
provider interfaces remain unverified and must not be treated as live integrations.

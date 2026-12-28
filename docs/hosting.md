# Device-first PSX Briefing

## Vercel Hobby and Railway Free

Deploy the same reviewed Git commit to both services. The frontend is a static Vite app. One Railway service runs FastAPI, the scheduler and SQLite. Keep personal portfolios in the browser. Never copy a development database or an environment file to either service.

1. Connect the GitHub repository to each provider. Reserve a stable Vercel production hostname and create an empty Railway service with a generated HTTPS domain. Record both origins without trailing slashes. Check the account plans before deploying. Avoid paid upgrades and additional replicas.
2. In Railway set the service root to `/backend` and the config path to `/backend/railway.toml`. Attach one persistent volume at `/data` before the first deployment. Use the included Dockerfile with no custom start command. Railway supplies `PORT` and `RAILWAY_VOLUME_MOUNT_PATH`. Never set the mount variable manually. The startup check rejects a missing volume, legacy portfolio mode and an invalid frontend origin.
3. Set the Railway variables below, replacing the example with your stable Vercel origin. For an initial infrastructure check, leave the scheduler off. An empty database is expected at this point.

```ini
PUBLIC_PORTFOLIOS=true
DATABASE_PATH=/data/app.db
FRONTEND_ORIGIN=https://your-project.vercel.app
RUN_SCHEDULER=false
HISTORY_SOURCE=psx_file
```

4. Deploy the API. Check `/health` and confirm `/api/holdings` returns `public_portfolios: true` and an empty holdings list. The health check verifies startup and database access. Check quote freshness separately.
5. Import the Vercel project with root `frontend`, preset Vite and Node 24. Keep the commands in `vercel.json`. Set production `VITE_API_URL=https://your-api.up.railway.app` using the actual Railway domain. Leave `VITE_PORTFOLIO_STORAGE` unset. Redeploy after changing a Vite variable. Preview URLs are separate origins. Keep preview deployments away from the production API.
6. Check data publication permission before making market data public. Once cleared, set Railway `RUN_SCHEDULER=true` and redeploy. Only one scheduler should fetch data. Check `/health` for a positive quote count, successful jobs and current timestamps. Confirm saved history survives a restart. If the portal refuses traffic, leave the block in place and inspect the scheduler logs.
7. Reload `/portfolio` directly on Vercel. Check a sample portfolio, CSV import and deletion in two browser profiles. Test the camera and Urdu playback on a supported device. Verify the browser sends API requests to Railway and that cross-origin requests from the production domain succeed.

Railway Free can sleep between requests. Scheduled jobs pause during sleep and the startup job runs on wake. The first visit can show cached or missing prices while the scheduler catches up. Check memory, volume and monthly usage before the demo. A redeploy with a volume can interrupt service. Keep a volume backup before migrations. The hosted process caps uploads at 1 MiB and disables Uvicorn access logging. CORS controls browser access and provides no login or private preview protection.

See [Railway Free](https://docs.railway.com/pricing/free-plan), [Railway monorepos](https://docs.railway.com/deployments/monorepo), [Railway volumes](https://docs.railway.com/volumes), [Vercel Hobby](https://vercel.com/docs/plans/hobby) and [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite).

## Storage and access

The browser stores the current lots in IndexedDB, scoped to this browser profile and site address. No account, login or portfolio cookie is needed. A different browser, port or hostname starts empty. Anyone using the same profile can see the holdings. Use Holdings > Export CSV before changing devices or clearing site storage. The export excludes sample lots. Import adds rows, so avoid importing the same file twice. Delete my portfolio clears this browser's lots and visit history.

For personalized requests the browser sends the lots in a JSON body to FastAPI. The server validates them, uses in-memory SQLite temporary tables on a request-specific connection, calculates the response and closes that connection. The market database, price history and scheduled refresh remain shared. Disable request body logging and keep API responses out of caches. The browser needs a connection to calculate results. A backup of the server database cannot recover browser holdings.

Set PUBLIC_PORTFOLIOS=true for hosting. This forces request-only holdings even for clients that omit their lots. The legacy local API can still read its existing database when the flag is false. Never publish the local database or expose the legacy service. Deploy both halves together.

## Private preview

Install backend requirements and run npm ci in frontend. From backend run `python stage.py --build` and visit http://localhost:8098/welcome. On a fresh staging database add `--seed-market` once to copy market tables from the local database. No holdings are copied. The scheduler is off unless you use `--live`. Keep one scheduler active. A remote preview requires an exact HTTPS `--origin` and STAGING_PASSWORD in backend/.env. Port 8098 stays on loopback behind a reverse proxy. Use the username demo and a unique random staging password at least 24 characters long. The staging password protects the whole preview and is unrelated to portfolio storage.

## Release checks

- Set FRONTEND_ORIGIN to the exact HTTPS origin and run one worker. Enforce the proxy body limit and rate limits. Confirm PSX publication permissions before public release.
- In frontend run `npm run e2e -- --config playwright.public.config.ts`. With the local preview running, run `npm run e2e -- --config public-tests/stage.config.ts`.
- Check import, reload, export, delete, sample mode, and separation in two browser profiles. Verify the site opens Home directly on return. Keep private backups off the web root.

## Hosting example for an Ubuntu VPS

Use one domain for the site and API. Replace example.com with your domain. Keep staging behind private access until the prerequisites pass.

1. Register a domain and provision a VPS with persistent storage. Point the domain's A record to the server's public IPv4 address. Add AAAA only if IPv6 works. Restrict SSH to administrators. Expose only HTTP and HTTPS to visitors. Keep port 8000 private.
2. Install Python 3.11 or later with venv, a compatible Node LTS release, npm and [Caddy](https://caddyserver.com/docs/install). Put a clean checkout in /srv/psx. Exclude local databases, .env files and test artifacts. Create a dedicated unprivileged psx service user with write access to /var/lib/psx and read access to the backend. Use a fresh database.
3. As the deployment user, build the production files.

```sh
cd /srv/psx/frontend
npm ci
VITE_API_URL=https://example.com npm run build
cd /srv/psx/backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

4. Create /etc/psx.env with restricted permissions. Use these values before starting the API.

```ini
PUBLIC_PORTFOLIOS=true
DATABASE_PATH=/var/lib/psx/app.db
FRONTEND_ORIGIN=https://example.com
RUN_SCHEDULER=true
HISTORY_SOURCE=psx_file
```

5. Save this service as /etc/systemd/system/psx.service. Keep one worker so the scheduler starts once.

```ini
[Unit]
Description=PSX Briefing
After=network-online.target

[Service]
User=psx
WorkingDirectory=/srv/psx/backend
EnvironmentFile=/etc/psx.env
ExecStart=/srv/psx/backend/.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 --no-access-log
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

6. Use this production site block in /etc/caddy/Caddyfile after isolation is verified. Give Caddy read access to the built dist folder. The [Caddy SPA pattern](https://caddyserver.com/docs/caddyfile/patterns) handles direct visits to /welcome and other React routes. [Automatic HTTPS](https://caddyserver.com/docs/automatic-https) requires working DNS and reachable ports.

```caddyfile
example.com {
    request_body {
        max_size 1MB
    }
    handle /api/* {
        reverse_proxy 127.0.0.1:8000
    }
    handle /health {
        reverse_proxy 127.0.0.1:8000
    }
    handle {
        root * /srv/psx/frontend/dist
        try_files {path} /index.html
        file_server
    }
}
```

7. Run the service and check the configuration before reloading the running Caddy service.

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now psx
curl -fsS http://127.0.0.1:8000/health
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl -fsS https://example.com/health
```

8. Repeat the two-browser checks using test data, check the certificate and scheduler logs, and test restoring an encrypted database backup. Verify Settings offers installation on supported browsers. An installed web app may have separate browser storage. Offline mode opens the app shell only.


## Verify the exact deployment

In frontend run `npm run e2e -- --config playwright.public.config.ts` with backend dependencies and Playwright Chromium installed. This uses saved test pages on ports 8017 and 5187. On your staged HTTPS site, check that GET /api/holdings returns public_portfolios set to true before entering any private data. Verify deletion in Holdings and ensure a second browser never shows the first portfolio. Do not publish a deployment if either check fails.

# Device-first PSX Briefing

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

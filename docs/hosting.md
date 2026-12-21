# Public PSX Briefing without accounts

Public mode is opt-in. **Do not expose local mode.** The default local mode uses one shared portfolio. On the server set PUBLIC_PORTFOLIOS=true and FRONTEND_ORIGIN to the full HTTPS site origin without a trailing slash. Use the same origin for both frontend and API.

## Visitor experience

On first entry the server sets a random, opaque browser cookie. The database stores its digest. A visitor can add holdings without registering. Returning with the same browser profile and site cookie restores access until expiry. Other devices and browser profiles start separately. Anyone using that same profile can see the portfolio.

Access expires 90 days from the first entry. Startup and hourly cleanup remove expired rows. Holdings offers permanent deletion from the live database. Clearing cookies loses access without erasing the server copy. Set a separate backup retention policy and exclude private backups from any public directory.

## Release prerequisites

- Follow [OWASP session management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html). The app issues a Secure, HttpOnly, SameSite=Strict host-only cookie with server-side expiry. Use HTTPS. Protect state-changing requests against CSRF. Never put session secrets in URLs or logs.
- Resolve ownership from the session on the server. Scope every holdings query, edit, import, sample operation, summary, Ask response and briefing to the current portfolio. Visitor briefings bypass the local date-only cache. Keep public quotes shared. Prevent shared caching of private responses.
- The single worker limits writes to 60 per IP per minute and each portfolio to 100 active lots. The scheduler coalesces one-off symbol requests for ten minutes. Also rate-limit public reads at the hosting provider and verify proxy IP forwarding. Review PSX redistribution permissions. Update About and privacy text before publishing.
- On a private staging host use two independent browser profiles. Add different holdings, refresh, compare overview, charts, Ask and briefing. Import and clear in one profile and verify the other is unchanged. Test denied cross-portfolio access in backend tests, including edits and deletes by ID. Test expiry and deletion. Never use a personal database for staging.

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

8. Repeat the two-browser checks using test data, check the certificate and scheduler logs, and test restoring an encrypted database backup. Verify Settings offers installation on supported browsers. An installed web app may have separate cookie storage. Offline mode opens the app shell only.


## Verify the exact deployment

In frontend run `npm run e2e -- --config playwright.public.config.ts` with backend dependencies and Playwright Chromium installed. This uses saved test pages on ports 8017 and 5187. On your staged HTTPS site, check that GET /api/holdings returns public_portfolios set to true before entering any private data. Verify deletion in Holdings and ensure a second browser never shows the first portfolio. Do not publish a deployment if either check fails.

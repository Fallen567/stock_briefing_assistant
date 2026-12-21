# Public PSX Briefing without accounts

This is a deployment plan. The current build shares holdings and keys briefings by date alone. Keep it private until the isolation checks below pass.

## Visitor experience

On the first portfolio action, issue a random opaque session identifier in a persistent server-set cookie. A visitor can add holdings without registering. Returning with the same browser profile and site cookie restores access until expiry. Other devices and browser profiles start separately. Anyone using that same profile can see the portfolio.

Explain this before entry. Offer Delete my portfolio, show the retention period and explain that clearing cookies loses access without deleting the server copy. Choose a retention policy and purge abandoned portfolios and backups on schedule.

## Release prerequisites

- Follow [OWASP session management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html). Use a maintained session library, HTTPS, a host-only Secure, HttpOnly, SameSite cookie and server-side expiry. Protect state-changing requests against CSRF. Never put session secrets in URLs or logs.
- Resolve ownership from the session on the server. Scope every holdings query, edit, import, sample operation, summary, Ask response and briefing to the current portfolio. Replace the date-only briefing key. Keep public quotes shared. Prevent shared caching of private responses.
- Limit request rates, upload sizes and holdings counts. Deduplicate scheduler jobs across visitors. Review PSX redistribution permissions. Update About and privacy text before publishing.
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

4. Create /etc/psx.env with restricted permissions. Add any secrets required by the future session implementation here.

```ini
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
ExecStart=/srv/psx/backend/.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

6. Use this production site block in /etc/caddy/Caddyfile after isolation is verified. Give Caddy read access to the built dist folder. The [Caddy SPA pattern](https://caddyserver.com/docs/caddyfile/patterns) handles direct visits to /welcome and other React routes. [Automatic HTTPS](https://caddyserver.com/docs/automatic-https) requires working DNS and reachable ports.

```caddyfile
example.com {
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

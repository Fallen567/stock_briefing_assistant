import { defineConfig, devices } from '@playwright/test'

/*
  Browser tests run against their own copy of the app and a throw-away database built from saved PSX pages
  (scheduler off). Your own data and your running servers are untouched.

  Three copies, as three projects:
  - main  : dev server 5183 + API 8010, the short seed (12 saved days: the honest "collecting" states).
  - long  : dev server 5184 + API 8011, a seed with 100 SYNTHETIC saved days and candles (the drawn charts). TEST DATA ONLY.
  - prod  : a PRODUCTION build served on 5185 against API 8010. The only place a service worker runs (offline shell tests).
*/
// Legacy test fixtures seed the server directly. Device flows use playwright.public.config.ts.
process.env.VITE_PORTFOLIO_STORAGE = 'server'
export default defineConfig({
  testDir: './e2e',
  workers: 1, // all tests share one database
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:5183', trace: 'retain-on-failure' },
  projects: [
    { name: 'main', testIgnore: /\.(long|prod)\.spec\.ts$/ },
    { name: 'long', testMatch: /\.long\.spec\.ts$/, use: { baseURL: 'http://localhost:5184' } },
    { name: 'prod', testMatch: /\.prod\.spec\.ts$/, use: { baseURL: 'http://localhost:5185' } },
  ],
  webServer: [
    {
      command: 'python -m tests.e2e_seed && python -m uvicorn app.main:app --port 8010',
      cwd: '../backend',
      url: 'http://localhost:8010/health',
      env: {
        DATABASE_PATH: 'data/e2e.db',
        RUN_SCHEDULER: 'false',
        HISTORY_SOURCE: 'off',
        FRONTEND_ORIGIN: 'http://localhost:5183,http://localhost:5185,http://localhost:5186',
      },
      reuseExistingServer: false,
    },
    {
      command: 'python -m tests.e2e_seed && python -m uvicorn app.main:app --port 8011',
      cwd: '../backend',
      url: 'http://localhost:8011/health',
      env: {
        DATABASE_PATH: 'data/e2e_long.db',
        E2E_LONG_HISTORY: '1',
        RUN_SCHEDULER: 'false',
        HISTORY_SOURCE: 'off',
        FRONTEND_ORIGIN: 'http://localhost:5184',
      },
      reuseExistingServer: false,
    },
    {
      command: 'npx vite --port 5184 --strictPort',
      url: 'http://localhost:5184',
      env: { VITE_API_URL: 'http://localhost:8011' },
      reuseExistingServer: false,
    },
    {
      // A real production build (with the service worker), served as a user would get it.
      command: 'npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port 5185 --strictPort',
      url: 'http://localhost:5185',
      env: { VITE_API_URL: 'http://localhost:8010' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'npx vite --port 5183 --strictPort',
      url: 'http://localhost:5183',
      env: { VITE_API_URL: 'http://localhost:8010' },
      reuseExistingServer: false,
    },
  ],
})

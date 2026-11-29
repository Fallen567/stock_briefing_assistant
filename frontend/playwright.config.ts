import { defineConfig, devices } from '@playwright/test'

/*
  Browser tests run against their own copy of the app: ports 8010/5183 and a throw-away database
  built from saved PSX pages (scheduler off). Your own data and your running servers are untouched.
*/
export default defineConfig({
  testDir: './e2e',
  workers: 1, // all tests share one database
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:5183', trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'python -m tests.e2e_seed && python -m uvicorn app.main:app --port 8010',
      cwd: '../backend',
      url: 'http://localhost:8010/health',
      env: {
        DATABASE_PATH: 'data/e2e.db',
        RUN_SCHEDULER: 'false',
        HISTORY_SOURCE: 'off',
        FRONTEND_ORIGIN: 'http://localhost:5183',
      },
      reuseExistingServer: false,
    },
    {
      command: 'npx vite --port 5183 --strictPort',
      url: 'http://localhost:5183',
      env: { VITE_API_URL: 'http://localhost:8010' },
      reuseExistingServer: false,
    },
  ],
})

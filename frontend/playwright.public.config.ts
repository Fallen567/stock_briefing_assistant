import { defineConfig } from '@playwright/test'

// A separate server pair and test database, never the student's local portfolio.
export default defineConfig({
  testDir: './public-tests',
  workers: 1,
  reporter: 'list',
  timeout: 60000,
  use: { baseURL: 'http://localhost:5187', reducedMotion: 'reduce' },
  webServer: [
    {
      command: 'python -m tests.e2e_seed && python -m uvicorn app.main:app --port 8017',
      cwd: '../backend', url: 'http://localhost:8017/health',
      env: { DATABASE_PATH: 'data/e2e-public.db', RUN_SCHEDULER: 'false', HISTORY_SOURCE: 'off',
        PUBLIC_PORTFOLIOS: 'true', FRONTEND_ORIGIN: 'http://localhost:5187' },
    },
    {
      command: 'npx vite --port 5187 --strictPort',
      url: 'http://localhost:5187', env: { VITE_API_URL: 'http://localhost:8017' },
    },
  ],
})

import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: 'stage.check.ts',
  use: {baseURL: 'http://localhost:8098', reducedMotion: 'reduce'},
})

import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './desktop-tests',
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:8796', reducedMotion: 'reduce' },
})

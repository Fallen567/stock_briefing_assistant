/** Phase 6 screenshots: closed, playing, paused, transcript, no voice, settings, intro.
 * 1440 and 390 px in light and dark, plus 768 px (light). Written to e2e/screenshots/phase6/. */
import type { Page } from '@playwright/test'
import { API, expect, expectNoSidewaysScroll, test } from './helpers.ts'
import { installFakeSpeech, VOICES } from './fakeSpeech.ts'

const VARIANTS = [
  { device: 'desktop', theme: 'light', size: { width: 1440, height: 900 } },
  { device: 'desktop', theme: 'dark', size: { width: 1440, height: 900 } },
  { device: 'mobile', theme: 'light', size: { width: 390, height: 844 } },
  { device: 'mobile', theme: 'dark', size: { width: 390, height: 844 } },
  { device: 'tablet', theme: 'light', size: { width: 768, height: 1024 } },
] as const

const panel = (page: Page) => page.getByRole('region', { name: 'Audio briefing', exact: true })

async function shoot(page: Page, device: string, theme: string, name: string) {
  await page.waitForTimeout(500) // let motion settle
  await expectNoSidewaysScroll(page)
  await page.screenshot({ path: `e2e/screenshots/phase6/${name}-${device}-${theme}.png` })
}

for (const { device, theme, size } of VARIANTS) {
  test.describe(`${device} ${theme}`, () => {
    test.use({ viewport: size, colorScheme: theme })

    test('closed, playing, paused, transcript, settings', async ({ page, request }) => {
      test.setTimeout(90_000)
      await request.post(`${API}/api/sample-portfolio`)
      try {
        await installFakeSpeech(page, { voices: VOICES, msPerWord: 450 })
        await page.goto('/')
        await expect(page.getByText('Includes sample holdings')).toBeVisible()
        await shoot(page, device, theme, 'b1-closed')

        await page.getByRole('button', { name: 'Play briefing' }).click()
        await expect(panel(page).getByRole('status')).toContainText('Playing')
        await shoot(page, device, theme, 'b2-playing')

        await panel(page).getByRole('button', { name: 'Pause' }).click()
        await expect(panel(page).getByRole('status')).toContainText('Paused')
        await shoot(page, device, theme, 'b3-paused')

        await panel(page).getByRole('button', { name: 'Resume' }).click()
        await panel(page).getByRole('button', { name: 'Transcript' }).click()
        await expect(page.getByTestId('transcript').locator('mark')).toBeVisible()
        await shoot(page, device, theme, 'b4-transcript')

        // Playing on another page: the player stays put and the page still reaches its last line.
        await page.getByRole('link', { name: 'Settings' }).click()
        await expect(page.getByRole('heading', { name: 'Briefing voice and length' })).toBeVisible()
        await panel(page).getByRole('button', { name: 'Stop and close' }).click()
        // The whole page at once, with the dock kept at the bottom where it belongs.
        await page.waitForTimeout(600)
        const height = await page.evaluate(() => document.documentElement.scrollHeight)
        await page.setViewportSize({ width: size.width, height: Math.max(height, size.height) })
        await shoot(page, device, theme, 'b6-settings')
        await page.setViewportSize(size)
      } finally {
        await request.delete(`${API}/api/sample-portfolio`)
      }
    })

    test('no voice', async ({ page, request }) => {
      await request.post(`${API}/api/sample-portfolio`)
      try {
        await installFakeSpeech(page, { voices: [] })
        await page.goto('/')
        await page.getByRole('button', { name: 'Play briefing' }).click()
        await expect(panel(page).getByRole('alert')).toBeVisible({ timeout: 6000 })
        await shoot(page, device, theme, 'b5-no-voice')
      } finally {
        await request.delete(`${API}/api/sample-portfolio`)
      }
    })

    test.describe('intro', () => {
      test.use({ introSeen: false })
      test('first run', async ({ page }) => {
        await installFakeSpeech(page, { voices: VOICES })
        await page.goto('/welcome')
        await page.getByTestId('welcome-enter').click()
        const dialog = page.getByRole('dialog', { name: 'Welcome to PSX Briefing' })
        await expect(dialog).toBeVisible()
        await shoot(page, device, theme, 'b7-intro-1')
        await dialog.getByRole('button', { name: 'Next' }).click()
        await dialog.getByRole('button', { name: 'Next' }).click()
        await expect(dialog).toContainText('Step 3 of 3')
        await shoot(page, device, theme, 'b7-intro-3')
      })
    })
  })
}

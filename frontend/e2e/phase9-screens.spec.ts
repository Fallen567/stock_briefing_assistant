/** Phase 9 screenshots: study mode (consent, setup, tasks, bar, rating, SUS), the offline messages, and the settings card.
 * Seven variants each (1440 and 390 light and dark, 768, high contrast, 130% text), saved in e2e/screenshots/phase9/. */
import type { Page } from '@playwright/test'
import { settle } from './a11y.ts'
import { API, expect, expectNoSidewaysScroll, test } from './helpers.ts'
import { applyVariantSettings, VARIANTS, type Variant } from './shots8.ts'

async function shoot(page: Page, v: Variant, name: string, full = false) {
  await settle(page)
  await page.waitForTimeout(500)
  await expectNoSidewaysScroll(page)
  const file = `e2e/screenshots/phase9/${name}-${v.id}.png`
  if (!full) return void (await page.screenshot({ path: file }))
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width: v.size.width, height: Math.min(Math.max(height, v.size.height), 6000) })
  await page.waitForTimeout(250)
  await page.screenshot({ path: file })
  await page.setViewportSize(v.size)
}

for (const v of VARIANTS) {
  test.describe(v.id, () => {
    test.use({ viewport: v.size, colorScheme: v.scheme })

    test('study mode screens', async ({ page, request }) => {
      test.setTimeout(150_000)
      await request.post(`${API}/api/sample-portfolio`)
      await applyVariantSettings(page, v)
      await page.addInitScript(() => {
        try {
          if (!sessionStorage.getItem('p9.cleared')) {
            localStorage.removeItem('study.v1')
            sessionStorage.setItem('p9.cleared', '1')
          }
        } catch {
          /* blocked */
        }
      })
      await page.goto('/settings')
      await expect(page.getByTestId('open-study')).toBeVisible()
      await page.getByTestId('open-study').scrollIntoViewIfNeeded()
      await shoot(page, v, 'a1-settings-study-card')
      await page.getByTestId('open-study').click()
      await expect(page.getByTestId('study-consent')).toBeVisible()
      await shoot(page, v, 'a2-consent', true)
      await page.getByTestId('study-consent-yes').click()
      await page.getByTestId('study-start-session').click()
      await expect(page.getByTestId('code-problem')).toBeVisible()
      await shoot(page, v, 'a3-setup-problem', true)
      await page.getByLabel('Participant code').fill('P01')
      await page.getByTestId('study-start-session').click()
      await expect(page.getByTestId('study-bar')).toBeVisible()
      await shoot(page, v, 'a4-tasks', true)
      await page.getByTestId('study-start-T1').click()
      await expect(page.getByTestId('study-task-label')).toBeVisible()
      await shoot(page, v, 'a5-home-with-study-bar')
      await page.getByTestId('study-done').click()
      await expect(page.getByRole('dialog', { name: 'Task finished' })).toBeVisible()
      await page.getByTestId('rating-save').click()
      await expect(page.getByTestId('rating-problem')).toBeVisible()
      await shoot(page, v, 'a6-rating-dialog-problem')
      await page.getByRole('dialog').locator('input[name="seq"][value="6"]').check()
      await page.getByTestId('rating-save').click()
      await expect(page.getByTestId('study-result-T1')).toBeVisible()
      await page.getByTestId('sus-form').scrollIntoViewIfNeeded()
      await page.getByTestId('sus-save').click()
      await expect(page.getByTestId('sus-problem')).toBeVisible()
      await shoot(page, v, 'a7-sus-missing', true)
      for (let n = 1; n <= 10; n++) await page.getByTestId(`sus-item-${n}`).getByRole('radio').nth(n % 2 === 1 ? 3 : 1).check()
      await page.getByTestId('sus-save').click()
      await expect(page.getByTestId('sus-score')).toBeVisible()
      await shoot(page, v, 'a8-sus-score', true)
      await page.getByTestId('study-stop').click()
      await expect(page.getByRole('dialog', { name: 'Stop the study session?' })).toBeVisible()
      await shoot(page, v, 'a9-stop-dialog')
      await page.getByTestId('study-stop-confirm').click()
      await expect(page.getByTestId('study-counts')).toBeVisible()
      await shoot(page, v, 'a10-saved-data', true)
    })

    test('offline messages', async ({ page, request, allowConsole }) => {
      allowConsole.push(/Failed to load resource|net::ERR|Could not reach/)
      await request.post(`${API}/api/sample-portfolio`)
      await applyVariantSettings(page, v)
      await page.goto('/')
      await expect(page.getByRole('region', { name: 'Your portfolio' })).toBeVisible()
      await page.context().setOffline(true)
      await expect(page.getByTestId('offline-notice')).toBeVisible()
      await page.getByRole('link', { name: 'Holdings' }).first().click()
      await expect(page.getByText(/because this device is offline/).first()).toBeVisible()
      await shoot(page, v, 'b1-offline')
      await page.context().setOffline(false)
    })
  })
}

/**
 * Phase A: the landing page, the "Make it yours" setup, and the personal dashboard (greeting, backgrounds).
 * Screenshots: e2e/screenshots/welcome/<name>-<variant>.png, desktop and phone, light and dark.
 */
import type { Page } from '@playwright/test'
import { audit, expectClean, settle } from './a11y.ts'
import { installFakeSpeech, VOICES } from './fakeSpeech.ts'
import { API, expect, expectNoSidewaysScroll, test } from './helpers.ts'

async function presetSettings(page: Page, s: Record<string, unknown>) {
  await page.addInitScript((v) => {
    if (!localStorage.getItem('app.settings')) localStorage.setItem('app.settings', JSON.stringify(v))
  }, s)
}

test.describe('new tab', () => {
test.use({ introSeen: false })
test('fresh launch after setup and persistent art switch', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('intro.done', '1'))
  await page.goto('/')
  await expect(page).toHaveURL(/\/welcome$/)
  await page.getByRole('button', { name: 'Background art on' }).click()
  await page.reload()
  await expect(page.getByTestId('welcome-art')).toHaveCount(0)
  await page.getByTestId('welcome-enter').click()
  await expect(page.getByTestId('greeting')).toBeVisible()
})

})
test.describe('first visit', () => {
  test.use({ introSeen: false })
  test.beforeEach(async ({ page, request }) => {
    await request.post(`${API}/api/sample-portfolio`)
    await installFakeSpeech(page, { voices: VOICES })
  })
  test.afterEach(async ({ request }) => {
    await request.delete(`${API}/api/sample-portfolio`)
  })

  test('lands on the front door, sets up with a name, and is greeted on Home; the same tab goes straight in', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/welcome$/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('explained in a minute')
    await expect(page.getByTestId('welcome-live')).toContainText('KSE-100') // real saved numbers, not marketing figures
    await page.getByTestId('welcome-enter').click()
    const dialog = page.getByRole('dialog', { name: 'Welcome to PSX Briefing' })
    await expect(dialog).toBeVisible()
    await dialog.getByLabel(/What should we call you/).fill('Aimen')
    await dialog.getByRole('button', { name: 'Next' }).click()
    await dialog.getByRole('button', { name: 'Next' }).click()
    await dialog.getByTestId('bg-dusk').click()
    await dialog.getByRole('button', { name: 'Done' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId('greeting')).toHaveText(/^Good (morning|afternoon|evening), Aimen\.$/)
    await expect(page.getByTestId('backdrop')).toHaveAttribute('data-background', 'dusk')

    await page.goto('/')
    await expect(page).toHaveURL(/\/$/) // set up once: no detour through the landing page again
    await expect(page.getByTestId('greeting')).toContainText('Aimen')
  })

  test('a deep link on a first visit comes back to that page after opening the portfolio', async ({ page }) => {
    await page.goto('/holdings')
    await expect(page).toHaveURL(/\/welcome$/)
    await page.getByTestId('welcome-enter').click()
    await expect(page).toHaveURL(/\/holdings$/)
  })
})

test.describe('returning visitor', () => {
  test('About this app opens the front door, which offers the dashboard straight back', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.getByTestId('about-link').click()
    await expect(page).toHaveURL(/\/welcome$/)
    await expect(page.getByTestId('welcome-enter')).toHaveText(/Open my portfolio/)
    await page.getByTestId('welcome-enter').click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('with reduced motion the landing page shows everything at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/welcome')
    await page.getByRole('heading', { name: 'Three steps' }).scrollIntoViewIfNeeded()
    const opacity = await page.getByRole('heading', { name: 'Three steps' }).evaluate((el) => getComputedStyle(el.closest('div')!).opacity)
    expect(opacity).toBe('1')
    await expect(page.getByTestId('welcome-art-pause')).toHaveCount(0)
  })

  test('an animated background can be paused from the sidebar, and holds still with reduced motion', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await presetSettings(page, { background: 'scene-lights' })
    await page.goto('/')
    const pause = page.getByTestId('background-pause')
    await expect(pause).toHaveText(/Pause background/)
    await pause.click()
    await expect(pause).toHaveText(/Play background/)
    await expect(pause).toHaveAttribute('aria-pressed', 'true')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload()
    await expect(page.getByTestId('background-pause')).toHaveText(/Play background/) // the user's pause is remembered
  })

  test('the landing page code is not loaded for the dashboard', async ({ page }) => {
    const fetched: string[] = []
    page.on('request', (r) => fetched.push(r.url()))
    await page.goto('/')
    await settle(page)
    expect(fetched.filter((u) => /\/Welcome[-.]/.test(u))).toEqual([])
  })
})

// ------------------------------------------------------------------ audits and screenshots
const VARIANTS = [
  { id: 'desktop-light', size: { width: 1440, height: 900 }, scheme: 'light' as const },
  { id: 'desktop-dark', size: { width: 1440, height: 900 }, scheme: 'dark' as const },
  { id: 'mobile-light', size: { width: 390, height: 844 }, scheme: 'light' as const },
  { id: 'mobile-dark', size: { width: 390, height: 844 }, scheme: 'dark' as const },
]

async function shot(page: Page, name: string, id: string, full = false) {
  await settle(page)
  await page.waitForTimeout(900)
  await expectNoSidewaysScroll(page)
  await page.screenshot({ path: `e2e/screenshots/welcome/${name}-${id}.png`, fullPage: full })
}

for (const v of VARIANTS) {
  test.describe(`screens ${v.id}`, () => {
    test.use({ viewport: v.size, colorScheme: v.scheme })
    test.beforeEach(async ({ request }) => {
      await request.post(`${API}/api/sample-portfolio`)
    })
    test.afterEach(async ({ request }) => {
      await request.delete(`${API}/api/sample-portfolio`)
    })

    test('landing page, setup, and Home with backgrounds; axe clean', async ({ page }) => {
      test.setTimeout(150_000)
      await installFakeSpeech(page, { voices: VOICES })
      await page.goto('/welcome')
      await expect(page.getByTestId('welcome-live')).toContainText('KSE-100')
      await shot(page, 'landing-top', v.id)
      // scroll through once so every section has revealed, then take the whole page
      for (const name of ['Six ways it helps', 'Three steps']) await page.getByRole('heading', { name }).scrollIntoViewIfNeeded()
      await page.getByTestId('welcome-enter-bottom').scrollIntoViewIfNeeded()
      await shot(page, 'landing-full', v.id, true)
      expectClean(await audit(page, 'landing'))

      // the setup's look step (opened from Settings, the same dialog as the first visit)
      await page.goto('/settings')
      await page.getByRole('button', { name: 'Show the introduction again' }).click()
      const dialog = page.getByRole('dialog', { name: 'Welcome to PSX Briefing' })
      await dialog.getByRole('button', { name: 'Next' }).click()
      await dialog.getByRole('button', { name: 'Next' }).click()
      await expect(dialog).toContainText('Step 3 of 3')
      await shot(page, 'setup-look', v.id)
      expectClean(await audit(page, 'setup look step'))
      await dialog.getByRole('button', { name: 'Done' }).click()

      await page.locator('#art-label').scrollIntoViewIfNeeded()
      await page.getByTestId('bg-ocean').scrollIntoViewIfNeeded()
      await shot(page, 'settings-background', v.id)

      for (const bg of ['dusk', 'scene-lights'] as const) {
        await page.goto('/settings')
        await page.getByTestId(`bg-${bg}`).click()
        await page.goto('/')
        await expect(page.getByTestId('backdrop')).toHaveAttribute('data-background', bg)
        await shot(page, `home-${bg}`, v.id)
        expectClean(await audit(page, `home ${bg}`))
      }
    })
  })
}

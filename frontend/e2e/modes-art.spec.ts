/**
 * Start-up modes (Settings > How you use the app) and the art styles (Settings > Appearance > Art), end to end.
 * No real camera or microphone: the page uses the test frame source and the scripted speech recogniser.
 * Screenshots: e2e/screenshots/modes/<name>-<variant>.png at 1440 and 390, light and dark.
 */
import type { Page } from '@playwright/test'
import { audit, expectClean, settle } from './a11y.ts'
import { installFakeSpeech, VOICES } from './fakeSpeech.ts'
import { installFakeVoice } from './fakeVoice.ts'
import { API, expect, expectNoSidewaysScroll, test } from './helpers.ts'

async function useFakeCamera(page: Page) {
  await page.addInitScript(() => {
    ;(window as unknown as { __psxFakeGestures: boolean }).__psxFakeGestures = true
  })
}
/** Store app settings before the page loads (only if none are stored yet, so the test's own changes survive reloads). */
async function presetSettings(page: Page, s: Record<string, unknown>) {
  await page.addInitScript((v) => {
    if (!localStorage.getItem('app.settings')) localStorage.setItem('app.settings', JSON.stringify(v))
  }, s)
}
/** How many pixels of the scene's canvas are not background: proves the art really drew something. */
async function inkedPixels(page: Page, testId: string) {
  return page.getByTestId(testId).locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')
    if (!ctx || !c.width) return 0
    const d = ctx.getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++
    return n
  })
}

test.describe('start-up modes', () => {
  test.beforeEach(async ({ page, request }) => {
    await request.post(`${API}/api/sample-portfolio`)
    await useFakeCamera(page)
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 80 })
  })
  test.afterEach(async ({ request }) => {
    await request.delete(`${API}/api/sample-portfolio`)
  })

  test('the header has a Gestures button that turns the camera on from any page', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('gesture-header-start').click()
    await expect(page.getByTestId('gesture-indicator')).toContainText('Camera on')
    await page.getByRole('button', { name: 'Stop the camera' }).click()
    await expect(page.getByTestId('gesture-header-start')).toBeVisible()
  })

  test('camera mode: chosen once in Settings, the camera is on every time the app opens', async ({ page }) => {
    await page.goto('/settings')
    const card = page.getByRole('region', { name: 'How you use the app' }).or(page.locator('[aria-labelledby="input-title"]'))
    await expect(card).toContainText('Start-up mode')
    await card.getByRole('button', { name: /Camera gestures/ }).click()
    await expect(page.getByTestId('gesture-indicator')).toContainText('Camera on') // starts now, too
    await page.goto('/')
    await expect(page.getByTestId('gesture-indicator')).toContainText('Camera on') // and at the next opening
    // Stop wins for this visit
    await page.getByRole('button', { name: 'Stop the camera' }).click()
    await expect(page.getByTestId('gesture-indicator')).toHaveCount(0)
  })

  test('voice mode: the A key opens Ask already listening, and says why', async ({ page }) => {
    await installFakeVoice(page)
    await presetSettings(page, { inputMode: 'voice' })
    await page.goto('/')
    await page.keyboard.press('a')
    await expect(page.getByRole('dialog', { name: 'Ask' })).toBeVisible()
    await expect(page.getByTestId('voice-first-note')).toBeVisible()
    await expect.poll(() => page.evaluate(() => (window as unknown as { __voice: { recognitions: { started: boolean }[] } }).__voice.recognitions.some((r) => r.started))).toBe(true)
  })
})

test.describe('art styles', () => {
  test.beforeEach(async ({ request }) => {
    await request.post(`${API}/api/sample-portfolio`)
  })
  test.afterEach(async ({ request }) => {
    await request.delete(`${API}/api/sample-portfolio`)
  })

  test('Expressive: Home gets an animated banner that really draws, can be paused, and stays out of the accessibility tree', async ({ page }) => {
    await presetSettings(page, { art: 'expressive' })
    await page.goto('/')
    const hero = page.getByTestId('magic-hero')
    await expect(hero).toBeVisible()
    await expect.poll(() => inkedPixels(page, 'magic-hero'), { timeout: 10_000 }).toBeGreaterThan(500)
    await expect(hero.locator('canvas')).toHaveAttribute('aria-hidden', 'true')
    await page.getByTestId('magic-hero-pause').click()
    await expect(page.getByTestId('magic-hero-pause')).toHaveAttribute('aria-pressed', 'true')
    await expectNoSidewaysScroll(page)
    // the four Home blocks are all still there, below it
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  })

  test('Expressive with reduced motion: one still frame and no Pause button', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await presetSettings(page, { art: 'expressive' })
    await page.goto('/')
    await expect.poll(() => inkedPixels(page, 'magic-hero'), { timeout: 10_000 }).toBeGreaterThan(500)
    await expect(page.getByTestId('magic-hero-pause')).toHaveCount(0)
  })

  test('Off: no art at all, the brand is plain text', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await presetSettings(page, { art: 'off' })
    await page.goto('/')
    await expect(page.getByTestId('ascii-wordmark')).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Main' })).toContainText('PSX Briefing')
    await expect(page.getByTestId('magic-hero')).toHaveCount(0)
  })

  test('the art scene code is fetched only with Expressive', async ({ page }) => {
    const fetched: string[] = []
    page.on('request', (r) => fetched.push(r.url()))
    await page.goto('/')
    await settle(page)
    expect(fetched.filter((u) => /ascii-magic|psx-constellation|northern-lights|mountain-sunrise/.test(u))).toEqual([])
  })
})

// ------------------------------------------------------------------ audits and screenshots
const VARIANTS = [
  { id: 'desktop-light', size: { width: 1440, height: 900 }, scheme: 'light' as const },
  { id: 'desktop-dark', size: { width: 1440, height: 900 }, scheme: 'dark' as const },
  { id: 'mobile-light', size: { width: 390, height: 844 }, scheme: 'light' as const },
  { id: 'mobile-dark', size: { width: 390, height: 844 }, scheme: 'dark' as const },
]

/** Make the page's clock read `iso` while still ticking (freezing it would also freeze the page's own animations). */
async function shiftClock(page: Page, iso: string) {
  await page.addInitScript((target) => {
    const offset = new Date(target).getTime() - Date.now()
    const Real = Date
    const now = () => Real.now() + offset
    class Shifted extends Real {
      constructor(...a: unknown[]) {
        if (a.length === 0) super(now())
        else super(...(a as [number]))
      }
      static now() {
        return now()
      }
    }
    ;(window as unknown as { Date: DateConstructor }).Date = Shifted as DateConstructor
  }, iso)
}

async function shot(page: Page, name: string, id: string, full = false) {
  await settle(page)
  await page.waitForTimeout(1200) // the scenes draw a few frames
  await expectNoSidewaysScroll(page)
  await page.screenshot({ path: `e2e/screenshots/modes/${name}-${id}.png`, fullPage: full })
}

for (const v of VARIANTS) {
  test.describe(`screens ${v.id}`, () => {
    test.use({ viewport: v.size, colorScheme: v.scheme })
    test.beforeEach(async ({ page, request }) => {
      await request.post(`${API}/api/sample-portfolio`)
      await useFakeCamera(page)
      await installFakeSpeech(page, { voices: VOICES, msPerWord: 400 })
    })
    test.afterEach(async ({ request }) => {
      await request.delete(`${API}/api/sample-portfolio`)
    })

    test('settings, home banners, 404 and briefing in Expressive; axe clean', async ({ page }) => {
      test.setTimeout(120_000)
      await presetSettings(page, { art: 'expressive' })
      await page.goto('/settings')
      await page.locator('[aria-labelledby="input-title"]').scrollIntoViewIfNeeded()
      await shot(page, 'settings-modes', v.id)
      await page.locator('#art-label').scrollIntoViewIfNeeded()
      await shot(page, 'settings-art', v.id)
      expectClean(await audit(page, 'settings expressive'))

      // the three Home banners: before the open, market hours, after the close (Karachi time)
      for (const [label, iso] of [['sunrise', '2026-12-07T03:30:00Z'], ['market', '2026-12-07T06:00:00Z'], ['evening', '2026-12-07T13:00:00Z']] as const) {
        await shiftClock(page, iso)
        await page.goto('/')
        await expect(page.getByTestId('magic-hero')).toBeVisible()
        await expect.poll(() => inkedPixels(page, 'magic-hero'), { timeout: 10_000 }).toBeGreaterThan(500)
        await shot(page, `home-${label}`, v.id)
      }
      expectClean(await audit(page, 'home expressive'))

      await page.goto('/no-such-page')
      await expect(page.getByTestId('magic-404')).toBeVisible()
      await shot(page, 'not-found', v.id)

      await page.goto('/')
      await page.getByRole('button', { name: /Play briefing/ }).first().click()
      // The pulse strip runs on wider screens only: on a phone the player is already full (BriefingPanel).
      if (v.size.width >= 640) await expect(page.getByTestId('magic-briefing')).toBeVisible({ timeout: 15_000 })
      else {
        await expect(page.getByText(/Playing/).first()).toBeVisible({ timeout: 15_000 })
        await expect(page.getByTestId('magic-briefing')).toBeHidden()
      }
      await shot(page, 'briefing-playing', v.id)
    })
  })
}

test.describe('first-run intro in Expressive', () => {
  test.use({ introSeen: false, viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
  test('shows PSX in embers', async ({ page }) => {
    await presetSettings(page, { art: 'expressive' })
    await page.goto('/welcome')
    await page.getByTestId('welcome-enter').click()
    await expect(page.getByTestId('magic-intro')).toBeVisible()
    await expect.poll(() => inkedPixels(page, 'magic-intro'), { timeout: 10_000 }).toBeGreaterThan(500)
    await shot(page, 'intro', 'desktop-dark')
  })
})

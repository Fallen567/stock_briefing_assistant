/** Phase 11: camera gestures, end to end. No real camera: the page is told to use the test frame source, and the
 * test feeds SYNTHETIC hand-tracking frames (pose, confidence, wrist position) the way MediaPipe would report them. */
import type { Locator, Page } from '@playwright/test'
import { API, expect, test } from './helpers.ts'
import { installFakeSpeech, VOICES } from './fakeSpeech.ts'
import { audit, expectClean, settle } from './a11y.ts'

type Frame = { t: number; hand: boolean; gesture: string; score: number; wrist?: { x: number; y: number }; tip?: { x: number; y: number } }
let clock = 0

async function useFakeCamera(page: Page) {
  await page.addInitScript(() => {
    ;(window as unknown as { __psxFakeGestures: boolean }).__psxFakeGestures = true
  })
}

/** Send frames at 30 a second of test time (the engine only looks at the frames' own timestamps). */
async function feed(page: Page, frames: Omit<Frame, 't'>[]) {
  const timed = frames.map((f) => ({ ...f, t: (clock += 1000 / 30) }))
  await page.evaluate((list) => {
    const send = (window as unknown as { __psxGestureFeed?: (f: unknown) => void }).__psxGestureFeed
    if (!send) throw new Error('camera gestures are not on')
    list.forEach((f) => send(f))
  }, timed)
}
const hold = (gesture: string, n = 35) => Array.from({ length: n }, () => ({ hand: true, gesture, score: 0.9, wrist: { x: 0.5, y: 0.5 } }))
/** The hand moves to the user's right: the camera's x falls (it sees the user mirrored). */
const swipeRight = () => Array.from({ length: 8 }, (_, i) => ({ hand: true, gesture: 'open_palm', score: 0.9, wrist: { x: 0.75 - i * 0.06, y: 0.5 } }))
const swipeLeft = () => Array.from({ length: 8 }, (_, i) => ({ hand: true, gesture: 'open_palm', score: 0.9, wrist: { x: 0.25 + i * 0.06, y: 0.5 } }))
const noHand = (n = 45) => Array.from({ length: n }, () => ({ hand: false, gesture: 'none', score: 0 })) // also waits out the cooldown

/** Rest the finger on the middle of an element: the inverse of pointerPosition() in lib/gestures/pointer.ts. */
async function pointAt(page: Page, target: Locator, n = 32) {
  const b = (await target.boundingBox())!
  const { width, height } = page.viewportSize()!
  const tip = { x: 1 - 0.12 - (0.76 * (b.x + b.width / 2)) / (width - 1), y: 0.08 + (0.7 * (b.y + b.height / 2)) / (height - 1) }
  await feed(page, Array.from({ length: n }, () => ({ hand: true, gesture: 'pointing_up', score: 0.9, wrist: { x: 0.5, y: 0.6 }, tip })))
}
/** A fist that opens (or an open hand that closes) quickly: two frames in between are half-open. */
const shape = (gesture: string, n: number) => Array.from({ length: n }, () => ({ hand: true, gesture, score: 0.9, wrist: { x: 0.5, y: 0.5 } }))
const openFast = () => [...shape('closed_fist', 6), ...shape('none', 2), ...shape('open_palm', 6)]
const closeFast = () => [...shape('open_palm', 6), ...shape('none', 2), ...shape('closed_fist', 6)]
const openSlowly = () => [...shape('closed_fist', 6), ...shape('none', 20), ...shape('open_palm', 6)]

async function turnOn(page: Page) {
  await page.getByTestId('gesture-switch').click()
  await expect(page.getByTestId('gesture-indicator')).toContainText('Camera on')
}

test.describe('camera gestures', () => {
  test.beforeEach(async ({ page, request }) => {
    clock = 0
    await request.post(`${API}/api/sample-portfolio`)
    await useFakeCamera(page)
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 80 })
  })
  test.afterEach(async ({ request }) => {
    await request.delete(`${API}/api/sample-portfolio`)
  })

  test('off by default, switched on in Settings, with a visible indicator and a Stop button', async ({ page }) => {
    await page.goto('/settings')
    await expect(page.getByTestId('gesture-indicator')).toHaveCount(0)
    const sw = page.getByTestId('gesture-switch')
    await expect(sw).toHaveAttribute('aria-checked', 'false')
    await expect(page.getByRole('table', { name: /What each gesture does/ })).toContainText('Open palm, hold still')
    await turnOn(page)
    await expect(sw).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('gesture-pose')).toHaveText('Show your hand')
    await page.getByRole('button', { name: 'Stop the camera' }).click()
    await expect(page.getByTestId('gesture-indicator')).toHaveCount(0)
    await expect(sw).toHaveAttribute('aria-checked', 'false')
  })

  test('a held open palm plays and pauses the briefing; a passing hand does nothing', async ({ page }) => {
    await page.goto('/settings')
    await turnOn(page)
    const panel = page.getByRole('region', { name: 'Audio briefing', exact: true })
    await feed(page, hold('open_palm', 8)) // a quarter of a second: not held long enough
    await expect(page.getByTestId('gesture-pose')).toHaveText('Open palm: hold still')
    await feed(page, noHand())
    await expect(panel).toHaveCount(0)

    await feed(page, hold('open_palm'))
    await expect(panel.getByRole('status')).toContainText('Playing')
    await expect(page.getByText('Gesture: Briefing playing.')).toBeVisible()
    await feed(page, noHand())
    await feed(page, hold('open_palm'))
    await expect(panel.getByRole('status')).toContainText('Paused')
  })

  test('swipes move between pages, or between briefing sections while it is open', async ({ page }) => {
    await page.goto('/settings')
    await turnOn(page)
    await feed(page, swipeRight()) // Settings is last: next wraps to Home
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByText('Swipe: Opened Home.')).toBeVisible()
    await feed(page, noHand())
    await feed(page, swipeLeft())
    await expect(page).toHaveURL(/\/settings$/)
    await expect(page.getByTestId('gesture-indicator')).toContainText('Camera on') // still on after moving

    await feed(page, noHand())
    await feed(page, hold('open_palm'))
    const panel = page.getByRole('region', { name: 'Audio briefing', exact: true })
    await expect(panel.getByRole('status')).toContainText('Playing')
    await feed(page, noHand())
    await feed(page, swipeRight())
    await expect(page.getByText('Swipe: Next briefing section.')).toBeVisible()
    await expect(page).toHaveURL(/\/settings$/) // the page did not change
  })

  test('on Market a swipe turns the 3D terrain instead of changing page', async ({ page, allowConsole }) => {
    allowConsole.push(/GL Driver Message.*GPU stall due to ReadPixels/)
    await page.goto('/market')
    await page.getByTestId('terrain').scrollIntoViewIfNeeded()
    await page.getByTestId('gesture-header-start').click()
    await expect(page.getByTestId('gesture-indicator')).toContainText('Camera on')
    await page.getByRole('button', { name: 'Close the gesture rules' }).click()
    await feed(page, swipeRight())
    await expect(page.getByText('Swipe: Turned the 3D market.')).toBeVisible()
    await expect(page).toHaveURL(/\/market$/)
  })

  test('pointing on a stock page asks about that stock ("this one")', async ({ page }) => {
    await page.goto('/stock/OGDC')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('OGDC')
    await page.keyboard.press('Control+k')
    await page.getByRole('combobox').fill('camera')
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('gesture-indicator')).toContainText('Camera on')
    await feed(page, hold('pointing_up'))
    const ask = page.getByRole('dialog', { name: 'Ask' })
    await expect(ask).toBeVisible()
    await expect(ask.getByText(/\(OGDC\) last traded at/)).toBeVisible()
  })

  test('the camera-on state passes the accessibility audit (light and dark)', async ({ page }) => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.goto('/settings')
      await turnOn(page)
      await feed(page, hold('open_palm', 15)) // the hold ring half full
      await settle(page)
      expectClean(await audit(page, `gestures-on-${scheme}`))
      await page.getByRole('button', { name: 'Stop the camera' }).click()
    }
  })

  test('thumbs up presses the focused button', async ({ page }) => {
    await page.goto('/settings')
    await turnOn(page)
    const shortcuts = page.getByRole('switch', { name: /Shortcuts/ })
    const before = await shortcuts.getAttribute('aria-checked')
    await shortcuts.focus()
    await feed(page, hold('thumb_up'))
    await expect(shortcuts).not.toHaveAttribute('aria-checked', before ?? '')
    await expect(page.getByText(/Gesture: Pressed “Shortcuts/)).toBeVisible()
  })

  test('the rules show when the camera turns on, light up the pose being made, and can be turned off', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('gesture-header-start').click()
    const rules = page.getByRole('region', { name: 'Hand gestures' })
    await expect(rules).toContainText('Fist, then open fast')
    await feed(page, hold('open_palm', 10))
    await expect(rules.locator('li[data-active="true"]')).toContainText('Open palm')
    await rules.getByRole('checkbox').uncheck()
    await rules.getByRole('button', { name: 'Close the gesture rules' }).click()
    await expect(rules).toHaveCount(0)
    await page.reload()
    await page.getByTestId('gesture-header-start').click()
    await expect(page.getByTestId('gesture-indicator')).toContainText('Camera on')
    await expect(rules).toHaveCount(0)
    await page.getByTestId('gesture-rules-toggle').click() // always one press away
    await expect(rules).toBeVisible()
  })

  test('the pointer selects any control, and a thumbs up presses it', async ({ page }) => {
    await page.goto('/settings')
    await turnOn(page)
    await page.getByRole('button', { name: 'Close the gesture rules' }).click()
    const link = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Holdings' })
    await pointAt(page, link)
    await expect(page.getByTestId('gesture-selected')).toHaveText('Thumbs up to press Holdings')
    await expect(page).toHaveURL(/settings$/) // selecting alone presses nothing
    await feed(page, noHand())
    await feed(page, hold('thumb_up'))
    await expect(page).toHaveURL(/holdings$/)

    // Inside an open window too, and only there.
    await feed(page, noHand())
    await pointAt(page, page.getByRole('button', { name: 'Add holding' }).first())
    await feed(page, noHand())
    await feed(page, hold('thumb_up'))
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await page.waitForTimeout(400) // the window's opening movement
    await feed(page, noHand())
    await feed(page, swipeRight())
    await expect(page).toHaveURL(/holdings$/)
    await feed(page, noHand())
    await pointAt(page, dialog.getByRole('button', { name: 'Close', exact: true }))
    await feed(page, noHand())
    await feed(page, hold('thumb_up'))
    await expect(dialog).toHaveCount(0)
  })

  test('the pointer changes a list and opens a portfolio stock', async ({ page, allowConsole }) => {
    allowConsole.push(/GL Driver Message.*GPU stall due to ReadPixels/)
    await page.goto('/portfolio')
    await page.getByTestId('gesture-header-start').click()
    await page.getByRole('button', { name: 'Close the gesture rules' }).click()
    const list = page.getByLabel('Sort by')
    if (await list.isVisible()) {
      await list.scrollIntoViewIfNeeded()
      const before = await list.inputValue()
      await list.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await pointAt(page, list)
      await feed(page, noHand())
      await feed(page, hold('thumb_up'))
      await expect(list).not.toHaveValue(before)
      await feed(page, noHand())
    }
    const tile = page.locator('[data-tile]').first()
    const symbol = await tile.getAttribute('data-symbol')
    await tile.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await pointAt(page, tile)
    await feed(page, noHand())
    await feed(page, hold('thumb_up'))
    await expect(page).toHaveURL(new RegExp(`/stock/${symbol}$`))
  })

  test('a fist opening fast scrolls down, closing fast scrolls up, a slow change does nothing', async ({ page }) => {
    await page.goto('/settings')
    await turnOn(page)
    await page.evaluate(() => window.scrollTo(0, 0))
    await feed(page, openSlowly())
    await page.waitForTimeout(400)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    await feed(page, noHand())
    await feed(page, openFast())
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300)
    const panel = page.getByRole('region', { name: 'Audio briefing', exact: true })
    await feed(page, shape('open_palm', 40)) // keeping the hand open afterwards does not play the briefing
    await expect(panel).toHaveCount(0)
    await page.waitForTimeout(500)
    await feed(page, noHand())
    await feed(page, closeFast())
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(50)
  })

  test('the rules panel, light and dark, desktop and phone (screenshots)', async ({ page }) => {
    for (const [scheme, width, height] of [['light', 1440, 900], ['dark', 390, 844], ['dark', 1440, 900], ['light', 390, 844]] as const) {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme: scheme })
      await page.goto('/')
      await page.getByTestId('gesture-header-start').click()
      await expect(page.getByTestId('gesture-rules')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Gesture rules', exact: true })).toHaveAttribute('aria-expanded', 'true')
      expect(await page.locator('.market-tools').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      await pointAt(page, page.getByRole('navigation', { name: 'Main' }).filter({ visible: true }).getByRole('link', { name: 'Portfolio' }), 15)
      await settle(page)
      await page.screenshot({ path: `e2e/screenshots/gestures-rules-${scheme}-${width}.png` })
      expectClean(await audit(page, `gesture-rules-${scheme}-${width}`))
    }
  })
})

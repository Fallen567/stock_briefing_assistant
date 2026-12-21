/** Phase 11: camera gestures, end to end. No real camera: the page is told to use the test frame source, and the
 * test feeds SYNTHETIC hand-tracking frames (pose, confidence, wrist position) the way MediaPipe would report them. */
import type { Page } from '@playwright/test'
import { API, expect, test } from './helpers.ts'
import { installFakeSpeech, VOICES } from './fakeSpeech.ts'
import { audit, expectClean, settle } from './a11y.ts'

type Frame = { t: number; hand: boolean; gesture: string; score: number; wrist?: { x: number; y: number } }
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
const hold = (gesture: string, n = 25) => Array.from({ length: n }, () => ({ hand: true, gesture, score: 0.9, wrist: { x: 0.5, y: 0.5 } }))
/** The hand moves to the user's right: the camera's x falls (it sees the user mirrored). */
const swipeRight = () => Array.from({ length: 8 }, (_, i) => ({ hand: true, gesture: 'open_palm', score: 0.9, wrist: { x: 0.75 - i * 0.06, y: 0.5 } }))
const swipeLeft = () => Array.from({ length: 8 }, (_, i) => ({ hand: true, gesture: 'open_palm', score: 0.9, wrist: { x: 0.25 + i * 0.06, y: 0.5 } }))
const noHand = (n = 45) => Array.from({ length: n }, () => ({ hand: false, gesture: 'none', score: 0 })) // also waits out the cooldown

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
      await feed(page, hold('open_palm', 10)) // the hold ring half full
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
})

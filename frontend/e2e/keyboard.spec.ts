/**
 * Phase 9: keyboard-only checks (no mouse anywhere): the skip link, a visible and unobscured focus indicator on every
 * stop of every page, a logical order, no traps, dialogs that trap and return focus, charts and grids, route changes
 * that update the title and tell a screen reader, and the whole core task flow with the keyboard alone.
 */
import type { Page } from '@playwright/test'
import { installFakeSpeech, VOICES } from './fakeSpeech.ts'
import { API, expect, test } from './helpers.ts'
import { describeFocus, ready, tabTo, walkTabs } from './kb.ts'

const sample = (request: import('@playwright/test').APIRequestContext) => request.post(`${API}/api/sample-portfolio`)

const ROUTES = [
  { path: '/', title: 'Today' },
  { path: '/portfolio', title: 'Portfolio' },
  { path: '/portfolio?view=relationships', title: 'Portfolio' },
  { path: '/portfolio?view=notices', title: 'Portfolio' },
  { path: '/holdings', title: 'Holdings' },
  { path: '/settings', title: 'Settings' },
  { path: '/stock/OGDC', title: 'OGDC' },
  { path: '/study', title: 'Usability study' },
  { path: '/nowhere', title: 'Page not found' },
]

test.describe('with the sample portfolio', () => {
  test.beforeEach(async ({ request }) => {
    await sample(request)
  })

  test('the skip link is the first stop, appears on focus, and moves focus to the main content', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    await page.keyboard.press('Tab')
    const link = page.getByRole('link', { name: 'Skip to main content' })
    await expect(link).toBeFocused()
    await expect(link).toBeVisible()
    const box = await link.boundingBox()
    expect(box!.y).toBeGreaterThanOrEqual(0)
    await page.keyboard.press('Enter')
    await expect(page.locator('#main')).toBeFocused()
    // The next Tab starts inside the page content, not back in the navigation.
    await page.keyboard.press('Tab')
    const s = await describeFocus(page)
    expect(s?.inMain).toBe(true)
  })

  for (const r of ROUTES) {
    test(`tab order on ${r.path}: every stop has a name and a visible, unobscured focus indicator, and there is no trap`, async ({ page, allowConsole }) => {
      allowConsole.push(/Failed to load resource/)
      allowConsole.push(/GL Driver Message.*GPU stall due to ReadPixels/)
      await page.goto(r.path)
      await ready(page)
      // Come to rest at the very top, as a keyboard user starting a fresh page would.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      const stops = await walkTabs(page, 140)
      expect(stops.length, 'there must be focusable controls').toBeGreaterThanOrEqual(3)
      expect(stops.length, 'Tab must leave the page (no trap) before 140 presses').toBeLessThan(140)

      const problems: string[] = []
      stops.forEach((s, i) => {
        const id = `#${i + 1} ${s.tag}${s.role ? `[${s.role}]` : ''} "${s.name}"`
        if (!s.name) problems.push(`${id}: no accessible name`)
        if (!s.indicator) problems.push(`${id}: no visible focus indicator`)
        if (!s.unobscured) problems.push(`${id}: hidden under something else when focused`)
        if (s.tabindex > 0) problems.push(`${id}: positive tabindex`)
      })
      expect(problems, problems.join('\n')).toEqual([])

      // Logical order: inside the main content the stops go top to bottom (a little slack for items in the same row).
      const inMain = stops.filter((s) => s.inMain)
      inMain.forEach((s, i) => {
        if (i === 0) return
        // A new column starts at the top of its card, to the right of its sibling.
        const previous = inMain[i - 1].card
        if (previous && s.card && s.card.left >= previous.right && Math.abs(previous.top - s.card.top) < 2) return
        expect(s.top, `"${s.name}" comes after "${inMain[i - 1].name}" in the tab order but sits higher on the page`).toBeGreaterThanOrEqual(inMain[i - 1].top - 60)
      })
      // The skip link is first.
      expect(stops[0].name).toBe('Skip to main content')
    })
  }

  test('route changes update the document title, tell a screen reader, and move focus to the page heading', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    await expect(page).toHaveTitle('Today · PSX Briefing')
    const announcer = page.getByTestId('route-announcer')
    await page.keyboard.press('g')
    await page.keyboard.press('p')
    await expect(page).toHaveTitle('Portfolio · PSX Briefing')
    await expect(announcer).toHaveText('Portfolio page')
    await expect(page.locator('main h1')).toBeFocused()
    await page.keyboard.press('g')
    await page.keyboard.press('s')
    await expect(page).toHaveTitle('Settings · PSX Briefing')
    await expect(announcer).toHaveText('Settings page')
    await expect(page.locator('main h1')).toBeFocused()
    await page.keyboard.press('g')
    await page.keyboard.press('o')
    await expect(page).toHaveTitle('Holdings · PSX Briefing')
    await expect(announcer).toHaveText('Holdings page')
    // A stock page (lazy loaded, loads its data first) is announced by its symbol.
    await page.keyboard.press('Control+k')
    await page.getByTestId('palette-input').fill('OGDC')
    await expect(page.getByRole('option').first()).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page).toHaveTitle('OGDC · PSX Briefing')
    await expect(announcer).toHaveText('OGDC page')
    await expect(page.locator('main h1')).toBeFocused()
    // Browser Back is a route change too.
    await page.goBack()
    await expect(page).toHaveTitle('Holdings · PSX Briefing')
    await expect(announcer).toHaveText('Holdings page')
  })

  test('headings and landmarks: one h1, no skipped levels, one main, a labelled navigation, a banner', async ({ page, allowConsole }) => {
    allowConsole.push(/Failed to load resource/)
    for (const r of ROUTES) {
      await page.goto(r.path)
      await ready(page)
      await page.waitForTimeout(400)
      const info = await page.evaluate(() => {
        const heads = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')]
          .filter((h) => (h as HTMLElement).offsetParent !== null || getComputedStyle(h).position === 'fixed' || h.closest('.sr-only'))
          .map((h) => ({ level: Number(h.tagName[1]), text: (h.textContent ?? '').trim().slice(0, 40) }))
        const visibleNav = [...document.querySelectorAll('nav')].filter((n) => getComputedStyle(n).display !== 'none')
        return {
          heads,
          mains: document.querySelectorAll('main').length,
          banners: [...document.querySelectorAll('header')].filter((h) => !h.closest('main, section, article')).length,
          navs: visibleNav.map((n) => n.getAttribute('aria-label') ?? ''),
        }
      })
      expect(info.heads.filter((h) => h.level === 1), `${r.path}: exactly one h1`).toHaveLength(1)
      expect(info.heads[0].level, `${r.path}: the first heading is the h1`).toBe(1)
      info.heads.forEach((h, i) => {
        if (i > 0) expect(h.level - info.heads[i - 1].level, `${r.path}: "${h.text}" skips a heading level`).toBeLessThanOrEqual(1)
      })
      expect(info.mains, `${r.path}: one main landmark`).toBe(1)
      expect(info.banners, `${r.path}: a header landmark`).toBeGreaterThanOrEqual(1)
      expect(info.navs.filter((n) => n === 'Main'), `${r.path}: exactly one visible "Main" navigation`).toHaveLength(1)
      expect(info.navs.filter((n) => !n), `${r.path}: every navigation has a name`).toHaveLength(0)
    }
  })
})

/** Opens a dialog with the keyboard, checks that Tab and Shift+Tab never leave it, then Escape returns focus to the opener. */
async function dialogTrap(page: Page, opener: () => Promise<void>, dialogName: string | RegExp, returnsTo: () => ReturnType<Page['locator']>) {
  await opener()
  const dialog = page.getByRole('dialog', { name: dialogName })
  await expect(dialog).toBeVisible()
  const inside = () => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))
  expect(await inside(), 'focus starts inside the dialog').toBe(true)
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab')
    expect(await inside(), `Tab #${i + 1} stayed inside`).toBe(true)
  }
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Shift+Tab')
    expect(await inside(), `Shift+Tab #${i + 1} stayed inside`).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(returnsTo()).toBeFocused()
}

test.describe('dialogs trap focus and give it back', () => {
  test.beforeEach(async ({ request }) => {
    await sample(request)
  })

  test('add holding (opened with Enter on its button)', async ({ page }) => {
    await page.goto('/holdings')
    await ready(page)
    const button = page.getByRole('button', { name: 'Add holding' }).first()
    await dialogTrap(page, async () => { await button.focus(); await page.keyboard.press('Enter') }, 'Add a holding', () => button)
  })
  test('edit holding', async ({ page }) => {
    await page.goto('/holdings')
    const edit = page.getByRole('button', { name: /Edit OGDC/ })
    await dialogTrap(page, async () => { await edit.focus(); await page.keyboard.press('Enter') }, 'Edit OGDC', () => edit)
  })
  test('import CSV', async ({ page }) => {
    await page.goto('/holdings')
    const b = page.getByRole('button', { name: 'Import CSV' })
    await dialogTrap(page, async () => { await b.focus(); await page.keyboard.press('Enter') }, 'Import from CSV', () => b)
  })
  test('reset settings', async ({ page }) => {
    await page.goto('/settings')
    const b = page.getByTestId('reset-settings')
    await dialogTrap(page, async () => { await b.focus(); await page.keyboard.press('Space') }, 'Reset all settings?', () => b)
  })
  test('keyboard shortcuts (opened with ?)', async ({ page }) => {
    await page.goto('/settings')
    await ready(page)
    await dialogTrap(page, async () => { await page.keyboard.press('?') }, 'Keyboard shortcuts', () => page.locator('#main'))
  })
  test('search / command palette (Ctrl+K)', async ({ page }) => {
    await page.goto('/holdings')
    await ready(page)
    await dialogTrap(page, async () => { await page.keyboard.press('Control+k') }, /Search|Go to|Command/, () => page.locator('#main'))
  })
  test('Ask sheet (opened with the Ask button)', async ({ page }) => {
    await page.goto('/')
    const ask = page.getByRole('button', { name: 'Ask', exact: true })
    await dialogTrap(page, async () => { await ask.focus(); await page.keyboard.press('Enter') }, 'Ask', () => ask)
  })
  test('study: stop confirmation and delete confirmation', async ({ page }) => {
    await page.goto('/study')
    await page.keyboard.press('Tab') // skip link
    const yes = page.getByTestId('study-consent-yes')
    await yes.focus()
    await page.keyboard.press('Enter')
    const del = page.getByTestId('study-delete')
    await dialogTrap(page, async () => { await del.focus(); await page.keyboard.press('Enter') }, 'Delete all study data?', () => del)
  })
})

test.describe('charts and grids are keyboard operable', () => {
  test.beforeEach(async ({ request }) => {
    await sample(request)
  })

  test('treemap: one tab stop, arrows move between tiles and announce them, Enter opens the stock', async ({ page }) => {
    await page.goto('/portfolio')
    const group = page.getByRole('group', { name: /stocks in \d+ sectors/ })
    await expect(group).toBeVisible()
    const tiles = group.getByRole('link')
    expect(await tiles.evaluateAll((els) => els.filter((e) => (e as HTMLElement).tabIndex === 0).length)).toBe(1)
    await tiles.locator('xpath=self::*[@tabindex="0"]').focus()
    const first = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
    await page.keyboard.press('ArrowRight')
    const second = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
    expect(second).not.toBe(first)
    await expect(page.locator('main [role="status"]').filter({ hasText: /% of your portfolio/ })).toContainText((second ?? '').split(':')[0].split(',')[0].slice(0, 3))
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/stock\/[A-Z]+/)
  })

  test('stock chart: focusable, arrow keys step through points and announce each, table twin by keyboard', async ({ page }) => {
    await page.goto('/stock/OGDC')
    await expect(page.getByTestId('stock-price')).toBeVisible()
    const chart = page.getByTestId('stock-chart')
    await chart.focus()
    await page.keyboard.press('Home')
    const read = page.getByTestId('chart-readout')
    const a = await read.textContent()
    await page.keyboard.press('ArrowRight')
    const b = await read.textContent()
    expect(a).not.toBe(b)
    await expect(page.locator('main [role="status"]').filter({ hasText: /Rs/ }).first()).toBeVisible()
    // The "Show as table" toggle is reachable and works with Enter.
    const toggle = page.getByRole('button', { name: 'Show as table' }).first()
    await toggle.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('table').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Show as chart' }).first()).toBeFocused()
  })

  test('notices calendar: one tab stop, arrows move by day and week', async ({ page }) => {
    await page.goto('/portfolio?view=notices')
    await expect(page.getByTestId('cal-honesty')).toBeVisible()
    const grid = page.getByRole('grid', { name: /Notices published in/ })
    await expect(grid).toBeVisible()
    const stop = grid.locator('[tabindex="0"]').first()
    await stop.focus()
    // The first notice may be in the last week. Move within the displayed month.
    const days = grid.getByTestId('day-cell')
    const count = await days.count()
    const start = await days.evaluateAll(nodes => nodes.indexOf(document.activeElement as HTMLElement))
    expect(start).toBeGreaterThanOrEqual(0)
    const next = start + 1 < count ? start + 1 : start - 1
    await page.keyboard.press(next > start ? 'ArrowRight' : 'ArrowLeft')
    await expect(days.nth(next)).toBeFocused()
    const week = next + 7 < count ? next + 7 : next - 7
    await page.keyboard.press(week > next ? 'ArrowDown' : 'ArrowUp')
    await expect(days.nth(week)).toBeFocused()
    await expect(grid.locator('[tabindex="0"]')).toHaveCount(1)
  })
})

test('popovers: open with Enter, close with Escape, focus returns to the (i) button', async ({ page, request }) => {
  await sample(request)
  await page.goto('/')
  const trigger = page.getByRole('region', { name: 'Needs attention' }).getByRole('button', { name: 'Which checks are waiting' })
  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.popover-content')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.popover-content')).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('the whole core task flow with the keyboard alone: add a holding, play the briefing, ask, open a stock, change a setting', async ({ page }) => {
  test.setTimeout(120_000)
  await installFakeSpeech(page, { voices: VOICES, msPerWord: 15 })
  await page.goto('/')
  await expect(page.getByText('Add your first holding')).toBeVisible()

  // 1. Add a holding: "/" opens the form, the company list is a combobox, Tab moves between fields, Enter saves.
  await page.keyboard.press('/')
  const dialog = page.getByRole('dialog', { name: 'Add a holding' })
  await expect(dialog.getByRole('combobox', { name: 'Company' })).toBeFocused()
  await page.keyboard.type('lucky cem')
  await expect(dialog.getByRole('option').first()).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(dialog.getByLabel('Number of shares')).toBeFocused()
  await page.keyboard.type('25')
  await page.keyboard.press('Tab')
  await expect(dialog.getByLabel('Buy date')).toBeFocused()
  await page.keyboard.type('06022025') // a date field takes month, day, year (three segments)
  await tabTo(page, (s) => s.name.startsWith('Buy price'), 4) // past the calendar button the browser adds to a date field
  await expect(dialog.getByLabel('Buy price per share (Rs)')).toBeFocused()
  await page.keyboard.type('350')
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(page.getByText(/Your first holding is in/)).toBeVisible()

  // 2. Play the briefing with the key, then reach Pause and the transcript by Tab.
  await page.keyboard.press('g')
  await page.keyboard.press('h')
  await expect(page).toHaveTitle('Today · PSX Briefing')
  await page.keyboard.press('b')
  const panel = page.getByRole('region', { name: 'Audio briefing', exact: true })
  await expect(panel.getByRole('status')).toContainText('Playing')
  const transcript = panel.getByRole('button', { name: 'Transcript' })
  await tabTo(page, (s) => s.name.startsWith('Transcript'), 60)
  await expect(transcript).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('transcript')).toBeVisible()
  await page.keyboard.press('Escape') // hides the transcript, then stops
  await page.keyboard.press('Escape')

  // 3. Ask with the key; typed question; the answer appears; Escape closes it.
  await page.keyboard.press('a')
  await expect(page.getByLabel('Type your question')).toBeFocused()
  await page.keyboard.type('how is my portfolio doing')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Ask' }).getByRole('region', { name: 'Answer' })).toContainText('Your portfolio is')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Ask' })).toBeHidden()

  // 4. Open a stock with Ctrl+K.
  await page.keyboard.press('Control+k')
  await page.getByTestId('palette-input').fill('LUCK')
  await expect(page.getByRole('option').first()).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/stock\/LUCK/)
  await expect(page).toHaveTitle('LUCK · PSX Briefing')

  // 5. Change a setting: go to Settings, Tab to "Reduce motion" and press Space.
  await page.keyboard.press('g')
  await page.keyboard.press('s')
  await expect(page).toHaveTitle('Settings · PSX Briefing')
  await expect(page.locator('main h1')).toBeFocused() // the page announced itself and put focus on its heading
  await tabTo(page, (s) => s.name.startsWith('115%'), 60)
  await page.keyboard.press('Space')
  await expect(page.locator('html')).toHaveAttribute('data-text', '115')
  await tabTo(page, (s) => s.name.startsWith('100%'), 4, true) // Shift+Tab back to the previous option
  await page.keyboard.press('Space')
  await expect(page.locator('html')).toHaveAttribute('data-text', '100')
})

/** Helpers for the Phase 9 keyboard-only and layout checks: walk the tab order and describe each stop. */
import { expect, type Page } from '@playwright/test'

export interface Stop {
  tag: string
  role: string
  name: string
  /** Where the focused element is, in page coordinates. */
  top: number
  left: number
  w: number
  h: number
  card?: { top: number; left: number; right: number }
  inMain: boolean
  /** A visible focus indicator: an outline, a box shadow, or a ring drawn inside the element (chart tiles). */
  indicator: boolean
  /** The centre of the element is not covered by something else (for example the sticky header or the bottom dock). */
  unobscured: boolean
  tabindex: number
  inDialog: boolean
}

/** Describes document.activeElement (run in the page). */
export function describeFocus(page: Page): Promise<Stop | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    if (!el || el === document.body || el === document.documentElement) return null
    const r = el.getBoundingClientRect()
    const card = el.closest('.workspace-card')?.getBoundingClientRect()
    const cs = getComputedStyle(el)
    const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0
    const shadow = cs.boxShadow !== 'none'
    const ring = el.querySelector('.tile-ring') ? parseFloat(getComputedStyle(el.querySelector('.tile-ring')!).opacity) > 0 : false
    const name =
      el.getAttribute('aria-label') ||
      (el.getAttribute('aria-labelledby') ? document.getElementById(el.getAttribute('aria-labelledby')!.split(' ')[0])?.textContent : '') ||
      (el as HTMLInputElement).labels?.[0]?.textContent ||
      el.textContent ||
      el.getAttribute('title') ||
      el.getAttribute('placeholder') ||
      ''
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    const hit = document.elementFromPoint(cx, cy)
    const unobscured = !!hit && (hit === el || el.contains(hit) || hit.contains(el))
    return {
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') ?? '',
      name: name.replace(/\s+/g, ' ').trim().slice(0, 70),
      top: r.top + window.scrollY,
      left: r.left,
      w: r.width,
      h: r.height,
      card: card && { top: card.top + window.scrollY, left: card.left, right: card.right },
      inMain: !!el.closest('main'),
      indicator: outline || shadow || ring,
      unobscured: r.width === 0 || r.height === 0 ? false : unobscured,
      tabindex: el.tabIndex,
      inDialog: !!el.closest('[role="dialog"]'),
    }
  })
}

/** Presses Tab up to `max` times, returning every stop (stops when focus leaves the page, i.e. goes back to the body). */
export async function walkTabs(page: Page, max = 120): Promise<Stop[]> {
  const stops: Stop[] = []
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    const s = await describeFocus(page)
    if (!s) break
    stops.push(s)
  }
  return stops
}

/** Tab until `match` is true for the focused element (names are read the way the page describes them). Fails if not found. */
export async function tabTo(page: Page, match: (s: Stop) => boolean, max = 80, backwards = false): Promise<Stop> {
  const seen: string[] = []
  for (let i = 0; i < max; i++) {
    await page.keyboard.press(backwards ? 'Shift+Tab' : 'Tab')
    const s = await describeFocus(page)
    seen.push(s ? `${s.tag} "${s.name}"` : 'nothing focused')
    if (s && match(s)) return s
  }
  throw new Error(`never reached the element with ${max} ${backwards ? 'Shift+' : ''}Tab presses; focus visited: ${seen.join(' > ')}`)
}

export async function ready(page: Page) {
  await expect(page.locator('main h1')).toBeVisible()
}

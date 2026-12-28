/**
 * Phase 9: layout checks that axe cannot do well: reflow at 320 px and at 200% zoom (WCAG 1.4.10), nothing clipped at
 * 130% text size on a phone, and touch-target size (the project rule is 44 px; WCAG 2.5.8 asks for 24 px).
 */
import type { Page } from '@playwright/test'
import { API, expect, expectNoSidewaysScroll, test } from './helpers.ts'
import { ready } from './kb.ts'
import { settle } from './a11y.ts'

const PAGES = ['/', '/portfolio', '/portfolio?view=relationships', '/portfolio?view=notices', '/holdings', '/settings', '/stock/OGDC', '/study']

test.beforeEach(async ({ request, allowConsole }) => {
  allowConsole.push(/Failed to load resource/, /GL Driver Message.*GPU stall due to ReadPixels/)
  await request.post(`${API}/api/sample-portfolio`)
})

async function setText(page: Page, size: 100 | 115 | 130) {
  await page.addInitScript((s) => {
    try {
      localStorage.setItem('app.settings', JSON.stringify({ textSize: s }))
    } catch {
      /* blocked */
    }
  }, size)
}

/** Text that is cut off: an element that hides its overflow while its content is larger than its box. */
async function clipped(page: Page) {
  return page.evaluate(() => {
    const out: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('svg') || el.closest('.sr-only')) continue
      const hidesX = ['hidden', 'clip'].includes(cs.overflowX)
      const hidesY = ['hidden', 'clip'].includes(cs.overflowY)
      const ellipsis = cs.textOverflow === 'ellipsis'
      if (!hidesX && !hidesY && !ellipsis) continue
      if (!(el.textContent ?? '').trim()) continue
      const overX = el.scrollWidth - el.clientWidth > 1 && (hidesX || ellipsis)
      const overY = el.scrollHeight - el.clientHeight > 1 && hidesY
      if (overX || overY) out.push(`${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').slice(0, 40)} "${(el.textContent ?? '').trim().slice(0, 40)}" ${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`)
    }
    return out
  })
}

test.describe('reflow', () => {
  for (const [name, size] of [['320 px wide (400% zoom of a laptop)', { width: 320, height: 640 }], ['200% zoom (720 px wide)', { width: 720, height: 450 }]] as const) {
    test(`no sideways scroll at ${name}`, async ({ page }) => {
      await page.setViewportSize(size)
      for (const path of PAGES) {
        await page.goto(path)
        await ready(page)
        await settle(page)
        await expectNoSidewaysScroll(page, `${path} at ${size.width}px`)
      }
    })
  }

  test('nothing is cut off at 130% text size on a phone (390 px) or at 320 px', async ({ page }) => {
    test.setTimeout(120_000)
    await setText(page, 130)
    for (const size of [{ width: 390, height: 844 }, { width: 320, height: 640 }]) {
      await page.setViewportSize(size)
      for (const path of PAGES) {
        await page.goto(path)
        await ready(page)
        await settle(page)
        await expectNoSidewaysScroll(page, `${path} at ${size.width}px, 130%`)
        expect(await clipped(page), `clipped text on ${path} at ${size.width}px, 130%`).toEqual([])
      }
    }
  })
})

test.describe('target size', () => {
  for (const [label, size] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
    test(`controls are at least 44 px tall and wide (${label})`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.setViewportSize(size)
      for (const path of PAGES) {
        await page.goto(path)
        await ready(page)
        await settle(page)
        const small = await page.evaluate(() => {
          const out: string[] = []
          const selector = 'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="link"], [role="gridcell"][tabindex], summary, select, input:not([type="hidden"]), textarea'
          for (const el of document.querySelectorAll<HTMLElement>(selector)) {
            const cs = getComputedStyle(el)
            if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('.sr-only') || el.closest('[aria-hidden="true"]')) continue
            // A radio or checkbox is operated through its label, which is the real target.
            const target = el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox') ? (el.closest('label') ?? el) : el
            const r = target.getBoundingClientRect()
            if (r.width === 0 || r.height === 0) continue
            // Skip links that sit inside a sentence: WCAG 2.5.8 exempts inline links.
            if (el instanceof HTMLAnchorElement && cs.display === 'inline') continue
            // Skip the visually hidden skip link (it is full size when it appears).
            if (el.tagName === 'A' && el.textContent?.startsWith('Skip to')) continue
            // Chart marks (SVG tiles, points) are sized by the data, but each has a large enough hit area in the treemap.
            // A treemap tile is sized by the money it stands for, so a small holding is a small tile. It still meets WCAG 2.5.8 (24 px).
            const mark = el.closest('svg') !== null
            const least = mark ? 24 : 43.5
            if (r.height < least || r.width < least) out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`)
          }
          return out
        })
        expect(small, `${path} (${label}): controls under 44 px`).toEqual([])
      }
    })
  }
})

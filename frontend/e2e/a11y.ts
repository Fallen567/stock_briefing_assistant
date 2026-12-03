/**
 * Shared by the Phase 9 accessibility specs: runs axe-core (all WCAG 2.0/2.1/2.2 A and AA rules plus axe's best
 * practices) against the page as it is, after animations have finished so contrast is measured on the settled colours.
 * No rule is switched off. Any exclusion must be passed in with a written reason (see `exclude`).
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import type { Variant } from './shots8.ts'

export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

/** Moderate/minor findings we accept, each with the reason. Empty is the goal. */
export const ACCEPTED: Record<string, string> = {}

export interface Finding {
  state: string
  id: string
  impact: string | null | undefined
  help: string
  nodes: number
  where: string[]
}

/** The five browsing conditions every state is audited in (PLAN 8): light, dark, high contrast (both), phone. */
export const A11Y_VARIANTS: Variant[] = [
  { id: 'desktop-light', size: { width: 1440, height: 900 }, scheme: 'light' },
  { id: 'desktop-dark', size: { width: 1440, height: 900 }, scheme: 'dark' },
  { id: 'desktop-contrast', size: { width: 1440, height: 900 }, scheme: 'light', settings: { contrast: true } },
  { id: 'desktop-dark-contrast', size: { width: 1440, height: 900 }, scheme: 'dark', settings: { contrast: true } },
  { id: 'mobile-light', size: { width: 390, height: 844 }, scheme: 'light' },
  { id: 'mobile-dark', size: { width: 390, height: 844 }, scheme: 'dark' },
]

/**
 * Waits until the page has stopped changing, so contrast is measured on the settled colours: every finite CSS animation and
 * transition has ended (infinite ones, such as a speaking indicator, are ignored), AND the opacity of everything on the page has
 * stopped changing (the animation library fades content with script, which getAnimations() does not list).
 */
export async function settle(page: Page) {
  await page
    .waitForFunction(
      () =>
        document
          .getAnimations()
          .every((a) => a.effect?.getComputedTiming().iterations === Infinity || a.playState === 'finished' || a.playState === 'idle'),
      null,
      { timeout: 4000 },
    )
    .catch(() => undefined)
  let last = ''
  let same = 0
  for (let i = 0; i < 40 && same < 4; i++) {
    const now = await page.evaluate(() => {
      let sum = 0
      let n = 0
      for (const el of document.querySelectorAll('body *')) {
        const o = Number(getComputedStyle(el).opacity)
        if (o < 1) {
          sum += o
          n++
        }
      }
      return `${n}:${sum.toFixed(3)}`
    })
    same = now === last ? same + 1 : 0
    last = now
    await page.waitForTimeout(100)
  }
}

export async function audit(page: Page, state: string, exclude: { selector: string; reason: string }[] = []): Promise<Finding[]> {
  await settle(page)
  let builder = new AxeBuilder({ page }).withTags(AXE_TAGS)
  for (const e of exclude) builder = builder.exclude(e.selector)
  const { violations } = await builder.analyze()
  return violations.map((v) => ({
    state,
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.length,
    where: v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} :: ${(n.failureSummary ?? '').split('\n').slice(1, 3).join(' ').slice(0, 160)}`),
  }))
}

export function saveReport(name: string, variant: string, states: number, findings: Finding[]) {
  mkdirSync('e2e/a11y-report', { recursive: true })
  writeFileSync(`e2e/a11y-report/axe-${name}-${variant}.json`, JSON.stringify({ states, findings }, null, 1))
}

/** Fails on serious or critical findings (the Phase 9 bar) and also on any moderate or minor one not listed with a reason. */
export function expectClean(findings: Finding[], accepted: Record<string, string> = {}) {
  const bad = findings.filter((f) => f.impact === 'serious' || f.impact === 'critical')
  expect(bad, `serious/critical axe findings:\n${JSON.stringify(bad, null, 1)}`).toEqual([])
  const rest = findings.filter((f) => !accepted[f.id])
  expect(rest, `moderate/minor axe findings (fix them, or accept one with a written reason):\n${JSON.stringify(rest, null, 1)}`).toEqual([])
}

import { sanitizeTarget, type Modality } from '@/lib/study'

/** The route as a pattern: `/stock/OGDC` becomes `/stock/:symbol`, so which stock someone looked at is never recorded. */
export function routePattern(pathname: string, search: string): string {
  const path = pathname.replace(/^\/stock\/[^/]+/, '/stock/:symbol')
  const view = new URLSearchParams(search).get('view')
  return view === 'relationships' || view === 'notices' ? `${path}?view=${view}` : path
}

const CONTROL = 'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="option"], [role="radio"], [role="gridcell"], [role="menuitem"], summary, input[type="radio"], input[type="checkbox"]'
export const SHORTCUT_KEYS = new Set(['b', 'a', '/', '?'])

/**
 * Where a click came from: a stable id for the control (never its text, which can hold names and amounts) and how it was
 * used. A click with no pointer (detail 0) is a keyboard activation (Enter or Space).
 */
export function describeClick(el: Element | null, detail: number, pointerType: string): { target: string; modality: Modality } | null {
  const control = el?.closest(CONTROL)
  if (!control) return null
  const own = control.getAttribute('data-testid') ?? control.getAttribute('data-study') ?? (control.id && !/^(radix|«|:r)/.test(control.id) ? control.id : '')
  let target = own
  if (!target && control instanceof HTMLAnchorElement) {
    try {
      const u = new URL(control.href, window.location.origin)
      target = u.origin === window.location.origin ? `link:${routePattern(u.pathname, u.search)}` : 'link:external'
    } catch {
      target = 'link'
    }
  }
  if (!target) target = control.getAttribute('role') ?? control.tagName.toLowerCase()
  void pointerType // touch, pen and mouse all count as "pointer"
  return { target: sanitizeTarget(target), modality: detail === 0 ? 'keyboard' : 'pointer' }
}


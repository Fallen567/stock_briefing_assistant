/**
 * The hand pointer: the index finger moves it, and it can choose anything a mouse could press (links, buttons,
 * switches, tabs, form fields, portfolio tiles). It only ever POINTS and SELECTS. Pressing is a separate step
 * (thumbs up), so resting a finger on "Remove" does nothing by itself (Norman: prevent slips).
 */
import type { GestureFrame } from './engine'

export interface PointTarget {
  /** Stays the same while the finger is on the same control. */
  key: string
  /** The control's name, as a screen reader would say it. */
  label: string
  /** Set for a portfolio stock: the symbol whose page it opens. */
  stock: string | null
  element: HTMLElement
}

const STOCKS = '[data-tile][data-symbol], [data-gesture-stock]'
const ROLES = ['button', 'link', 'switch', 'tab', 'radio', 'checkbox', 'option', 'menuitem', 'combobox'].map((r) => `[role="${r}"]`).join(', ')
const TARGETS = `${STOCKS}, a[href], button, input:not([type="hidden"]), select, textarea, summary, ${ROLES}`
const DIALOGS = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [aria-modal="true"]'
/** Hands shake: a control this close to the pointer (px) still counts (Fitts's law: a bigger effective target). */
const REACH = 24
const clamp = (n: number) => Math.max(0, Math.min(1, n))

/** Map the raw camera coordinates into the mirrored screen; the range makes the edges reachable. */
export function pointerPosition(frame: GestureFrame, width: number, height: number): { x: number; y: number } | null {
  if (!frame.hand || frame.gesture !== 'pointing_up' || frame.score < 0.6 || !frame.tip) return null
  if (!Number.isFinite(frame.tip.x) || !Number.isFinite(frame.tip.y)) return null
  return {
    x: clamp((1 - frame.tip.x - 0.12) / 0.76) * Math.max(0, width - 1),
    y: clamp((frame.tip.y - 0.08) / 0.70) * Math.max(0, height - 1),
  }
}

/** The open window that covers the page, if any. Only its own controls may be used. (Small info popovers don't cover it.) */
export function openDialog(): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>(DIALOGS)].filter((d) => !d.closest('[data-radix-popper-content-wrapper]')).at(-1) ?? null
}

const stockOf = (el: Element) => el.getAttribute('data-gesture-stock') || (el.hasAttribute('data-tile') ? el.getAttribute('data-symbol') : null)

export function labelOf(el: HTMLElement): string {
  const by = el.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ')
  const field = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement ? el : null
  const text = el.getAttribute('aria-label') || by || field?.labels?.[0]?.textContent || (field ? el.getAttribute('placeholder') : el.innerText || el.textContent) || el.title
  const clean = (text || 'this control').replace(/\s+/g, ' ').trim()
  return clean.length > 40 ? `${clean.slice(0, 39).trimEnd()}…` : clean
}

const keys = new WeakMap<Element, string>()
let nextKey = 0
function toTarget(el: Element | null | undefined): PointTarget | null {
  const element = el?.closest<HTMLElement>(TARGETS)
  if (!element || element.matches(':disabled, [aria-disabled="true"]')) return null
  const scope = openDialog()
  if (scope && !scope.contains(element)) return null
  const stock = stockOf(element)
  if (stock) return { key: `stock:${stock}`, label: stock, stock, element }
  if (!keys.has(element)) keys.set(element, `control:${nextKey++}`)
  return { key: keys.get(element)!, label: labelOf(element), stock: null, element }
}

/** The control under a point; if there is none, the one being pointed at a moment ago or one just beside it. */
export function targetAtPoint(x: number, y: number, previous: PointTarget | null = null): PointTarget | null {
  const direct = toTarget(document.elementFromPoint(x, y))
  if (direct) return direct
  if (previous && visibleTarget(previous)) {
    const r = previous.element.getBoundingClientRect()
    if (Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)) <= REACH) return previous
  }
  for (const reach of [REACH / 2, REACH]) {
    for (let i = 0; i < 8; i++) {
      const near = toTarget(document.elementFromPoint(x + reach * Math.cos((i * Math.PI) / 4), y + reach * Math.sin((i * Math.PI) / 4)))
      if (near) return near
    }
  }
  return null
}

/** Still on the page, in view, and not behind a window that has opened since. */
export function visibleTarget({ element, stock }: PointTarget): boolean {
  if (!element.isConnected || element.matches(':disabled, [aria-disabled="true"]') || stockOf(element) !== stock) return false
  const scope = openDialog()
  if (scope && !scope.contains(element)) return false
  const r = element.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < window.innerWidth && r.top < window.innerHeight
}

/** Do what pressing the control does, and say what happened. */
export function press(el: HTMLElement): string {
  const label = labelOf(el)
  if (el instanceof HTMLSelectElement) {
    // A page cannot open a browser's own list without a click, so each thumbs up moves to the next choice.
    const choices = [...el.options].filter((o) => !o.disabled)
    if (!choices.length) return `“${label}” has no choices`
    const next = choices[(choices.indexOf(el.options[el.selectedIndex]) + 1) % choices.length]
    el.value = next.value
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return `“${label}” set to ${next.text.trim()}`
  }
  const typed = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(el.type))
  if (typed) {
    el.focus()
    return `“${label}” is ready for the keyboard`
  }
  // (drawings inside a chart have no click() of their own)
  if (typeof el.click === 'function') el.click()
  else (el as Element).dispatchEvent(new MouseEvent('click', { bubbles: true }))
  // The browser may treat a tab opened without a click as a pop-up.
  return el instanceof HTMLAnchorElement && el.target === '_blank' ? `Opening “${label}” in a new tab. If nothing opens, allow pop-ups for this app` : `Pressed “${label}”`
}

/** Owns the pointer dot and the outlines only; it never presses anything. */
export class HandPointer {
  private cursor: HTMLDivElement | null = null
  private current: PointTarget | null = null
  private selected: PointTarget | null = null
  private position: { x: number; y: number } | null = null

  update(frame: GestureFrame): PointTarget | null {
    const raw = pointerPosition(frame, window.innerWidth, window.innerHeight)
    if (!raw) {
      this.hide()
      return null
    }
    const p = this.position
    this.position = p ? { x: p.x + (raw.x - p.x) * 0.45, y: p.y + (raw.y - p.y) * 0.45 } : raw
    if (!this.cursor) {
      this.cursor = document.createElement('div')
      this.cursor.className = 'gesture-pointer'
      this.cursor.setAttribute('aria-hidden', 'true')
      document.body.append(this.cursor)
    }
    this.cursor.style.left = this.position.x + 'px'
    this.cursor.style.top = this.position.y + 'px'
    const target = targetAtPoint(this.position.x, this.position.y, this.current)
    this.cursor.dataset.target = target ? 'true' : 'false'
    if (this.current?.element !== target?.element) {
      this.current?.element.removeAttribute('data-gesture-hover')
      target?.element.setAttribute('data-gesture-hover', 'true')
    }
    this.current = target
    return target
  }

  /** The ring around the pointer fills while the finger rests: feedback where the user is looking. */
  setProgress(share: number): void {
    this.cursor?.style.setProperty('--progress', String(share))
  }

  select(target: PointTarget): void {
    this.selected?.element.removeAttribute('data-gesture-selected')
    this.selected = target
    target.element.setAttribute('data-gesture-selected', 'true')
  }

  getSelection(): PointTarget | null {
    if (this.selected && visibleTarget(this.selected)) return this.selected
    this.clearSelection()
    return null
  }

  hide(): void {
    this.cursor?.remove()
    this.cursor = null
    this.position = null
    this.current?.element.removeAttribute('data-gesture-hover')
    this.current = null
  }

  clearSelection(): void {
    this.selected?.element.removeAttribute('data-gesture-selected')
    this.selected = null
  }

  clear(): void {
    this.hide()
    this.clearSelection()
  }
}

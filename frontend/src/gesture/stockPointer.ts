import type { GestureFrame } from './kit/types'

export interface PointerPoint { x: number; y: number }
export interface StockTarget { symbol: string; key: string; element: Element }

const clamp = (n: number, max: number) => Math.min(Math.max(n, 0), Math.max(0, max - 1))

/** The engine's landmarks are already mirrored. No second horizontal flip. */
export function pointingPosition(frame: GestureFrame, width: number, height: number): PointerPoint | null {
  const hand = frame.hands.length === 1 ? frame.hands[0] : undefined
  const tip = hand?.landmarks[8]
  if (hand?.pose !== 'point' || hand.confidence < 0.55 || !tip || !Number.isFinite(tip.x) || !Number.isFinite(tip.y)) return null
  return { x: clamp((tip.x - 0.12) / 0.76 * width, width), y: clamp((tip.y - 0.08) / 0.70 * height, height) }
}

/** Only known stock targets in the main content. Never synthesize a generic click. */
export function stockAtPoint(point: PointerPoint): StockTarget | null {
  const el = document.elementFromPoint(point.x, point.y)?.closest('[data-tile][data-symbol], [data-gesture-stock]')
  if (!el || !document.getElementById('main')?.contains(el)) return null
  const symbol = el.getAttribute('data-symbol') ?? el.getAttribute('data-gesture-stock')
  if (!symbol) return null
  return { symbol, key: `${el.hasAttribute('data-tile') ? 'tile' : 'link'}:${symbol}`, element: el }
}

export function visibleTarget(target: StockTarget): boolean {
  if (!target.element.isConnected || !document.getElementById('main')?.contains(target.element)) return false
  const r = target.element.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < window.innerWidth && r.top < window.innerHeight
}

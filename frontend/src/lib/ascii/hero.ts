/**
 * The intro's picture: a small rising candlestick chart, drawn on a canvas and then turned into ASCII text by
 * render.ts, live in the browser. The candles are a fixed, made-up shape (decoration, not data), and the intro's
 * text says so nowhere because it is not presented as a chart of anything.
 */
import { toAscii, type RampName } from './render'

/** A fixed, made-up rising shape: [open, close, high, low] per candle, in 0..1 (1 = top). Drawn for character cells:
 * few, wide candles with tall bodies, so each one stays visible once 8 x 16 pixels become a single character. */
const CANDLES: [number, number, number, number][] = [
  [0.12, 0.3, 0.34, 0.06],
  [0.3, 0.2, 0.36, 0.14],
  [0.2, 0.42, 0.47, 0.17],
  [0.42, 0.54, 0.6, 0.38],
  [0.54, 0.44, 0.58, 0.38],
  [0.44, 0.64, 0.7, 0.4],
  [0.64, 0.74, 0.8, 0.6],
  [0.74, 0.66, 0.78, 0.6],
  [0.66, 0.9, 0.96, 0.63],
]

/** Draws the picture and returns it as ASCII lines, or null where there is no canvas (tests, very old browsers). */
export function heroAscii(columns = 44, ramp: RampName = 'blocks'): string[] | null {
  const w = columns * 8
  const h = Math.round(w * 0.62)
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return null // the unit-test DOM has no canvas
  let canvas: HTMLCanvasElement
  try {
    canvas = document.createElement('canvas')
  } catch {
    return null
  }
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  const slot = w / CANDLES.length
  const cell = 16 // one character is about 8 x 16 pixels here
  const y = (v: number) => h - v * h
  CANDLES.forEach(([o, c, hi, lo], i) => {
    const x = i * slot + slot / 2
    const up = c >= o
    ctx.fillStyle = '#444'
    ctx.fillRect(x - 3, y(hi), 6, y(lo) - y(hi)) // the wick: nearly a full character wide
    ctx.fillStyle = up ? '#000' : '#8a8a8a' // rising candles solid, falling ones lighter
    const top = y(Math.max(o, c))
    ctx.fillRect(x - slot * 0.35, top, slot * 0.7, Math.max(cell, Math.abs(y(o) - y(c))))
  })
  const img = ctx.getImageData(0, 0, w, h)
  return toAscii({ width: w, height: h, data: img.data }, { columns, ramp, contrast: 1.3 })
}

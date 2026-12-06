import { describe, expect, it } from 'vitest'
import { RAMPS, revealFrame, toAscii, type Pixels } from '@/lib/ascii/render'

/** A SYNTHETIC picture: `f(x, y)` gives a grey level 0 (black) .. 255 (white). */
function picture(w: number, h: number, f: (x: number, y: number) => number): Pixels {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = f(x, y)
      data.set([v, v, v, 255], (y * w + x) * 4)
    }
  return { width: w, height: h, data }
}

describe('ASCII renderer', () => {
  it('turns dark into dense characters and light into spaces', () => {
    const half = picture(20, 20, (x) => (x < 10 ? 0 : 255)) // left black, right white
    const lines = toAscii(half, { columns: 10, ramp: 'classic' })
    expect(lines.length).toBe(5) // 20 px tall / (2 px wide cells x aspect 2)
    for (const l of lines) expect(l).toBe('@@@@@') // the white half is trailing space, trimmed
  })

  it('inverted for light text on a dark background', () => {
    const half = picture(20, 20, (x) => (x < 10 ? 0 : 255))
    expect(toAscii(half, { columns: 10, invert: false })[0]).toBe('     @@@@@')
  })

  it('keeps proportions: characters are about twice as tall as wide', () => {
    const square = picture(40, 40, () => 0)
    const lines = toAscii(square, { columns: 20 })
    expect(lines.length).toBe(10)
    expect(lines[0].length).toBe(20)
  })

  it('uses every step of the ramp for a gradient', () => {
    const grad = picture(100, 4, (x) => Math.round((x / 99) * 255))
    const line = toAscii(grad, { columns: 10, ramp: 'classic' })[0]
    expect(line[0]).toBe('@')
    expect(new Set(line).size).toBeGreaterThan(6)
  })

  it('treats transparent pixels as background, and trims empty edges', () => {
    const data = new Uint8ClampedArray(10 * 10 * 4) // all transparent
    expect(toAscii({ width: 10, height: 10, data }, { columns: 5 })).toEqual([])
  })

  it('accepts its own ramp and the block ramp', () => {
    expect(toAscii(picture(4, 4, () => 0), { columns: 2, ramp: 'blocks' })[0]).toBe('██')
    expect(toAscii(picture(4, 4, () => 0), { columns: 2, ramp: ' #' })[0]).toBe('##')
    expect([...RAMPS.blocks][0]).toBe(' ')
  })

  it('reveal frames grow to the full picture, the same way every time', () => {
    const lines = ['@@@@@@@@', '########']
    const half = revealFrame(lines, 0.5)
    const count = (ls: string[]) => ls.join('').replace(/ /g, '').length
    expect(count(half)).toBeGreaterThan(2)
    expect(count(half)).toBeLessThan(14)
    expect(revealFrame(lines, 0.5)).toEqual(half)
    expect(revealFrame(lines, 1)).toEqual(lines)
    expect(count(revealFrame(lines, 0))).toBe(0)
  })
})

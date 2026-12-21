/**
 * ASCII art, made in the browser (PLAN phase 12). The look of image-to-ASCII tools such as ASCII Magic, but the
 * result is real TEXT: it scales with the user's text size, follows light/dark and high contrast, and costs a few
 * kilobytes instead of an image or a video. (ASCII Magic itself only exports images and video, so it is not used.)
 *
 * How it works: a picture is shrunk to a grid of cells, one per character. Each cell's brightness picks a
 * character from a "ramp" that runs from sparse (" ") to dense ("@"). Characters are about twice as tall as they
 * are wide, so the grid takes every second row of pixels to keep the picture's proportions.
 *
 * Accessibility: every caller renders the art `aria-hidden` and gives a plain-text description next to it.
 */

/** Sparse to dense. The first character is used for the brightest (or, inverted, the darkest) cells. */
export const RAMPS = {
  classic: ' .:-=+*#%@',
  blocks: ' ░▒▓█',
  soft: ' .·:;+=xX$&',
  dots: ' .:oO0@',
} as const
export type RampName = keyof typeof RAMPS

export interface Pixels {
  width: number
  height: number
  /** RGBA, 4 bytes per pixel (the layout of canvas ImageData). */
  data: ArrayLike<number>
}

export interface AsciiOptions {
  /** Characters per line. */
  columns: number
  ramp?: RampName | string
  /** true: dark pixels become dense characters (for light text on dark, choose false). */
  invert?: boolean
  /** Height / width of one character cell. About 2 for most monospace fonts. */
  cellAspect?: number
  /** Brightness changes: 1 = unchanged, > 1 = more contrast. */
  contrast?: number
}

/** Perceived brightness 0..1 of one RGBA pixel, with transparent pixels treated as background (bright). */
function luminance(d: ArrayLike<number>, i: number): number {
  const a = d[i + 3] / 255
  const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255
  return l * a + (1 - a)
}

/** The picture as lines of ASCII text. Pure: same pixels in, same text out. */
export function toAscii(px: Pixels, opts: AsciiOptions): string[] {
  const ramp = opts.ramp && opts.ramp in RAMPS ? RAMPS[opts.ramp as RampName] : (opts.ramp ?? RAMPS.classic)
  const chars = [...ramp]
  const cols = Math.max(1, Math.min(opts.columns, px.width))
  const cellW = px.width / cols
  const cellH = cellW * (opts.cellAspect ?? 2)
  const rows = Math.max(1, Math.floor(px.height / cellH))
  const contrast = opts.contrast ?? 1
  const out: string[] = []
  for (let r = 0; r < rows; r++) {
    let line = ''
    for (let c = 0; c < cols; c++) {
      // average the cell
      const x0 = Math.floor(c * cellW)
      const x1 = Math.max(x0 + 1, Math.floor((c + 1) * cellW))
      const y0 = Math.floor(r * cellH)
      const y1 = Math.max(y0 + 1, Math.min(px.height, Math.floor((r + 1) * cellH)))
      let sum = 0
      let n = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          sum += luminance(px.data, (y * px.width + x) * 4)
          n++
        }
      }
      let v = n ? sum / n : 1
      v = Math.min(1, Math.max(0, (v - 0.5) * contrast + 0.5))
      const density = opts.invert === false ? v : 1 - v // dense where the picture is dark
      line += chars[Math.min(chars.length - 1, Math.round(density * (chars.length - 1)))]
    }
    out.push(line.replace(/\s+$/, ''))
  }
  // drop empty lines at the top and bottom
  while (out.length && !out[0].trim()) out.shift()
  while (out.length && !out[out.length - 1].trim()) out.pop()
  return out
}

/**
 * A "reveal" frame for the intro animation: only the characters whose (deterministic) order is below `progress`
 * are shown, the rest are spaces. With reduced motion, callers skip straight to progress = 1.
 */
export function revealFrame(lines: string[], progress: number, seed = 7): string[] {
  if (progress >= 1) return lines
  let s = seed
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  return lines.map((line) => [...line].map((ch) => (ch !== ' ' && rand() < progress ? ch : ' ')).join('').replace(/\s+$/, ''))
}

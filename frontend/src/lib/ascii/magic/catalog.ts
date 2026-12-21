/**
 * The animated ASCII scenes the app uses in the "Expressive" art style (Settings > Appearance), from the MIT-licensed
 * npm package ascii-magic-art. Each scene is its own small file, fetched only when it is first shown, so people who keep
 * the calm style never download any of it.
 *
 * Chosen for: no words or numbers inside the art (nothing that could be read as data), calm motion, and a link to the
 * moment. Left out on purpose: the package's candlestick, ticker and chart pieces (they show made-up prices, which a
 * finance app must never put on screen) and its empty-state cards (made-up buttons and names, e.g. "Retry now").
 */
import type { PieceModule } from './types'

export const PIECES = {
  // the two title pieces, changed to spell PSX (see the files)
  'psx-constellation': () => import('./psx-constellation.js'),
  'psx-ignite': () => import('./psx-ignite.js'),
  'mountain-sunrise': () => import('ascii-magic-art/pieces/mountain-sunrise.js'),
  'northern-lights': () => import('ascii-magic-art/pieces/northern-lights.js'),
  'moonlit-sea': () => import('ascii-magic-art/pieces/moonlit-sea.js'),
  'tethered-astronaut': () => import('ascii-magic-art/pieces/tethered-astronaut.js'),
  'pulse-line': () => import('ascii-magic-art/pieces/pulse-line.js'),
} satisfies Record<string, () => Promise<PieceModule>>

export type PieceName = keyof typeof PIECES

/** What each scene shows, for the design notes and tests (the art itself is hidden from screen readers). */
export const PIECE_NOTES: Record<PieceName, string> = {
  'psx-constellation': 'Stars on a night sky join up, line by line, until they spell PSX.',
  'psx-ignite': 'The letters PSX glow like embers with flames curling up.',
  'mountain-sunrise': 'The sun rises over mountains.',
  'northern-lights': 'Green northern lights ripple over a snowy forest at night.',
  'moonlit-sea': 'A calm sea under the moon.',
  'tethered-astronaut': 'An astronaut floats on a tether in space.',
  'pulse-line': 'A thin line with a soft pulse running along it.',
}

/** For the Home banner: the rows of each scene that must stay in view, and where the crop keeps them. */
export const HERO_CROP: Partial<Record<PieceName, { keepRows: number; align: 'center' | 'top' }>> = {
  'psx-constellation': { keepRows: 18, align: 'center' }, // the letters sit on rows 7 to 21 of 30
  'mountain-sunrise': { keepRows: 24, align: 'top' }, // the sun and the peaks
  'northern-lights': { keepRows: 24, align: 'top' }, // the lights and the tree line
}

/** Karachi time as minutes after midnight (the app's clock is always Asia/Karachi, UTC+5, no daylight saving). */
const karachiMinutes = (now: Date) => ((now.getUTCHours() + 5) % 24) * 60 + now.getUTCMinutes()

/**
 * The Home banner follows the trading day (PSX trades about 09:30 to 15:30 Karachi time): a sunrise before the open,
 * the PSX constellation while the market is open, and northern lights after the close. Weekends count as after the close.
 */
export function heroForTime(now: Date): PieceName {
  const m = karachiMinutes(now)
  const day = new Date(now.getTime() + 5 * 3600_000).getUTCDay() // weekday in Karachi
  if (day === 0 || day === 6) return 'northern-lights'
  if (m >= 5 * 60 && m < 9 * 60 + 30) return 'mountain-sunrise'
  if (m >= 9 * 60 + 30 && m < 15 * 60 + 30) return 'psx-constellation'
  return 'northern-lights'
}

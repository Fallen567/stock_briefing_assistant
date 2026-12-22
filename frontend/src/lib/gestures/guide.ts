import type { GestureName } from './engine'

export interface GestureRule {
  id: 'point' | 'press' | 'play' | 'pages' | 'scroll'
  /** The held pose, so the rules can light up the one being made now (null: a movement). */
  pose: GestureName | null
  gesture: string
  /** One short line, for the panel shown with the camera. */
  short: string
  does: string
  instead: string
}

/** What each camera gesture does and the key or button that does the same (the camera's rules panel and Settings). */
export const GESTURE_GUIDE: GestureRule[] = [
  { id: 'point', pose: 'pointing_up', gesture: 'Point up, hold', short: 'Move the pointer. Rest on anything to select it', does: 'Move a pointer; rest it on any button, link or stock for 0.8 seconds to select it. On empty space (except on Portfolio) it opens Ask, and on a stock page it asks about that stock', instead: 'Mouse, touch, Tab, or the A key for Ask' },
  { id: 'press', pose: 'thumb_up', gesture: 'Thumbs up, hold', short: 'Press what you selected', does: 'Press what you selected, or the button with keyboard focus', instead: 'Click, tap or Enter' },
  { id: 'pages', pose: null, gesture: 'Swipe right / left', short: 'Next / previous page, or briefing section', does: 'Next / previous briefing section, or next / previous page', instead: 'The player’s arrows, or the tabs' },
  { id: 'scroll', pose: null, gesture: 'Fist, then open fast / open, then fist fast', short: 'Scroll down / up', does: 'Scroll down (a fist that opens quickly) or up (an open hand that closes quickly). Change slowly, and nothing scrolls', instead: 'Scroll wheel, or Page Down and Page Up' },
  { id: 'play', pose: 'open_palm', gesture: 'Open palm, hold still', short: 'Play or pause the briefing', does: 'Play or pause the briefing', instead: 'B key or the Play button' },
]

import type { Page } from '@playwright/test'

export interface AudioLog {
  contexts: { oscillators: { type: string; freqs: number[]; stopped: boolean }[]; pans: number[]; closed: boolean }[]
}

/**
 * Replace the browser's AudioContext with a silent, recording one (headless Chrome makes no real sound and tests must
 * not either). `window.__audio` records every context the page opened, every tone's pitch and pan, and whether each
 * oscillator and the context were released again. `none: true` removes Web Audio entirely.
 */
export async function installFakeAudio(page: Page, options: { none?: boolean } = {}) {
  await page.addInitScript((opts) => {
    const log: AudioLog = { contexts: [] }
    ;(window as unknown as { __audio: AudioLog }).__audio = log
    if (opts.none) {
      Object.defineProperty(window, 'AudioContext', { value: undefined, configurable: true })
      Object.defineProperty(window, 'webkitAudioContext', { value: undefined, configurable: true })
      return
    }
    class FakeAudioContext {
      currentTime = 0
      destination = {}
      entry: AudioLog['contexts'][number] = { oscillators: [], pans: [], closed: false }
      constructor() {
        log.contexts.push(this.entry)
      }
      createOscillator() {
        const o = { type: 'sine', freqs: [] as number[], stopped: false }
        this.entry.oscillators.push(o)
        return {
          get type() {
            return o.type
          },
          set type(v: string) {
            o.type = v
          },
          frequency: { setValueAtTime: (v: number) => o.freqs.push(v) },
          onended: null,
          connect() {},
          disconnect() {},
          start() {},
          stop() {
            o.stopped = true
          },
        }
      }
      createGain() {
        return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }
      }
      createStereoPanner() {
        return { pan: { setValueAtTime: (v: number) => this.entry.pans.push(v) }, connect() {} }
      }
      async resume() {}
      async close() {
        this.entry.closed = true
      }
    }
    Object.defineProperty(window, 'AudioContext', { value: FakeAudioContext, configurable: true })
  }, options)
}

export const audioLog = (page: Page) => page.evaluate(() => (window as unknown as { __audio: AudioLog }).__audio)

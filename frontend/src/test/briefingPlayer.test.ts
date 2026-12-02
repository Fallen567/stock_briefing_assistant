import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BriefingPlayer } from '@/lib/briefingPlayer'
import { DEFAULT_SETTINGS } from '@/lib/briefingSettings'
import { FakeEngine, makeBriefing, voice } from './fakeSpeech'

const flush = () => vi.advanceTimersByTimeAsync(0)

function setup(opts: { engine?: FakeEngine; fetchBriefing?: () => Promise<ReturnType<typeof makeBriefing>> } = {}) {
  const engine = opts.engine ?? new FakeEngine()
  const saved: unknown[] = []
  const player = new BriefingPlayer({
    engine,
    fetchBriefing: opts.fetchBriefing ?? (() => Promise.resolve(makeBriefing())),
    settings: DEFAULT_SETTINGS,
    saveSettings: (s) => saved.push(s),
    watchdogMs: 3000,
    voiceWaitMs: 1000,
  })
  const detach = player.attach()
  return { engine, player, saved, detach, st: () => player.getState() }
}

/** Start playing and get to the first sentence actually speaking. */
async function playing(opts?: Parameters<typeof setup>[0]) {
  const ctx = setup(opts)
  ctx.player.play()
  await flush()
  ctx.engine.start()
  return ctx
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('playing in order', () => {
  it('never speaks by itself', async () => {
    const { engine, st } = setup()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(engine.spoken).toHaveLength(0)
    expect(st().status).toBe('idle')
    expect(st().open).toBe(false)
  })

  it('says "starting" until the browser reports it began, then "playing"', async () => {
    const { engine, player, st } = setup()
    player.play()
    expect(st().status).toBe('loading')
    await flush()
    expect(st().status).toBe('starting')
    expect(st().speaking).toBe(false)
    engine.start()
    expect(st().status).toBe('playing')
    expect(st().speaking).toBe(true)
  })

  it('speaks one sentence at a time, in order, using the spoken form', async () => {
    const { engine, st } = await playing()
    expect(engine.texts).toEqual(['The K S E 100 rose today, up 0.35 percent, plus 120.5 points.'])
    for (let i = 0; i < 5; i++) {
      engine.end()
      expect(st().index).toBe(i + 1)
      engine.start()
    }
    engine.end()
    expect(st().status).toBe('ended')
    expect(st().speaking).toBe(false)
    expect(engine.spoken.map((s) => s.text)).toEqual(makeBriefing().sentences.map((s) => s.speech))
    expect(engine.overlaps).toBe(0)
  })

  it('follows the saved speed and voice', async () => {
    const engine = new FakeEngine([voice('Edge Natural', 'en-PK'), voice('Other', 'en-US')])
    const { player, saved } = setup({ engine })
    player.setRate(1.25)
    expect(saved.at(-1)).toMatchObject({ rate: 1.25 })
    player.play()
    await flush()
    expect(engine.last.rate).toBe(1.25)
    expect(engine.last.voiceURI).toBe('Edge Natural')
  })

  it('reports word boundaries and clears them on the next sentence', async () => {
    const { engine, st } = await playing()
    engine.boundary(4)
    expect(st().charIndex).toBe(4)
    engine.end()
    expect(st().charIndex).toBeNull()
  })
})

describe('pause, resume, skip, stop', () => {
  it('pause silences the voice at once, and resume speaks the same sentence again', async () => {
    const { engine, player, st } = await playing()
    engine.end()
    engine.start()
    expect(st().index).toBe(1)
    player.pause()
    expect(st().status).toBe('paused')
    expect(st().speaking).toBe(false)
    expect(engine.last.cancelled).toBe(true)
    const before = engine.spoken.length
    player.play() // the play button resumes
    await flush()
    expect(engine.spoken).toHaveLength(before + 1)
    expect(engine.last.text).toBe(makeBriefing().sentences[1].speech)
    expect(engine.overlaps).toBe(0)
  })

  it('next section jumps to the first sentence of the next section; previous goes back to the start of this one', async () => {
    const { engine, player, st } = await playing()
    player.nextSection()
    await flush()
    expect(st().index).toBe(2)
    engine.start()
    engine.end()
    engine.start()
    expect(st().index).toBe(3)
    player.prevSection() // mid-section: restart this section
    await flush()
    expect(st().index).toBe(2)
    player.prevSection() // already at its start: the section before
    await flush()
    expect(st().index).toBe(0)
    expect(engine.overlaps).toBe(0)
  })

  it('next section does nothing in the last section', async () => {
    const { engine, player, st } = await playing()
    player.nextSection()
    player.nextSection()
    await flush()
    expect(st().index).toBe(4)
    const n = engine.spoken.length
    player.nextSection()
    await flush()
    expect(engine.spoken).toHaveLength(n)
    expect(st().index).toBe(4)
  })

  it('skipping while paused moves without making sound', async () => {
    const { engine, player, st } = await playing()
    player.pause()
    const n = engine.spoken.length
    player.nextSection()
    await flush()
    expect(st().index).toBe(2)
    expect(st().status).toBe('paused')
    expect(engine.spoken).toHaveLength(n)
  })

  it('clicking a sentence starts there; replay starts at the top', async () => {
    const { engine, player, st } = await playing()
    player.seek(3)
    await flush()
    expect(st().index).toBe(3)
    expect(engine.last.text).toBe(makeBriefing().sentences[3].speech)
    player.replay()
    await flush()
    expect(st().index).toBe(0)
    expect(engine.overlaps).toBe(0)
  })

  it('stop cancels the voice, hides the player and forgets the briefing', async () => {
    const { engine, player, st } = await playing()
    player.stop()
    expect(engine.last.cancelled).toBe(true)
    expect(st()).toMatchObject({ open: false, status: 'idle', brief: null, index: 0, speaking: false })
  })

  it('"play again" after the end starts from the top', async () => {
    const { engine, player, st } = await playing()
    player.seek(5)
    await flush()
    engine.start()
    engine.end()
    expect(st().status).toBe('ended')
    player.play()
    await flush()
    expect(st().index).toBe(0)
  })
})

describe('late events are ignored (session token)', () => {
  it('a late "end" from a skipped sentence does not advance playback', async () => {
    const { engine, player, st } = await playing()
    const old = engine.last
    player.nextSection()
    await flush()
    engine.start()
    const n = engine.spoken.length
    engine.end(old)
    expect(st().index).toBe(2)
    expect(engine.spoken).toHaveLength(n)
  })

  it('a late "end" after stop does not restart anything', async () => {
    const { engine, player, st } = await playing()
    const old = engine.last
    player.stop()
    const n = engine.spoken.length
    engine.end(old)
    await flush()
    expect(engine.spoken).toHaveLength(n)
    expect(st().status).toBe('idle')
  })

  it('late start, boundary and error events after pause are dropped', async () => {
    const { engine, player, st } = await playing()
    const old = engine.last
    player.pause()
    engine.start(old)
    engine.boundary(7, old)
    engine.error('synthesis-failed', old)
    expect(st()).toMatchObject({ status: 'paused', speaking: false, charIndex: null, error: null })
  })

  it('a briefing that finishes loading after stop is thrown away', async () => {
    let resolve!: (b: ReturnType<typeof makeBriefing>) => void
    const { engine, player, st } = setup({ fetchBriefing: () => new Promise((r) => (resolve = r)) })
    player.play()
    player.stop()
    resolve(makeBriefing())
    await flush()
    expect(engine.spoken).toHaveLength(0)
    expect(st().brief).toBeNull()
    expect(st().status).toBe('idle')
  })
})

describe('when sound is not possible', () => {
  it('no voices: explains why, keeps the transcript, and never says "playing"', async () => {
    const engine = new FakeEngine([])
    const { player, st } = setup({ engine })
    player.play()
    await vi.advanceTimersByTimeAsync(1100)
    expect(st().status).toBe('error')
    expect(st().error?.kind).toBe('no-voices')
    expect(st().error?.message).toMatch(/No speech voices/)
    expect(st().brief?.sentences).toHaveLength(6) // the transcript is still there
    expect(st().speaking).toBe(false)
    expect(engine.spoken).toHaveLength(0)
  })

  it('voices that arrive while we wait are used', async () => {
    const engine = new FakeEngine([])
    const { player, st } = setup({ engine })
    player.play()
    await vi.advanceTimersByTimeAsync(400)
    engine.setVoices([voice('Late Voice', 'en-GB')])
    await flush()
    expect(engine.spoken).toHaveLength(1)
    expect(engine.last.voiceURI).toBe('Late Voice')
    engine.start()
    expect(st().status).toBe('playing')
  })

  it('voices that arrive after the error clear it and let the user press play', async () => {
    const engine = new FakeEngine([])
    const { player, st } = setup({ engine })
    player.play()
    await vi.advanceTimersByTimeAsync(1100)
    expect(st().error?.kind).toBe('no-voices')
    engine.setVoices([voice('Late Voice', 'en-IN')])
    expect(st().error).toBeNull()
    expect(st().note).toMatch(/voice is now available/)
    expect(engine.spoken).toHaveLength(0) // still never autoplays
    player.play()
    await flush()
    expect(engine.spoken).toHaveLength(1)
  })

  it('a browser without speech support says so and keeps the text', async () => {
    const engine = new FakeEngine()
    engine.supported = false
    const { player, st } = setup({ engine })
    player.play()
    await flush()
    expect(st().error?.kind).toBe('unsupported')
    expect(st().brief).not.toBeNull()
  })

  it.each([
    ['not-allowed', 'blocked'],
    ['synthesis-failed', 'speech'],
    ['audio-busy', 'speech'],
  ])('speech error "%s" becomes a clear %s message', async (code, kind) => {
    const { engine, st } = await playing()
    engine.error(code)
    expect(st().status).toBe('error')
    expect(st().error?.kind).toBe(kind)
    expect(st().speaking).toBe(false)
    expect(st().brief).not.toBeNull()
  })

  it('an interruption by the system becomes a pause the user can resume', async () => {
    const { engine, st } = await playing()
    engine.error('interrupted')
    expect(st().status).toBe('paused')
    expect(st().error).toBeNull()
  })

  it('watchdog: silence after play becomes an explained error, not "playing"', async () => {
    const { engine, player, st } = setup()
    player.play()
    await flush()
    expect(st().status).toBe('starting')
    await vi.advanceTimersByTimeAsync(3100)
    expect(st().status).toBe('error')
    expect(st().error?.kind).toBe('no-sound')
    expect(st().speaking).toBe(false)
    // a late start event from that silent utterance must not flip the screen back to "playing"
    engine.start(engine.spoken[0])
    expect(st().status).toBe('error')
  })

  it('the watchdog does not fire when speech started in time', async () => {
    const { st } = await playing()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(st().status).toBe('playing')
  })

  it('a briefing that cannot be loaded says why and offers retry', async () => {
    let fail = true
    const { player, st, engine } = setup({ fetchBriefing: () => (fail ? Promise.reject(new Error('offline')) : Promise.resolve(makeBriefing())) })
    player.play()
    await flush()
    expect(st().error?.kind).toBe('load')
    expect(st().error?.message).toContain('offline')
    fail = false
    player.play()
    await flush()
    expect(engine.spoken).toHaveLength(1)
    expect(st().error).toBeNull()
  })

  it('retrying after an error speaks the same sentence again', async () => {
    const { engine, player, st } = await playing()
    engine.end()
    engine.start()
    engine.error('synthesis-failed')
    expect(st().index).toBe(1)
    player.play()
    await flush()
    expect(st().index).toBe(1)
    expect(engine.last.text).toBe(makeBriefing().sentences[1].speech)
  })
})

describe('settings and cleanup', () => {
  it('changing speed while speaking restarts that sentence at the new speed', async () => {
    const { engine, player, st } = await playing()
    player.setRate(0.75)
    await flush()
    expect(engine.spoken).toHaveLength(2)
    expect(engine.last.rate).toBe(0.75)
    expect(engine.spoken[0].cancelled).toBe(true)
    expect(st().index).toBe(0)
  })

  it('changing voice or length while idle only saves it', async () => {
    const { engine, player, saved } = setup()
    player.setVoice('Test Voice')
    player.setLength('short')
    expect(saved.at(-1)).toMatchObject({ voiceURI: 'Test Voice', length: 'short' })
    expect(engine.spoken).toHaveLength(0)
  })

  it('asks for the length that was chosen', async () => {
    const lengths: string[] = []
    const { player } = setup({ fetchBriefing: ((l: string) => (lengths.push(l), Promise.resolve(makeBriefing()))) as never })
    player.setLength('detailed')
    player.play()
    await flush()
    expect(lengths).toEqual(['detailed'])
  })

  it('leaving the page (unmount or pagehide) silences the voice', async () => {
    const a = await playing()
    window.dispatchEvent(new Event('pagehide'))
    expect(a.engine.last.cancelled).toBe(true)
    expect(a.st().open).toBe(false)
    const b = await playing()
    b.detach()
    expect(b.engine.last.cancelled).toBe(true)
  })

  it('test voice speaks one fixed sentence, and says so when there are no voices', async () => {
    const { engine, player, st } = setup()
    player.test()
    expect(st().testing).toBe(true)
    expect(engine.last.text).toMatch(/This is how the briefing will sound/)
    engine.start()
    engine.end()
    expect(st().testing).toBe(false)

    const none = setup({ engine: new FakeEngine([]) })
    none.player.test()
    expect(none.engine.spoken).toHaveLength(0)
    expect(none.st().note).toMatch(/no speech voices/)
  })

  it('test voice pauses a briefing that is playing, so two voices never overlap', async () => {
    const { engine, player, st } = await playing()
    player.test()
    expect(st().status).toBe('paused')
    expect(engine.overlaps).toBe(0)
  })
})

describe('review fixes', () => {
  it('testing the voice while the briefing loads does not leave the player stuck', async () => {
    const { engine, player, st } = setup()
    player.play()
    player.test()
    expect(st().status).toBe('idle')
    await flush()
    player.play()
    await flush()
    engine.start()
    expect(st().status).toBe('playing')
  })

  it('fetches a fresh briefing when a finished one is played or replayed', async () => {
    const fetchBriefing = vi.fn(() => Promise.resolve(makeBriefing()))
    const { engine, player, st } = await playing({ fetchBriefing })
    const finish = () => {
      for (let i = 0; i < makeBriefing().sentences.length; i++) {
        engine.start()
        engine.end()
      }
      expect(st().status).toBe('ended')
    }
    finish()
    player.play()
    await flush()
    expect(fetchBriefing).toHaveBeenCalledTimes(2)
    finish()
    player.replay()
    await flush()
    expect(fetchBriefing).toHaveBeenCalledTimes(3)
  })
})

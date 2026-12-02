import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AnswerSpeaker, type BriefingControls } from '@/lib/answerSpeaker'
import type { PlayerStatus } from '@/lib/briefingPlayer'
import { DEFAULT_SETTINGS } from '@/lib/briefingSettings'
import { FakeEngine, voice } from './fakeSpeech'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup(status: PlayerStatus = 'idle', voices = [voice('Test Voice', 'en-GB')]) {
  const engine = new FakeEngine(voices)
  const briefing = { status }
  const pause = vi.fn(() => {
    engine.cancel() // like the real player: pausing silences the engine
    briefing.status = 'paused'
  })
  const stop = vi.fn(() => {
    engine.cancel()
    briefing.status = 'idle'
  })
  const controls: BriefingControls = {
    getState: () => ({ status: briefing.status, voice: voices[0] ?? null, settings: { ...DEFAULT_SETTINGS, rate: 1.25 } }),
    pause,
    stop,
  }
  return { engine, speaker: new AnswerSpeaker(engine, controls, 1000), pause, stop }
}

describe('AnswerSpeaker', () => {
  it('reads sentences one after another with the briefing voice and speed, never overlapping', () => {
    const { engine, speaker } = setup()
    speaker.speak(['One.', 'Two.', 'Three.'])
    expect(speaker.getState().status).toBe('starting')
    expect(engine.texts).toEqual(['One.'])
    expect(engine.last).toMatchObject({ voiceURI: 'Test Voice', rate: 1.25 })
    engine.start()
    expect(speaker.getState().status).toBe('speaking')
    engine.end()
    expect(engine.texts).toEqual(['One.', 'Two.'])
    expect(speaker.getState().index).toBe(1)
    engine.start()
    engine.end()
    engine.start()
    engine.end()
    expect(engine.texts).toEqual(['One.', 'Two.', 'Three.'])
    expect(speaker.getState()).toMatchObject({ status: 'idle', index: 0 })
    expect(engine.overlaps).toBe(0)
  })

  it('pauses a playing briefing first, and does not resume it by itself', () => {
    const { engine, speaker, pause, stop } = setup('playing')
    speaker.speak(['Answer.'])
    expect(pause).toHaveBeenCalledTimes(1)
    expect(stop).not.toHaveBeenCalled()
    expect(speaker.getState().pausedBriefing).toBe(true)
    engine.start()
    engine.end()
    expect(pause).toHaveBeenCalledTimes(1)
    expect(engine.overlaps).toBe(0)
  })

  it('pauses a briefing that is just starting, stops one that is still loading, leaves an idle one alone', () => {
    const starting = setup('starting')
    starting.speaker.speak(['A.'])
    expect(starting.pause).toHaveBeenCalled()
    const loading = setup('loading')
    loading.speaker.speak(['A.'])
    expect(loading.stop).toHaveBeenCalled()
    const idle = setup('idle')
    idle.speaker.speak(['A.'])
    expect(idle.pause).not.toHaveBeenCalled()
    expect(idle.stop).not.toHaveBeenCalled()
    expect(idle.speaker.getState().pausedBriefing).toBe(false)
  })

  it('ignores late events from an answer that was replaced', () => {
    const { engine, speaker } = setup()
    speaker.speak(['Old one.', 'Old two.'])
    const old = engine.last
    speaker.speak(['New.'])
    old.handlers.onEnd() // the cancelled utterance reports its end late
    old.handlers.onError('interrupted')
    expect(engine.texts).toEqual(['Old one.', 'New.']) // "Old two." was never spoken
    engine.start()
    expect(speaker.getState().status).toBe('speaking')
    expect(engine.overlaps).toBe(0)
  })

  it('stop() while nothing is being read leaves the engine alone (a playing briefing is not interrupted)', () => {
    const { engine, speaker } = setup('playing')
    speaker.stop()
    expect(engine.cancels).toBe(0)
    speaker.speak(['One.'])
    expect(engine.cancels).toBe(1) // only the briefing's own pause silenced it
  })

  it('stop() silences the engine and goes quiet', () => {
    const { engine, speaker } = setup()
    speaker.speak(['One.', 'Two.'])
    engine.start()
    speaker.stop()
    expect(speaker.getState().status).toBe('idle')
    expect(engine.cancels).toBeGreaterThan(0)
    engine.end(engine.spoken[0]) // late end of the stopped utterance
    expect(engine.texts).toEqual(['One.'])
  })

  it('says so when there are no voices, and speaks nothing', () => {
    const { engine, speaker } = setup('idle', [])
    speaker.speak(['One.'])
    expect(engine.texts).toEqual([])
    expect(speaker.getState()).toMatchObject({ status: 'error' })
    expect(speaker.getState().note).toMatch(/no speech voices/i)
  })

  it('reports silence when the browser never starts speaking', () => {
    const { speaker } = setup()
    speaker.speak(['One.'])
    vi.advanceTimersByTime(1100)
    expect(speaker.getState().status).toBe('error')
    expect(speaker.getState().note).toMatch(/did not start speaking/i)
  })

  it('treats a voice taken by someone else as a quiet stop, not an error', () => {
    const { engine, speaker } = setup()
    speaker.speak(['One.'])
    engine.start()
    engine.error('interrupted')
    expect(speaker.getState()).toMatchObject({ status: 'idle', note: null })
    engine.error('synthesis-failed') // an old utterance: ignored
  })

  it('reports a real speech error with the text still available', () => {
    const { engine, speaker } = setup()
    speaker.speak(['One.'])
    engine.error('synthesis-failed')
    expect(speaker.getState().status).toBe('error')
    expect(speaker.getState().note).toMatch(/shown as text/i)
  })
})

describe('when the briefing takes the voice over', () => {
  it('forgets the answer, does not cancel the engine, and ignores a late end', () => {
    const { engine, speaker } = setup()
    const cancel = vi.spyOn(engine, 'cancel')
    speaker.speak(['One.', 'Two.'])
    engine.start()
    cancel.mockClear()
    speaker.yieldVoice()
    expect(cancel).not.toHaveBeenCalled()
    expect(speaker.getState().status).toBe('idle')
    engine.end()
    expect(engine.texts).toEqual(['One.'])
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MESSAGES, VoiceInput } from '@/lib/voiceInput'
import { FakeMic, makeVoiceDeps } from './fakeVoice'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const flush = () => vi.advanceTimersByTimeAsync(0)

function setup(options: Parameters<typeof makeVoiceDeps>[0] = {}) {
  const fake = makeVoiceDeps(options)
  const finals: string[] = []
  const voice = new VoiceInput(fake.deps, !options.unsupported, (t) => finals.push(t))
  return Object.assign(fake, { voice, finals })
}

describe('VoiceInput', () => {
  it('never opens the microphone or the recogniser by itself', async () => {
    const t = setup()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(t.made).toHaveLength(0)
    expect(t.mic.opened).toBe(0)
    expect(t.voice.getState().status).toBe('idle')
  })

  it('listens, shows interim words, and hands over the final text once, then lets go of everything', async () => {
    const t = setup()
    t.voice.start()
    await flush()
    expect(t.voice.getState().status).toBe('starting')
    expect(t.rec.started).toBe(1)
    expect(t.rec.interimResults).toBe(true)
    expect(t.rec.continuous).toBe(false)
    t.rec.begin()
    expect(t.voice.getState().status).toBe('listening')
    t.rec.hear('how is luc')
    expect(t.voice.getState().interim).toBe('how is luc')
    t.rec.hear('How is Lucky Cement doing ', true)
    expect(t.finals).toEqual(['How is Lucky Cement doing'])
    expect(t.voice.getState()).toMatchObject({ status: 'done', final: 'How is Lucky Cement doing', interim: '' })
    expect(t.rec.aborted).toBe(1)
    expect(t.mic.released).toBe(true)
    t.rec.end() // a late "end" after the result must not produce a second answer
    expect(t.finals).toHaveLength(1)
  })

  it('shows the real input level, and only says it is metering when it is', async () => {
    const t = setup()
    t.voice.start()
    await flush()
    t.rec.begin()
    expect(t.voice.getState().metering).toBe(true)
    t.mic.amplitude = 0.4
    await vi.advanceTimersByTimeAsync(40)
    expect(t.voice.getState().level).toBeGreaterThan(0.5)
    t.mic.amplitude = 0
    await vi.advanceTimersByTimeAsync(40)
    expect(t.voice.getState().level).toBeLessThan(0.1)
    t.voice.cancel()
    expect(t.voice.getState().level).toBe(0)
  })

  it('still listens when the level meter is not possible (no getUserMedia)', async () => {
    const fake = makeVoiceDeps()
    fake.deps.audio = {}
    const voice = new VoiceInput(fake.deps, true)
    voice.start()
    await flush()
    fake.rec.begin()
    expect(voice.getState()).toMatchObject({ status: 'listening', metering: false })
  })

  it('explains a blocked microphone and releases what it opened', async () => {
    const t = setup({ mic: new FakeMic({ name: 'NotAllowedError' }) })
    t.voice.start()
    await flush()
    expect(t.voice.getState().status).toBe('error')
    expect(t.voice.getState().error).toEqual({ kind: 'denied', message: MESSAGES.denied })
    expect(MESSAGES.denied).toMatch(/blocked.*site settings/i)
    expect(t.rec.aborted).toBe(1)
  })

  it('explains a missing microphone', async () => {
    const t = setup({ mic: new FakeMic({ name: 'NotFoundError' }) })
    t.voice.start()
    await flush()
    expect(t.voice.getState().error?.kind).toBe('no-mic')
  })

  it('keeps going without a ring when the microphone is merely busy', async () => {
    const t = setup({ mic: new FakeMic({ name: 'NotReadableError' }) })
    t.voice.start()
    await flush()
    t.rec.begin()
    expect(t.voice.getState()).toMatchObject({ status: 'listening', error: null, metering: false })
  })

  it.each([
    ['not-allowed', 'denied'],
    ['service-not-allowed', 'blocked'],
    ['audio-capture', 'no-mic'],
    ['network', 'no-network'],
    ['no-speech', 'no-speech'],
    ['language-not-supported', 'other'],
  ])('maps the browser error "%s" to "%s" with a message that says what to do', async (code, kind) => {
    const t = setup()
    t.voice.start()
    await flush()
    t.rec.begin()
    t.rec.fail(code)
    expect(t.voice.getState().error?.kind).toBe(kind)
    expect(t.voice.getState().error?.message).toMatch(/type/i) // typing is always offered as the way out
    expect(t.mic.released).toBe(true)
  })

  it('ignores "aborted" (that is our own stop)', async () => {
    const t = setup()
    t.voice.start()
    await flush()
    t.rec.begin()
    t.rec.fail('aborted')
    expect(t.voice.getState().status).toBe('listening')
  })

  it('refuses to start while offline, and says why, without touching the microphone', async () => {
    const t = setup({ online: false })
    t.voice.start()
    await flush()
    expect(t.voice.getState().error?.kind).toBe('no-network')
    expect(t.mic.opened).toBe(0)
    expect(t.rec?.started ?? 0).toBe(0)
  })

  it('reports an unsupported browser', async () => {
    const t = setup({ unsupported: true })
    expect(t.voice.getState().supported).toBe(false)
    t.voice.start()
    expect(t.voice.getState().error?.kind).toBe('unsupported')
    expect(t.mic.opened).toBe(0)
  })

  it('ignores late results from a session that was cancelled', async () => {
    const t = setup()
    t.voice.start()
    await flush()
    const old = t.rec
    const lateResult = old.onresult
    const lateError = old.onerror
    t.voice.cancel()
    lateResult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'old question' }, length: 1 }] })
    lateError?.({ error: 'network' })
    expect(t.finals).toEqual([]) // handlers were also removed, so nothing arrives
    expect(t.voice.getState()).toMatchObject({ status: 'idle', error: null })
    // a second session is not disturbed by the first one's leftovers
    t.voice.start()
    await flush()
    t.rec.begin()
    t.rec.hear('new question', true)
    expect(t.finals).toEqual(['new question'])
  })

  it('lets go of a microphone that was granted after the session had already ended', async () => {
    const t = setup()
    t.voice.start()
    t.voice.cancel() // before the permission prompt was answered
    await flush()
    expect(t.mic.tracks).toHaveLength(1)
    expect(t.mic.tracks[0].stop).toHaveBeenCalled()
    expect(t.voice.getState().metering).toBe(false)
  })

  it('stop() takes what was heard so far, or says nothing was heard', async () => {
    const heard = setup()
    heard.voice.start()
    await flush()
    heard.rec.begin()
    heard.rec.hear('market today')
    heard.voice.stop()
    expect(heard.rec.stopped).toBe(1)
    heard.rec.end()
    expect(heard.finals).toEqual(['market today'])

    const silent = setup()
    silent.voice.start()
    await flush()
    silent.rec.begin()
    silent.voice.stop()
    await vi.advanceTimersByTimeAsync(1000)
    expect(silent.voice.getState().error?.kind).toBe('no-speech')
    expect(silent.mic.released).toBe(true)
  })

  it('stops listening by itself after the longest allowed time', async () => {
    const t = setup()
    t.voice.start()
    await flush()
    t.rec.begin()
    await vi.advanceTimersByTimeAsync(5100)
    expect(t.voice.getState().error?.kind).toBe('no-speech')
    expect(t.mic.released).toBe(true)
  })

  it('dispose() releases the microphone and silences listeners', async () => {
    const t = setup()
    t.voice.start()
    await flush()
    t.rec.begin()
    t.voice.dispose()
    expect(t.mic.released).toBe(true)
    expect(t.rec.aborted).toBe(1)
  })
})

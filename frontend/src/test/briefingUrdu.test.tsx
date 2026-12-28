/**
 * Urdu narration: an Urdu voice (ur-PK) gets the Urdu briefing from the backend, the transcript shows the very
 * same sentences right-to-left, and an Urdu voice is never made to read English text.
 */
import { render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Transcript } from '@/components/briefing/Transcript'
import type { Briefing, BriefingLang } from '@/lib/api'
import { BriefingPlayer } from '@/lib/briefingPlayer'
import { DEFAULT_SETTINGS, type BriefingSettings } from '@/lib/briefingSettings'
import { briefingLanguage, isUrduVoice } from '@/lib/speech'
import { FakeEngine, makeBriefing, makeUrduBriefing, voice } from './fakeSpeech'

const flush = () => vi.advanceTimersByTimeAsync(0)
const ASAD = voice('Microsoft Asad - Urdu (Pakistan)', 'ur-PK')
const ENGLISH = voice('Microsoft Natural', 'en-GB')

type Fetch = (length: BriefingSettings['length'], lang: BriefingLang) => Promise<Briefing>
const byLanguage: Fetch = (_l, lang) => Promise.resolve(lang === 'ur' ? makeUrduBriefing() : makeBriefing())

function setup(opts: { voiceURI?: string | null; voices?: ReturnType<typeof voice>[]; fetch?: Fetch } = {}) {
  const engine = new FakeEngine(opts.voices ?? [ENGLISH, ASAD])
  const fetchBriefing = vi.fn(opts.fetch ?? byLanguage)
  const player = new BriefingPlayer({
    engine,
    fetchBriefing,
    settings: { ...DEFAULT_SETTINGS, voiceURI: opts.voiceURI ?? null },
    watchdogMs: 3000,
    voiceWaitMs: 1000,
  })
  const detach = player.attach()
  return { engine, player, fetchBriefing, detach, st: () => player.getState() }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('which language goes with a voice', () => {
  it('only ur voices are Urdu', () => {
    expect(isUrduVoice(ASAD)).toBe(true)
    expect(isUrduVoice(voice('x', 'ur_PK'))).toBe(true)
    expect(isUrduVoice(voice('x', 'ur'))).toBe(true)
    expect(isUrduVoice(ENGLISH)).toBe(false)
    expect(isUrduVoice(voice('x', 'uk-UA'))).toBe(false) // Ukrainian, not Urdu
    expect(briefingLanguage(null)).toBe('en')
  })
})

describe('Urdu narration', () => {
  it('an Urdu voice fetches and speaks the Urdu briefing; transcript and voice share the same sentences', async () => {
    const { engine, player, fetchBriefing, st } = setup({ voiceURI: ASAD.voiceURI })
    player.play()
    await flush()
    expect(fetchBriefing).toHaveBeenCalledWith('standard', 'ur')
    expect(st().brief?.lang).toBe('ur')
    expect(engine.last.voiceURI).toBe(ASAD.voiceURI)
    // Play it all the way through: every spoken line is the Urdu `speech` of the sentence on screen.
    for (let i = 0; i < 5; i++) engine.speakThrough()
    expect(engine.texts).toEqual(makeUrduBriefing().sentences.map((s) => s.speech))
    expect(st().status).toBe('ended')
    expect(engine.overlaps).toBe(0)
  })

  it('an English voice keeps the English briefing', async () => {
    const { engine, player, fetchBriefing } = setup({ voiceURI: ENGLISH.voiceURI })
    player.play()
    await flush()
    expect(fetchBriefing).toHaveBeenCalledWith('standard', 'en')
    expect(engine.last.text).toBe(makeBriefing().sentences[0].speech)
  })

  it('follows the length and speed settings in Urdu too', async () => {
    const { engine, player, fetchBriefing } = setup({ voiceURI: ASAD.voiceURI })
    player.setLength('detailed')
    player.setRate(1.5)
    player.play()
    await flush()
    expect(fetchBriefing).toHaveBeenCalledWith('detailed', 'ur')
    expect(engine.last.rate).toBe(1.5)
  })

  it('says clearly when the Urdu version is missing, and never reads English with the Urdu voice', async () => {
    const { engine, player, st } = setup({ voiceURI: ASAD.voiceURI, fetch: () => Promise.resolve(makeBriefing()) })
    player.play()
    await flush()
    expect(engine.spoken).toHaveLength(0)
    expect(st().status).toBe('error')
    expect(st().error?.kind).toBe('translation')
    expect(st().error?.message).toMatch(/Urdu version/)
    expect(st().brief).toBeNull() // the English text is not shown as if it were the Urdu briefing
  })

  it('treats an "ur" reply with no Urdu letters as missing too', async () => {
    const fake = makeBriefing({ lang: 'ur' })
    const { engine, player, st } = setup({ voiceURI: ASAD.voiceURI, fetch: () => Promise.resolve(fake) })
    player.play()
    await flush()
    expect(engine.spoken).toHaveLength(0)
    expect(st().error?.kind).toBe('translation')
  })

  it('switching to an Urdu voice while playing re-fetches in Urdu and carries on from the same section', async () => {
    const { engine, player, fetchBriefing, st } = setup({ voiceURI: ENGLISH.voiceURI })
    player.play()
    await flush()
    engine.start()
    player.nextSection() // English "Your portfolio" starts at sentence 2
    engine.start()
    expect(st().index).toBe(2)
    player.setVoice(ASAD.voiceURI)
    await flush()
    expect(fetchBriefing).toHaveBeenLastCalledWith('standard', 'ur')
    expect(st().brief?.lang).toBe('ur')
    expect(st().index).toBe(1) // Urdu "آپ کا پورٹ فولیو" starts at sentence 1
    expect(engine.last.text).toBe(makeUrduBriefing().sentences[1].speech)
    expect(engine.last.voiceURI).toBe(ASAD.voiceURI)
    expect(engine.overlaps).toBe(0)
  })

  it('switching language while paused stays paused, on the new language, and resume speaks it', async () => {
    const { engine, player, st } = setup({ voiceURI: ASAD.voiceURI })
    player.play()
    await flush()
    engine.start()
    player.pause()
    const spoken = engine.spoken.length
    player.setVoice(ENGLISH.voiceURI)
    await flush()
    expect(st().status).toBe('paused')
    expect(st().brief?.lang ?? 'en').toBe('en')
    expect(engine.spoken).toHaveLength(spoken) // nothing said while paused
    player.resume()
    await flush()
    expect(engine.last.text).toBe(makeBriefing().sentences[0].speech)
  })

  it('pause, resume and section skips work on the Urdu briefing', async () => {
    const { engine, player, st } = setup({ voiceURI: ASAD.voiceURI })
    player.play()
    await flush()
    engine.start()
    player.nextSection()
    expect(engine.last.text).toBe(makeUrduBriefing().sentences[1].speech)
    engine.start()
    player.pause()
    expect(st().status).toBe('paused')
    player.resume()
    await flush()
    expect(engine.last.text).toBe(makeUrduBriefing().sentences[1].speech)
    player.prevSection()
    expect(st().index).toBe(0) // already at this section's start, so back to the market section
    expect(engine.last.text).toBe(makeUrduBriefing().sentences[0].speech)
  })

  it('a saved Urdu voice that loads late still gets the Urdu text, never English', async () => {
    const { engine, player, fetchBriefing, st } = setup({ voiceURI: ASAD.voiceURI, voices: [] })
    player.play() // no voices yet: the language is not known, so English is fetched first
    await flush()
    expect(fetchBriefing).toHaveBeenLastCalledWith('standard', 'en')
    engine.setVoices([ENGLISH, ASAD]) // the saved Urdu voice appears
    await flush()
    expect(fetchBriefing).toHaveBeenLastCalledWith('standard', 'ur')
    expect(engine.spoken.every((s) => /[\u0600-\u06FF]/.test(s.text))).toBe(true)
    expect(engine.last.voiceURI).toBe(ASAD.voiceURI)
    expect(st().brief?.lang).toBe('ur')
  })

  it('"Test voice" with an Urdu voice says an Urdu sentence', () => {
    const { engine, player } = setup({ voiceURI: ASAD.voiceURI })
    player.test()
    expect(engine.last.text).toMatch(/[\u0600-\u06FF]/)
    player.setVoice(ENGLISH.voiceURI)
    player.test()
    expect(engine.last.text).toMatch(/^This is how the briefing will sound/)
  })
})

describe('the Urdu transcript', () => {
  it('is right-to-left, marked as Urdu, highlights the spoken sentence and keeps numbers intact', () => {
    vi.useRealTimers()
    const brief = makeUrduBriefing()
    render(<Transcript brief={brief} index={1} charIndex={null} playing onSeek={() => {}} />)
    const box = screen.getByTestId('transcript')
    expect(box).toHaveAttribute('dir', 'rtl')
    expect(box).toHaveAttribute('lang', 'ur')
    expect(within(box).getByRole('heading', { name: 'آپ کا پورٹ فولیو' })).toHaveClass('urdu')
    const current = box.querySelector('[aria-current="true"]')
    expect(current).toHaveTextContent(brief.sentences[1].text)
    expect(current?.textContent).toContain('\u20663,200\u2069') // the number sits in a left-to-right isolate
    expect(current).toHaveClass('urdu', 'text-start', 'border-s-4')
  })

  it('the English transcript is unchanged (left-to-right, no Urdu font)', () => {
    vi.useRealTimers()
    render(<Transcript brief={makeBriefing()} index={0} charIndex={null} playing onSeek={() => {}} />)
    const box = screen.getByTestId('transcript')
    expect(box).not.toHaveAttribute('dir')
    expect(box.querySelector('[aria-current="true"]')).not.toHaveClass('urdu')
  })
})

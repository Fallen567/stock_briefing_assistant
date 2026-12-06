import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { describeClick, routePattern } from '@/lib/studyEvents'
import {
  _setStudyEnvironment, activeSession, buildCsv, csvCell, CSV_COLUMNS, deleteAllStudyData, endTask, getStudySnapshot, giveConsent, isParticipantCode,
  logStudyEvent, MAX_EVENTS, orderedTasks, parseStudy, sanitizeTarget, saveSus, startSession, startTask, stopSession, STUDY_KEY, STUDY_TASKS,
  type StudyStorage,
} from '@/lib/study'

function memoryStorage(): StudyStorage & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) }
}
let now = 1_700_000_000_000 // a fixed instant: no test depends on today's date
let store = memoryStorage()
const tick = (ms: number) => void (now += ms)

beforeEach(() => {
  now = 1_700_000_000_000
  store = memoryStorage()
  _setStudyEnvironment({ storage: store, clock: () => now })
  deleteAllStudyData()
})
afterEach(() => deleteAllStudyData())

const begin = (code = 'P01') => {
  giveConsent()
  return startSession({ participant: code, condition: 'quiet', order: 'listed' })
}

it('the timer stops when they say they are done, not when the rating is saved', () => {
  begin()
  startTask('T1')
  tick(10_000)
  const pressedDone = now
  tick(25_000) // answering the two questions
  expect(endTask('done', { seq: 5, errors: 0 }, pressedDone)).toBe(true)
  expect(getStudySnapshot().data.results[0].durationMs).toBe(10_000)
})

describe('off by default: nothing is logged', () => {
  it('records nothing without a running session, even after consent', () => {
    giveConsent()
    logStudyEvent('click', 'play-button', 'pointer')
    expect(getStudySnapshot().data.events).toHaveLength(0)
    expect(activeSession()).toBeNull()
  })
  it('records nothing after the session is stopped', () => {
    begin()
    logStudyEvent('click', 'a', 'pointer')
    stopSession()
    const n = getStudySnapshot().data.events.length
    logStudyEvent('click', 'b', 'pointer')
    expect(getStudySnapshot().data.events).toHaveLength(n)
    expect(activeSession()).toBeNull()
  })
})

describe('participant codes', () => {
  it('accepts codes and refuses names', () => {
    for (const ok of ['P01', 'p7', 'PP123', 'a1']) expect(isParticipantCode(ok), ok).toBe(true)
    for (const bad of ['', 'Sara', 'John Smith', 'P', '01', 'P1234', '=cmd', 'a@b.pk']) expect(isParticipantCode(bad), bad).toBe(false)
    expect(startSession({ participant: 'Sara', condition: 'quiet', order: 'listed' })).toBeNull()
  })
  it('stores the code in upper case and allows only one running session', () => {
    expect(begin('p02')).not.toBeNull()
    expect(activeSession()?.participant).toBe('P02')
    expect(startSession({ participant: 'P03', condition: 'quiet', order: 'listed' })).toBeNull()
  })
})

describe('tasks, timing and ratings', () => {
  it('times a task, keeps the rating and errors, and does not allow a repeat or a parallel task', () => {
    begin()
    expect(startTask('T1')).toBe(true)
    expect(startTask('T2')).toBe(false) // one at a time
    tick(65_000)
    expect(endTask('done', { seq: 6, errors: 2 })).toBe(true)
    const r = getStudySnapshot().data.results[0]
    expect(r).toMatchObject({ task: 'T1', outcome: 'done', durationMs: 65_000, seq: 6, errors: 2 })
    expect(startTask('T1')).toBe(false) // already done
    expect(startTask('T9')).toBe(false) // unknown
  })
  it('needs a rating for done, but not for give up', () => {
    begin()
    startTask('T1')
    expect(endTask('done', { seq: null, errors: 0 })).toBe(false)
    expect(endTask('done', { seq: 8, errors: 0 })).toBe(false) // out of range
    expect(endTask('gave_up', { seq: null, errors: 0 })).toBe(true)
    expect(getStudySnapshot().data.results[0]).toMatchObject({ outcome: 'gave_up', seq: null })
  })
  it('reversed order lists the same tasks backwards', () => {
    const rev = orderedTasks({ order: 'reversed' }).map((t) => t.id)
    expect(rev).toEqual(STUDY_TASKS.map((t) => t.id).reverse())
  })
  it('survives a reload (state is read back from storage)', () => {
    begin()
    startTask('T3')
    tick(1000)
    _setStudyEnvironment({}) // re-read, as after a page reload
    expect(activeSession()?.currentTask).toBe('T3')
    expect(activeSession()?.taskStartedAt).not.toBeNull()
  })
})

describe('events carry only coarse information', () => {
  it('sanitises targets: no symbols, numbers or free text', () => {
    expect(sanitizeTarget('add-holding')).toBe('add-holding')
    expect(sanitizeTarget('row-OGDC')).toBe('row-*')
    expect(sanitizeTarget('lot 1500 shares')).toBe('other') // free text is dropped, not cleaned
    expect(sanitizeTarget('lot-1500')).toBe('lot-#')
    expect(sanitizeTarget('x'.repeat(200)).length).toBeLessThanOrEqual(60)
  })
  it('turns routes into patterns (no stock symbol)', () => {
    expect(routePattern('/stock/OGDC', '')).toBe('/stock/:symbol')
    expect(routePattern('/portfolio', '?view=relationships')).toBe('/portfolio?view=relationships')
    expect(routePattern('/portfolio', '?view=evil')).toBe('/portfolio')
  })
  it('describes a click by control id and modality, never by its text', () => {
    document.body.innerHTML = `<button data-testid="play-btn">Play 5,000 shares of OGDC</button><a href="/stock/HBL">HBL Rs 4,200</a><button>Save</button>`
    const [b, a, plain] = [...document.querySelectorAll('button, a')]
    expect(describeClick(b, 0, '')).toEqual({ target: 'play-btn', modality: 'keyboard' })
    expect(describeClick(b, 1, 'mouse')).toEqual({ target: 'play-btn', modality: 'pointer' })
    expect(describeClick(a, 1, 'touch')).toEqual({ target: 'link:/stock/:symbol', modality: 'pointer' })
    expect(describeClick(plain, 1, 'mouse')).toEqual({ target: 'button', modality: 'pointer' })
    expect(describeClick(document.body, 1, 'mouse')).toBeNull()
  })
  it('keeps the whole log free of what a person might type', () => {
    begin()
    logStudyEvent('click', 'Heard: should I buy OGDC for Rs 5000', 'voice')
    const json = JSON.stringify(getStudySnapshot().data)
    expect(json).not.toMatch(/OGDC|5000|should/i)
  })
})

describe('storage limits and failures', () => {
  it('keeps at most MAX_EVENTS events and counts the dropped ones', () => {
    begin()
    for (let i = 0; i < MAX_EVENTS + 25; i++) logStudyEvent('click', 'x', 'pointer')
    const d = getStudySnapshot().data
    expect(d.events.length).toBe(MAX_EVENTS)
    expect(d.dropped).toBeGreaterThanOrEqual(25)
  }, 20_000) // thousands of saves in a row: slow under a full parallel run, not a real-use pattern
  it('keeps working in memory, and says so, when storage is blocked', () => {
    const blocked: StudyStorage = {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
      setItem: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
      removeItem: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
    }
    _setStudyEnvironment({ storage: blocked })
    expect(getStudySnapshot().persistent).toBe(false)
    giveConsent()
    expect(startSession({ participant: 'P01', condition: 'quiet', order: 'listed' })).not.toBeNull()
    logStudyEvent('click', 'x', 'pointer')
    expect(getStudySnapshot().persistent).toBe(false)
    expect(getStudySnapshot().data.events.length).toBeGreaterThan(0)
    expect(buildCsv()).toContain('click')
  })
  it('ignores corrupt or hand-edited storage', () => {
    for (const raw of ['not json', '{"v":2}', 'null', '[]', '{"v":1,"events":"x","sessions":[{"participant":"Sara"}]}']) {
      const d = parseStudy(raw)
      expect(d.events).toEqual([])
      expect(d.sessions.every((s) => isParticipantCode(s.participant))).toBe(true)
    }
  })
  it('delete-all removes everything from the store and from storage', () => {
    begin()
    startTask('T1')
    endTask('gave_up', { seq: null, errors: 0 })
    expect(store.map.has(STUDY_KEY)).toBe(true)
    deleteAllStudyData()
    expect(getStudySnapshot().data.events).toHaveLength(0)
    expect(getStudySnapshot().data.consentAt).toBeNull()
    expect(activeSession()).toBeNull()
    expect(store.map.has(STUDY_KEY)).toBe(false)
  })
})

describe('SUS in the study', () => {
  it('saves a complete questionnaire with its score and refuses a partial one', () => {
    begin()
    expect(saveSus([5, 1, 5, 1, 5, 1, 5, 1, 5])).toBeNull()
    expect(saveSus([5, 1, 5, 1, 5, 1, 5, 1, 5, 1])).toBe(100)
    expect(saveSus([4, 2, 5, 1, 4, 2, 4, 2, 5, 1])).toBe(85) // saving again replaces the earlier one for this session
    expect(getStudySnapshot().data.sus).toHaveLength(1)
  })
})

describe('CSV export', () => {
  it('has the documented columns first and CRLF row ends', () => {
    begin()
    const csv = buildCsv()
    expect(csv.split('\r\n')[0]).toBe(CSV_COLUMNS.join(','))
    expect(csv.endsWith('\r\n')).toBe(true)
    expect(CSV_COLUMNS).toHaveLength(16)
  })
  it('quotes commas, quotes and line breaks and doubles inner quotes', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"')
    expect(csvCell(' padded')).toBe('" padded"')
    expect(csvCell(null)).toBe('')
    expect(csvCell(42)).toBe('42')
  })
  it('defuses spreadsheet formulas', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvCell('+1')).toBe("'+1")
    expect(csvCell('-1')).toBe("'-1")
    expect(csvCell('@cmd')).toBe("'@cmd")
    expect(csvCell('\tTab')).toBe("'\tTab")
    expect(csvCell('=1,2')).toBe(`"'=1,2"`)
  })
  it('every row has exactly 16 fields and the data is in the right columns', () => {
    begin('P05')
    startTask('T1')
    logStudyEvent('click', 'play-button', 'keyboard')
    tick(12_000)
    endTask('done', { seq: 7, errors: 1 })
    saveSus([4, 2, 5, 1, 4, 2, 4, 2, 5, 1])
    const lines = buildCsv().trim().split('\r\n')
    const rows = lines.map((l) => l.split(','))
    for (const r of rows) expect(r, lines.join('\n')).toHaveLength(16)
    const head = rows[0]
    const col = (row: string[], name: string) => row[head.indexOf(name)]
    const task = rows.find((r) => r[0] === 'task')!
    expect(col(task, 'participant')).toBe('P05')
    expect(col(task, 'task_id')).toBe('T1')
    expect(col(task, 'outcome')).toBe('done')
    expect(col(task, 'duration_ms')).toBe('12000')
    expect(col(task, 'seq_1_7')).toBe('7')
    expect(col(task, 'errors')).toBe('1')
    const click = rows.find((r) => r[0] === 'event' && col(r, 'event') === 'click')!
    expect(col(click, 'target')).toBe('play-button')
    expect(col(click, 'modality')).toBe('keyboard')
    expect(col(click, 'task_id')).toBe('T1')
    expect(rows.filter((r) => r[0] === 'sus_item')).toHaveLength(10)
    expect(col(rows.find((r) => r[0] === 'sus_item' && col(r, 'sus_item') === '3')!, 'sus_response')).toBe('5')
    expect(col(rows.find((r) => r[0] === 'sus_total')!, 'sus_score')).toBe('85')
    expect(col(task, 'timestamp_utc')).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
  })
})

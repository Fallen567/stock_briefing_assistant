import { afterEach, expect, it } from 'vitest'
import { learn, preference, personalize, readLearning, setLearning } from '@/lib/learning'

afterEach(() => { setLearning(false) })

it('requires opt-in, ignores arbitrary text and clears the profile', () => {
  setLearning(false)
  learn('topic', 'market')
  expect(readLearning()).toBeNull()
  setLearning(true)
  learn('topic', 'private question')
  expect(readLearning()).toEqual({})
  learn('input', 'voice')
  expect(readLearning()?.input).toEqual(['voice'])
  setLearning(true)
  expect(readLearning()).toEqual({})
})

it('waits for a clear pattern and forgets older events', () => {
  setLearning(true)
  for (let i = 0; i < 10; i++) {
    if (i === 2) expect(preference(readLearning()?.time)).toBeUndefined()
    learn('time', 'morning')
  }
  expect(preference(readLearning()?.time)).toBe('morning')
  for (let i = 0; i < 5; i++) learn('time', 'evening')
  expect(preference(readLearning()?.time)).toBeUndefined()
  learn('time', 'evening')
  expect(preference(readLearning()?.time)).toBe('evening')
})

it('only breaks ties without mutating the report', () => {
  const items = ['a','b','c'].map((category, i) => ({ category, score: i ? 1 : 2, severity: 'attention' }))
  expect(personalize(items, 'c')).toEqual([items[0], items[2], items[1]])
  expect(items[1].category).toBe('b')
})

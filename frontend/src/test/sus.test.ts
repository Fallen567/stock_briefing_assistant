import { describe, expect, it } from 'vitest'
import { listNumbers, SUS_ITEMS, SUS_SCALE, susMissing, susScore } from '@/lib/sus'

describe('SUS wording', () => {
  it('has the ten standard statements in the standard order', () => {
    expect(SUS_ITEMS).toHaveLength(10)
    expect(SUS_ITEMS[0]).toBe('I think that I would like to use this system frequently.')
    expect(SUS_ITEMS[1]).toBe('I found the system unnecessarily complex.')
    expect(SUS_ITEMS[2]).toBe('I thought the system was easy to use.')
    expect(SUS_ITEMS[3]).toBe('I think that I would need the support of a technical person to be able to use this system.')
    expect(SUS_ITEMS[4]).toBe('I found the various functions in this system were well integrated.')
    expect(SUS_ITEMS[5]).toBe('I thought there was too much inconsistency in this system.')
    expect(SUS_ITEMS[6]).toBe('I would imagine that most people would learn to use this system very quickly.')
    expect(SUS_ITEMS[7]).toBe('I found the system very cumbersome to use.')
    expect(SUS_ITEMS[8]).toBe('I felt very confident using the system.')
    expect(SUS_ITEMS[9]).toBe('I needed to learn a lot of things before I could get going with this system.')
    expect(SUS_SCALE).toEqual(['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'])
  })
})

describe('SUS scoring (odd: x-1, even: 5-x, sum times 2.5)', () => {
  it('best possible answers score 100', () => {
    // odd items 5 -> 4 each (5 items = 20); even items 1 -> 4 each (= 20); 40 * 2.5 = 100
    expect(susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 1])).toBe(100)
  })
  it('worst possible answers score 0', () => {
    // odd items 1 -> 0; even items 5 -> 0
    expect(susScore([1, 5, 1, 5, 1, 5, 1, 5, 1, 5])).toBe(0)
  })
  it('all neutral (3) scores 50', () => {
    // odd: 2 each = 10; even: 2 each = 10; 20 * 2.5 = 50
    expect(susScore([3, 3, 3, 3, 3, 3, 3, 3, 3, 3])).toBe(50)
  })
  it('all 1s scores 50 (the odd items give 0, the even items give 4 each: 20 * 2.5)', () => {
    expect(susScore([1, 1, 1, 1, 1, 1, 1, 1, 1, 1])).toBe(50)
  })
  it('all 5s scores 50 (odd 4 each = 20, even 0)', () => {
    expect(susScore([5, 5, 5, 5, 5, 5, 5, 5, 5, 5])).toBe(50)
  })
  it('a mixed example worked by hand: 85', () => {
    // answers 4,2,5,1,4,2,4,2,5,1
    // odd items (1,3,5,7,9) answered 4,5,4,4,5 -> 3,4,3,3,4 = 17
    // even items (2,4,6,8,10) answered 2,1,2,2,1 -> 3,4,3,3,4 = 17
    // (17 + 17) * 2.5 = 85
    expect(susScore([4, 2, 5, 1, 4, 2, 4, 2, 5, 1])).toBe(85)
  })
  it('a second mixed example with a half point: 67.5', () => {
    // answers 4,2,4,2,3,3,4,2,3,3
    // odd: 4,4,3,4,3 -> 3,3,2,3,2 = 13 ; even: 2,2,3,2,3 -> 3,3,2,3,2 = 13 ; 26 * 2.5 = 65  (hand-check below)
    expect(susScore([4, 2, 4, 2, 3, 3, 4, 2, 3, 3])).toBe(65)
    // answers 4,2,4,2,4,3,4,2,3,3: odd 4,4,4,4,3 -> 3,3,3,3,2 = 14 ; even 2,2,3,2,3 -> 3,3,2,3,2 = 13 ; 27 * 2.5 = 67.5
    expect(susScore([4, 2, 4, 2, 4, 3, 4, 2, 3, 3])).toBe(67.5)
  })
})

describe('SUS completeness', () => {
  it('has no score until every statement is answered, and names the missing ones', () => {
    const partial = [5, 1, null, 1, 5, 1, undefined, 1, 5, 1]
    expect(susScore(partial)).toBeNull()
    expect(susMissing(partial)).toEqual([3, 7])
    expect(susMissing([])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })
  it('rejects values outside 1 to 5 and non-integers', () => {
    expect(susMissing([0, 6, 1.5, 2, 3, 4, 5, 1, 2, 3])).toEqual([1, 2, 3])
    expect(susScore([0, 1, 1, 1, 1, 1, 1, 1, 1, 1])).toBeNull()
  })
  it('lists numbers for the message', () => {
    expect(listNumbers([3])).toBe('3')
    expect(listNumbers([3, 7])).toBe('3 and 7')
    expect(listNumbers([2, 5, 9])).toBe('2, 5 and 9')
  })
})

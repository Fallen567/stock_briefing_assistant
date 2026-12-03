/**
 * System Usability Scale (SUS), John Brooke, 1986: ten statements answered from 1 (strongly disagree) to 5 (strongly
 * agree). The wording below is the standard published wording; do not reword it, or results can no longer be compared
 * with other studies.
 *
 * Scoring (the standard way):
 *  - Odd-numbered statements are positive ("I think I would like to use this system frequently"): contribution = answer - 1.
 *  - Even-numbered statements are negative ("I found the system unnecessarily complex"): contribution = 5 - answer.
 *  - Add the ten contributions (0 to 40) and multiply by 2.5, giving 0 to 100.
 * The result is a SCORE, not a percentage: 70 does not mean "70% good". Many studies report an average around 68.
 */
export const SUS_ITEMS: readonly string[] = [
  'I think that I would like to use this system frequently.',
  'I found the system unnecessarily complex.',
  'I thought the system was easy to use.',
  'I think that I would need the support of a technical person to be able to use this system.',
  'I found the various functions in this system were well integrated.',
  'I thought there was too much inconsistency in this system.',
  'I would imagine that most people would learn to use this system very quickly.',
  'I found the system very cumbersome to use.',
  'I felt very confident using the system.',
  'I needed to learn a lot of things before I could get going with this system.',
]

export const SUS_SCALE: readonly string[] = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree']

export type SusAnswers = (number | null | undefined)[]

const valid = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 5

/** The 1-based numbers of the statements that still have no valid answer (empty when the questionnaire is complete). */
export function susMissing(answers: SusAnswers): number[] {
  return SUS_ITEMS.map((_, i) => (valid(answers[i]) ? 0 : i + 1)).filter((n) => n > 0)
}

/** The SUS score (0 to 100), or null while any statement is unanswered (a partial score would be misleading). */
export function susScore(answers: SusAnswers): number | null {
  if (susMissing(answers).length > 0) return null
  let sum = 0
  for (let i = 0; i < 10; i++) {
    const x = answers[i] as number
    sum += i % 2 === 0 ? x - 1 : 5 - x // index 0 is statement 1 (odd), index 1 is statement 2 (even)
  }
  return sum * 2.5
}

/** "3", "3 and 7", "2, 5 and 9": used in the message that names the unanswered statements. */
export function listNumbers(nums: number[]): string {
  if (nums.length <= 1) return nums.join('')
  return `${nums.slice(0, -1).join(', ')} and ${nums[nums.length - 1]}`
}

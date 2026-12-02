/** Mirrors backend/config/insights.yaml `banned_words` (whole words, case-insensitive). */
const BANNED = ['buy', 'sell', 'hold', 'should', 'recommend', 'opportunity', 'undervalued', 'overvalued', 'cheap', 'bargain', 'time to', 'act now', 'guaranteed']
export const bannedIn = (text: string) => BANNED.filter((w) => new RegExp(`(?<![a-z])${w}(?![a-z])`, 'i').test(text))



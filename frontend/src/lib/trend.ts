/** Wording for a trend line that doesn't have enough saved closes yet. */
export const MIN_TREND_POINTS = 5

/** Said instead of a line when there are too few saved closes: we never draw a trend from nothing. */
export function collectingText(have: number, minPoints = MIN_TREND_POINTS, compact = false) {
  return compact ? `Collecting (${have} of ${minPoints})` : `Trend appears after ${minPoints} trading days of saved prices (${have} so far).`
}

import { ArrowDown, ArrowUp, Minus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatPercent, formatPoints, formatRs, trendOf } from '@/lib/format'

interface Props {
  value: number
  kind?: 'percent' | 'rs' | 'pp'
  className?: string
}

const WORDS = { up: 'up', down: 'down', flat: 'unchanged' } as const

/**
 * A gain/loss figure. Colour (blue/orange, colour-blind safe) is a bonus: the SIGN and the ARROW
 * carry the meaning, and a screen reader hears "up 1.80 percent" (Gilbert: comparable experience).
 */
export function Delta({ value, kind = 'percent', className }: Props) {
  const trend = trendOf(value)
  const Icon = trend === 'up' ? ArrowUp : trend === 'down' ? ArrowDown : Minus
  const text = kind === 'percent' ? formatPercent(value) : kind === 'pp' ? formatPoints(value) : formatRs(value, { signed: true })
  const unit = kind === 'percent' ? 'percent' : kind === 'pp' ? 'percentage points' : 'rupees'
  const spoken = `${WORDS[trend]} ${Math.abs(value).toFixed(2)} ${unit}`
  return (
    <span
      className={cn(
        'num inline-flex items-center gap-1 whitespace-nowrap font-semibold',
        trend === 'up' && 'text-gain',
        trend === 'down' && 'text-loss',
        trend === 'flat' && 'text-muted',
        className,
      )}
    >
      <Icon aria-hidden="true" size={16} strokeWidth={3} />
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{spoken}</span>
    </span>
  )
}

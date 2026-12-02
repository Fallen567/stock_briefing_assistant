import { InfoPopover } from '@/components/charts/InfoPopover'
import { Badge } from '@/components/ui/badge'

/** The one explanation of the KMI-30 label, used wherever the badge appears. */
export const KMI30_EXPLANATION =
  'The KMI-30 is a share-price index published by the Pakistan Stock Exchange. Its members are chosen with Shariah screening rules set by the index sponsors. ' +
  'This label only says the company is currently listed as a member of that index, which is a fact from the PSX data. ' +
  'It is not a religious ruling or a certificate. A company that does not show the label is simply not shown as a member: nothing is claimed about it either way.'

/**
 * "KMI-30 index member". Shown only for companies PSX lists in the KMI-30 index, and never for anyone else, so the
 * absence of the label claims nothing. With `explain` it carries a (i) popover that says what the label means.
 */
export function Kmi30Badge({ member, explain = false }: { member: boolean; explain?: boolean }) {
  if (!member) return null
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-testid="kmi30-badge">
      <Badge>KMI-30 index member</Badge>
      {explain && (
        <InfoPopover label="What this means" ariaLabel="What KMI-30 index member means">
          <p>{KMI30_EXPLANATION}</p>
        </InfoPopover>
      )}
    </span>
  )
}

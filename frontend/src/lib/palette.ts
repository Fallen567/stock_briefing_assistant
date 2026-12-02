/** The command palette's list: which commands and pages match what was typed. Pure, so it is unit-tested. */
export interface PaletteItem {
  id: string
  group: 'Pages' | 'Actions' | 'Stocks'
  label: string
  /** Extra words that also find it ("add" finds "Add a holding"). */
  keywords?: string
  hint?: string
  /** Keyboard shortcut shown on the right, if any. */
  keys?: string
  run: () => void
}

export const GROUP_ORDER: PaletteItem['group'][] = ['Pages', 'Actions', 'Stocks']

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Every typed word must start a word of the label or keywords ("port" finds Portfolio, "go sett" finds Go to Settings). */
export function matches(item: Pick<PaletteItem, 'label' | 'keywords'>, query: string): boolean {
  const q = norm(query)
  if (!q) return true
  const words = norm(`${item.label} ${item.keywords ?? ''}`).split(' ')
  return q.split(' ').every((t) => words.some((w) => w.startsWith(t)))
}

/** Items in group order, each group in the order given. Stocks are not filtered here (the server searched them). */
export function arrange(items: PaletteItem[], query: string): PaletteItem[] {
  const shown = items.filter((i) => i.group === 'Stocks' || matches(i, query))
  return GROUP_ORDER.flatMap((g) => shown.filter((i) => i.group === g))
}

/** Move the highlighted row with the arrow keys, wrapping at both ends. */
export function moveActive(current: number, count: number, key: 'ArrowDown' | 'ArrowUp' | 'Home' | 'End'): number {
  if (count === 0) return -1
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (current < 0) return key === 'ArrowDown' ? 0 : count - 1
  return key === 'ArrowDown' ? (current + 1) % count : (current - 1 + count) % count
}

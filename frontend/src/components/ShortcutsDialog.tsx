import { Dialog } from '@/components/ui/dialog'

const SHORTCUTS: { keys: string[]; does: string }[] = [
  { keys: ['B'], does: 'Play or pause the briefing' },
  { keys: ['A'], does: 'Ask a question (type, speak or tap a suggestion)' },
  { keys: ['Ctrl', 'K'], does: 'Search pages, actions and stocks' },
  { keys: ['/'], does: 'Search for a company to add' },
  { keys: ['G', 'H'], does: 'Go to Home' },
  { keys: ['G', 'P'], does: 'Go to Portfolio' },
  { keys: ['G', 'O'], does: 'Go to Holdings' },
  { keys: ['G', 'S'], does: 'Go to Settings' },
  { keys: ['?'], does: 'Show this list' },
  { keys: ['Esc'], does: 'Close a window, or stop the briefing from its player' },
]

export function ShortcutsDialog({ open, onOpenChange, enabled }: { open: boolean; onOpenChange: (open: boolean) => void; enabled: boolean }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Keyboard shortcuts"
      description={
        enabled
          ? 'For two keys, press one after the other. Shortcuts pause while you type.'
          : 'Shortcuts are switched off at the moment. Turn them on in Settings.'
      }
    >
      <dl className="divide-y divide-border">
        {SHORTCUTS.map((s) => (
          <div key={s.does} className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-sm">{s.does}</dt>
            <dd className="flex items-center gap-1.5">
              {s.keys.map((k) => (
                <kbd key={k} className="min-w-8 rounded-lg border border-b-2 border-border bg-surface-muted px-2 py-1 text-center text-sm font-semibold">
                  {k}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  )
}

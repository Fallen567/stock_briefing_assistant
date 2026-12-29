import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { useAppSettings } from '@/hooks/useAppSettings'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import type { AppSettings } from '@/lib/appSettings'
import { Button } from './ui/button'
import { Card, CardTitle } from './ui/card'
import { Dialog } from './ui/dialog'
import { Switch } from './ui/switch'

const effects = [
  ['field', '3D dot field'], ['sculpture', 'Rotating sculpture'],
  ['pixels', 'Pixel reveals'], ['choreography', 'Glass and scroll motion'],
  ['ambient', 'Ambient canvases'], ['tickers', 'Chart and number motion'],
  ['transitions', 'Component transitions'], ['accents', 'Hero and accent artwork'],
  ['briefingExtras', 'Briefing chapter guide'], ['showBackground', 'Page backgrounds'],
] as const

export function ComfortControls({ quick = false }: { quick?: boolean }) {
  const { settings: s, set } = useAppSettings()
  const [undo, remember] = useState<Partial<AppSettings>>()
  const reduced = useReducedMotion()
  function preset(full: boolean) {
    const old: Partial<AppSettings> = { motion: s.motion, chrome: s.chrome }
    const next: Partial<AppSettings> = { motion: full ? 'full' : 'off', chrome: full ? 'rich' : 'compact' }
    for (const [key] of effects) {
      old[key] = s[key]
      next[key] = full
    }
    remember(old)
    set(next)
  }
  const controls = <>
    <p className="mt-2 text-sm text-muted">Motion is {s.motion === 'off' ? 'off' : reduced ? 'reduced' : 'full'}{s.motion === 'device' ? ' on this device' : ''}. Your holdings, audio and financial preferences stay unchanged.</p>
    <fieldset className="mt-4">
      <legend className="mb-2 text-sm font-semibold">Motion</legend>
      <div className="choice-strip">
        {([['device','Match my device'],['full','Full'],['reduced','Reduce motion'],['off','Off (instant)']] as const).map(([value,label]) =>
          <Button key={value} aria-pressed={s.motion === value} onClick={() => set({motion:value})}>{label}</Button>)}
      </div>
    </fieldset>
    <div className="choice-strip mt-3" role="group" aria-label="Card density">
      {(['rich','compact'] as const).map(value => <Button key={value} aria-pressed={s.chrome === value} onClick={() => set({chrome:value})}>{value === 'rich' ? 'Rich' : 'Grounded / Flat'}</Button>)}
    </div>
    <details className="mt-3">
      <summary className="cursor-pointer py-3 text-sm font-semibold">Individual effects and panels</summary>
      <p className="mb-3 text-sm text-muted">Off removes decorative motion and canvases. The market terrain and chart controls stay available.</p>
      <div className="grid gap-2 lg:grid-cols-2">
        {effects.map(([key,label]) => <Switch key={key} checked={s[key]} onChange={on => set({[key]:on})}>{label}</Switch>)}
      </div>
    </details>
    <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
      <Button onClick={() => preset(false)}>Reset to HCI grounded defaults</Button>
      <Button onClick={() => preset(true)}>Restore full showcase</Button>
      <Button variant="ghost" onClick={() => set({motion:'device'})}>Follow system motion preference</Button>
      {undo && <Button onClick={() => {set(undo); remember(undefined)}}>Undo preset</Button>}
    </div>
  </>
  return quick ? controls : <Card aria-labelledby="comfort-title"><CardTitle id="comfort-title">Customization &amp; comfort</CardTitle>{controls}</Card>
}

export function ComfortButton() {
  const [open, setOpen] = useState(false)
  return <>
    <Button size="icon" className="comfort-trigger xl:px-3" title="Comfort and customization" aria-label="Comfort and customization" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <SlidersHorizontal size={18} aria-hidden/><span className="hidden xl:inline">Comfort</span>
    </Button>
    <Dialog open={open} onOpenChange={setOpen} title="Customization & comfort" description="Adjust this view without leaving your place.">
      <ComfortControls quick />
    </Dialog>
  </>
}

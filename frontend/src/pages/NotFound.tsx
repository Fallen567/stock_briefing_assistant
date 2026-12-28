import { Link } from 'react-router-dom'
import { AsciiArt } from '@/components/ascii/AsciiArt'
import { MagicArt } from '@/components/ascii/MagicArt'
import { useAppSettings } from '@/hooks/useAppSettings'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { LETTERING } from '@/lib/ascii/lettering'
import { SCENES } from '@/lib/ascii/scenes'

export default function NotFound() {
  const { settings } = useAppSettings()
  const style = settings.accents && settings.ambient && settings.motion !== 'off' ? settings.art : 'off'
  return (
    <>
      {/* A lighter moment for a dead end (PLAN phase 12): the big 404 and a chart line that wandered off. Decoration only. */}
      {style !== 'off' && (
        <div className="mb-6 flex max-w-md flex-col gap-3">
          <AsciiArt lines={LETTERING.notFound.lines} tone="accent" maxFontPx={16} testId="ascii-404" />
          {style === 'expressive' ? (
            <MagicArt piece="tethered-astronaut" maxHeight={180} className="w-full" testId="magic-404" />
          ) : (
            <AsciiArt lines={SCENES.lost.lines} maxFontPx={13} className="max-w-xs" />
          )}
        </div>
      )}
      <PageHeader title="Page not found">That address doesn&rsquo;t exist in this app. Nothing is wrong with your data.</PageHeader>
      <Button asChild variant="primary" size="lg">
        <Link to="/">Back to Today</Link>
      </Button>
    </>
  )
}

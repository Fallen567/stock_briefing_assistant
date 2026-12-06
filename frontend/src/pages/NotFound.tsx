import { Link } from 'react-router-dom'
import { AsciiArt } from '@/components/ascii/AsciiArt'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { LETTERING } from '@/lib/ascii/lettering'
import { SCENES } from '@/lib/ascii/scenes'

export default function NotFound() {
  return (
    <>
      {/* A lighter moment for a dead end (PLAN phase 12): the big 404 and a chart line that wandered off. Decoration only. */}
      <div className="mb-6 flex max-w-md flex-col gap-3">
        <AsciiArt lines={LETTERING.notFound.lines} tone="accent" maxFontPx={16} testId="ascii-404" />
        <AsciiArt lines={SCENES.lost.lines} maxFontPx={13} className="max-w-xs" />
      </div>
      <PageHeader title="Page not found">That address doesn&rsquo;t exist in this app. Nothing is wrong with your data.</PageHeader>
      <Button asChild variant="secondary" size="lg">
        <Link to="/">Back to Today</Link>
      </Button>
    </>
  )
}

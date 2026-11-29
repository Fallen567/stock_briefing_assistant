import { LayoutGrid } from 'lucide-react'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Card } from '@/components/ui/card'

export default function Portfolio() {
  return (
    <>
      <PageHeader title="Portfolio">The whole picture: what you own, how it is spread out, and how it moves together.</PageHeader>
      <Card>
        <EmptyState icon={LayoutGrid} title="Your portfolio view is coming">
          <p>This page will show, from overview to detail:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>A treemap of your sectors and stocks (size = money, colour = today&rsquo;s move)</li>
            <li>A table of holdings with small trend lines</li>
            <li>Which of your stocks tend to move together</li>
          </ul>
          <p className="mt-2">Every chart will also be available as a plain data table.</p>
        </EmptyState>
      </Card>
    </>
  )
}

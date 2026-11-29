import { ArrowLeft, LineChart } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

export default function StockDetail() {
  const { symbol = '' } = useParams()
  return (
    <>
      <Button asChild variant="ghost" className="-ml-3 mb-2">
        <Link to="/portfolio">
          <ArrowLeft aria-hidden="true" size={18} /> Back to portfolio
        </Link>
      </Button>
      <PageHeader title={symbol.toUpperCase()}>Price history, key numbers explained in plain words, and the latest news.</PageHeader>
      <Card>
        <EmptyState icon={LineChart} title="Stock detail is coming">
          A line chart against the KSE-100, why the stock moved today (the market, its sector, or the company itself), and metrics such as P/E
          explained in everyday language.
        </EmptyState>
      </Card>
    </>
  )
}

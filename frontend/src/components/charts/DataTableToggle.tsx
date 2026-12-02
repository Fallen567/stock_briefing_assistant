import { ChartPie, Table2 } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'

/**
 * Every chart has a plain table with the same numbers (Gilbert: comparable experience). The button is
 * always visible and says what it will do (Norman: signifiers).
 */
export function DataTableToggle({ chart, table, noun = 'chart' }: { chart: ReactNode; table: ReactNode; noun?: string }) {
  const [showTable, setShowTable] = useState(false)
  const id = useId()
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <Button size="md" aria-pressed={showTable} aria-controls={id} onClick={() => setShowTable((v) => !v)}>
          {showTable ? <ChartPie aria-hidden="true" size={18} /> : <Table2 aria-hidden="true" size={18} />}
          {showTable ? `Show as ${noun}` : 'Show as table'}
        </Button>
      </div>
      <div id={id}>{showTable ? table : chart}</div>
    </div>
  )
}

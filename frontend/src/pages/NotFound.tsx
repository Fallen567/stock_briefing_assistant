import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'

export default function NotFound() {
  return (
    <>
      <PageHeader title="Page not found">That address doesn&rsquo;t exist in this app. Nothing is wrong with your data.</PageHeader>
      <Button asChild variant="secondary" size="lg">
        <Link to="/">Back to Today</Link>
      </Button>
    </>
  )
}

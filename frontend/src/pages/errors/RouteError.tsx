import { useRouteError } from 'react-router'
import { Button } from '@/components/Button'
import { Container } from '@/components/PageHeader'
import { ErrorState } from '@/components/States'

export function RouteError() {
  const error = useRouteError() as Error | undefined
  return (
    <Container className="pt-16">
      <ErrorState
        title="This page crashed"
        body={error?.message ?? 'An unexpected error happened.'}
        action={<Button onClick={() => location.reload()}>Reload</Button>}
      />
    </Container>
  )
}

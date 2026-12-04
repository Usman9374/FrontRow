import { isRouteErrorResponse, useNavigate, useRouteError } from 'react-router'
import { Button } from '@/components/Button'
import { Container } from '@/components/PageHeader'
import { ErrorState } from '@/components/States'

export function RouteError() {
  const error = useRouteError()
  const navigate = useNavigate()
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'An unexpected error happened.'
  // After a new deploy the old page's code files are gone: a reload fetches the new ones.
  const stale = /dynamically imported module|Importing a module script failed/i.test(message)
  return (
    <Container className="pt-16">
      <ErrorState
        title={stale ? 'A newer version is available' : 'This page crashed'}
        body={stale ? 'Reload to get the latest FrontRow.' : message}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => location.reload()}>Reload</Button>
            <Button variant="outline" onClick={() => navigate('/')}>
              Go home
            </Button>
          </div>
        }
      />
    </Container>
  )
}

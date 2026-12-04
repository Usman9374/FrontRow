import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/geist'
import '@fontsource-variable/jetbrains-mono'
import './styles/globals.css'
import './features/settings/settings'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'

async function startMocks() {
  if (import.meta.env.VITE_USE_MOCKS === 'false') return
  const { worker } = await import('./mocks/browser')
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true })
}

// Render even if the mock API couldn't start (a blocked service worker, a private window
// in some browsers): pages then show their own error states instead of a blank screen.
startMocks()
  .catch((e: unknown) => {
    console.error('[mocks] The mock API failed to start, so /api calls will fail.', e)
    void import('./components/toasts').then(({ toast }) =>
      toast.err(
        'The demo API didn’t start',
        'Reload the page. If it keeps happening, allow service workers for this site.',
      ),
    )
  })
  .finally(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })

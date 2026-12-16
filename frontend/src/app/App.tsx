import { BrandMark, Wordmark } from '@/ui/Brand'
import { QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { useEffect } from 'react'
import { RouterProvider } from 'react-router'
import { setUnauthorizedHandler } from '@/api/client'
import { Toaster } from '@/components/Toast'
import { useSession } from '@/features/auth/session'
import { useSettings } from '@/features/settings/settings'
import { queryClient, resetClientState } from './queryClient'
import { router } from './router'

const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'

// A 401 while signed in means the session ended on the server (expired, or an admin
// deactivated the account): sign out here too and ask to sign in again.
setUnauthorizedHandler(() => {
  if (!useSession.getState().user) return
  resetClientState()
  useSession.setState({ user: null, token: null })
  const here = router.state.location
  router.navigate(`/login?next=${encodeURIComponent(here.pathname + here.search)}`, {
    replace: true,
  })
})

// Mock mode: when another tab changes the mock database (an admin approving, an organizer
// submitting), refresh this tab's data so the roles can be demoed side by side.
if (USE_MOCKS && typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key?.startsWith('frontrow.mockdb')) void queryClient.invalidateQueries()
  })

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center" aria-label="Loading">
      <div className="flex flex-col items-center gap-4 text-ink">
        <BrandMark className="size-14 animate-pulse rounded-2xl" />
        <Wordmark className="h-5 opacity-80" />
      </div>
    </div>
  )
}

export function App() {
  const motionOff = useSettings((s) => s.motionOff)
  const { ready, bootstrap } = useSession()

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  return (
    <QueryClientProvider client={queryClient}>
      {/* "user" honours the OS setting; Motion off forces reduced motion everywhere. */}
      <MotionConfig reducedMotion={motionOff ? 'always' : 'user'}>
        {ready ? <RouterProvider router={router} /> : <Splash />}
        <Toaster />
      </MotionConfig>
    </QueryClientProvider>
  )
}

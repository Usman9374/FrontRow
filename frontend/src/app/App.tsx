import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { useEffect } from 'react'
import { RouterProvider } from 'react-router'
import { ApiError } from '@/api/client'
import { Toaster } from '@/components/Toast'
import { useSession } from '@/features/auth/session'
import { useSettings } from '@/features/settings/settings'
import { router } from './router'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Don't retry client errors (4xx); a couple of retries for network/5xx.
      retry: (count, err) =>
        !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
})

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div
        className="size-10 animate-spin rounded-full border-2 border-brand border-r-transparent"
        aria-label="Loading"
      />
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

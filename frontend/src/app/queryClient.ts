// The app's one TanStack Query client, plus the reset that runs when a session ends.

import { QueryClient } from '@tanstack/react-query'
import { ApiError } from '@/api/client'
import { useSelection } from '@/features/booking/selection'

export const queryClient = new QueryClient({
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

/**
 * Forget everything that belonged to the signed-out user: their picked seats and hold, the
 * checkout request id and every cached response. Call it while the token is still valid so
 * the hold is released on the server too.
 */
export function resetClientState() {
  const sel = useSelection.getState()
  sel.releaseHold()
  sel.clear()
  try {
    sessionStorage.removeItem('frontrow.clientRequestId')
  } catch {
    /* storage unavailable */
  }
  queryClient.clear()
}

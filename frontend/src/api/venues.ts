import { useQuery } from '@tanstack/react-query'
import type { VenueLayout as Layout } from '@/features/venue/types'
import { apiFetch } from './client'
import { SeatStatusResponse, VenueLayout } from './schemas'

export const venuesApi = {
  layout: (eventId: number, signal?: AbortSignal) =>
    apiFetch(`/events/${eventId}/layout`, VenueLayout, { signal }) as Promise<Layout>,
  seatStatus: (eventId: number, since?: number, signal?: AbortSignal) =>
    apiFetch(
      `/events/${eventId}/seat-status${since !== undefined ? `?since=${since}` : ''}`,
      SeatStatusResponse,
      { signal },
    ),
}

/** The layout never changes during a visit, so it is fetched once and kept. */
export const useEventLayout = (eventId: number | undefined) =>
  useQuery({
    queryKey: ['layout', eventId],
    queryFn: ({ signal }) => venuesApi.layout(eventId!, signal),
    enabled: eventId !== undefined && Number.isFinite(eventId),
    staleTime: Infinity,
    gcTime: 10 * 60_000,
  })

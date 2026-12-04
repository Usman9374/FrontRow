import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/features/auth/session'
import { apiFetch } from './client'
import {
  AuditList,
  Booking,
  BookingList,
  Hold,
  PromoResult,
  Review,
  ReviewList,
  Ticket,
  TicketList,
  type BookingBody,
  type ReviewBody,
} from './schemas'

export interface HoldRequest {
  eventId: number
  seatIds: string[]
  standing: { zoneId: string; qty: number }[]
  requestId: string
}

export const bookingApi = {
  hold: (body: HoldRequest) => apiFetch('/holds', Hold, { method: 'POST', body }),
  getHold: (id: string, signal?: AbortSignal) => apiFetch(`/holds/${id}`, Hold, { signal }),
  releaseHold: (id: string) => apiFetch(`/holds/${id}`, Hold, { method: 'DELETE' }),
  validatePromo: (body: { code: string; eventId: number; subtotal: number }) =>
    apiFetch('/promo/validate', PromoResult, { method: 'POST', body }),
  /** The client_request_id goes in the body and the Idempotency-Key header. */
  book: (body: BookingBody, signal?: AbortSignal) =>
    apiFetch('/bookings', Booking, {
      method: 'POST',
      body,
      signal,
      headers: { 'Idempotency-Key': body.clientRequestId },
    }),
  myBookings: (signal?: AbortSignal) => apiFetch('/me/bookings', BookingList, { signal }),
  cancel: (id: number) => apiFetch(`/bookings/${id}/cancel`, Booking, { method: 'POST' }),
  myTickets: (signal?: AbortSignal) => apiFetch('/me/tickets', TicketList, { signal }),
  ticket: (code: string, signal?: AbortSignal) => apiFetch(`/tickets/${code}`, Ticket, { signal }),
  reviews: (eventId: number, signal?: AbortSignal) =>
    apiFetch(`/events/${eventId}/reviews`, ReviewList, { signal }),
  addReview: (eventId: number, body: ReviewBody) =>
    apiFetch(`/events/${eventId}/reviews`, Review, { method: 'POST', body }),
  audit: (q: { clientRequestId?: string; limit?: number } = {}, signal?: AbortSignal) => {
    const p = new URLSearchParams()
    if (q.clientRequestId) p.set('clientRequestId', q.clientRequestId)
    if (q.limit) p.set('limit', String(q.limit))
    const s = p.toString()
    return apiFetch(`/admin/audit${s ? `?${s}` : ''}`, AuditList, { signal })
  },
}

/** The hold plus how far our clock is from the server's (ms), measured when it arrived. */
export const useHold = (id: string | undefined) =>
  useQuery({
    queryKey: ['hold', id],
    queryFn: async ({ signal }) => {
      const sent = Date.now()
      const hold = await bookingApi.getHold(id!, signal)
      const received = Date.now()
      // The server stamped serverNow somewhere in between: assume the middle.
      const clockOffset = Date.parse(hold.serverNow) - (sent + received) / 2
      return { ...hold, clockOffset }
    },
    enabled: !!id,
    staleTime: Infinity,
    retry: false,
  })

export const useMyTickets = () => {
  const userId = useSession((s) => s.user?.id)
  return useQuery({
    queryKey: ['tickets', userId],
    queryFn: ({ signal }) => bookingApi.myTickets(signal),
  })
}

export const useTicket = (code: string) => {
  const userId = useSession((s) => s.user?.id)
  return useQuery({
    queryKey: ['ticket', code, userId],
    queryFn: ({ signal }) => bookingApi.ticket(code, signal),
  })
}

export const useMyBookings = () => {
  const userId = useSession((s) => s.user?.id)
  return useQuery({
    queryKey: ['bookings', userId],
    queryFn: ({ signal }) => bookingApi.myBookings(signal),
  })
}

export function useCancelBooking() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => bookingApi.cancel(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['bookings'] })
      void qc.invalidateQueries({ queryKey: ['tickets'] })
      void qc.invalidateQueries({ queryKey: ['ticket'] })
      void qc.invalidateQueries({ queryKey: ['event'] })
    },
  })
}

export const useReviews = (eventId: number) => {
  const userId = useSession((s) => s.user?.id)
  return useQuery({
    queryKey: ['reviews', eventId, userId],
    queryFn: ({ signal }) => bookingApi.reviews(eventId, signal),
  })
}

export function useAddReview(eventId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: ReviewBody) => bookingApi.addReview(eventId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['reviews', eventId] }),
  })
}

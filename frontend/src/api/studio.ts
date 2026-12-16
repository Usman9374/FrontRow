import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/features/auth/session'
import { apiFetch } from './client'
import { z } from 'zod'
import { qs } from './qs'
import {
  Announcement,
  AnnouncementList,
  EventOverview,
  ManagedBooking,
  OrganizerProfile,
  OrganizerPublic,
  PayoutList,
  StudioPromo,
  type AnnouncementBody,
  type BlockBody,
  type CancelEventBody,
  type CompBody,
  type OrganizerProfileBody,
  type PromoBody,
  type RefundBody,
  type VenueInfo,
  AttendeeList,
  Report,
  StudioEvent,
  StudioEventList,
  StudioStats,
  StudioVenueList,
  VenueLayout,
  type EventFormBody,
  type ReportType,
} from './schemas'

export interface AttendeeQuery {
  q?: string
  status?: string
  tier?: string
  page?: number
  pageSize?: number
}

export const studioApi = {
  stats: (days: number, signal?: AbortSignal) =>
    apiFetch(`/studio/stats${qs({ days })}`, StudioStats, { signal }),
  report: (type: ReportType, q: { eventId?: number; days?: number }, signal?: AbortSignal) =>
    apiFetch(`/studio/reports/${type}${qs(q)}`, Report, { signal }),
  events: (q: { q?: string; status?: string }, signal?: AbortSignal) =>
    apiFetch(`/studio/events${qs(q)}`, StudioEventList, { signal }),
  event: (id: number, signal?: AbortSignal) =>
    apiFetch(`/studio/events/${id}`, StudioEvent, { signal }),
  venues: (signal?: AbortSignal) => apiFetch('/studio/venues', StudioVenueList, { signal }),
  venueLayout: (id: number, signal?: AbortSignal) =>
    apiFetch(`/studio/venues/${id}/layout`, VenueLayout, { signal }),
  create: (body: EventFormBody) =>
    apiFetch('/studio/events', StudioEvent, { method: 'POST', body }),
  update: (id: number, body: EventFormBody) =>
    apiFetch(`/studio/events/${id}`, StudioEvent, { method: 'PUT', body }),
  submit: (id: number) => apiFetch(`/studio/events/${id}/submit`, StudioEvent, { method: 'POST' }),
  attendees: (id: number, q: AttendeeQuery, signal?: AbortSignal) =>
    apiFetch(`/studio/events/${id}/bookings${qs(q)}`, AttendeeList, { signal }),
}

/** Studio data is per user: an organizer only sees their own events. */
const useUid = () => useSession((s) => s.user?.id)

export const useStudioStats = (days = 30) => {
  const uid = useUid()
  return useQuery({
    queryKey: ['studio', uid, 'stats', days],
    queryFn: ({ signal }) => studioApi.stats(days, signal),
  })
}

export const useReport = (type: ReportType, q: { eventId?: number; days?: number } = {}) => {
  const uid = useUid()
  return useQuery({
    queryKey: ['studio', uid, 'report', type, q],
    queryFn: ({ signal }) => studioApi.report(type, q, signal),
    placeholderData: keepPreviousData,
  })
}

export const useStudioEvents = (q: { q?: string; status?: string } = {}) => {
  const uid = useUid()
  return useQuery({
    queryKey: ['studio', uid, 'events', q],
    queryFn: ({ signal }) => studioApi.events(q, signal),
    placeholderData: keepPreviousData,
  })
}

export const useStudioEvent = (id: number | null) => {
  const uid = useUid()
  return useQuery({
    queryKey: ['studio', uid, 'event', id],
    queryFn: ({ signal }) => studioApi.event(id!, signal),
    enabled: id !== null,
  })
}

export const useStudioVenues = () =>
  useQuery({
    queryKey: ['studio', 'venues'],
    queryFn: ({ signal }) => studioApi.venues(signal),
    staleTime: 60_000,
  })

export const useVenueLayout = (id: number | null) =>
  useQuery({
    queryKey: ['studio', 'venue-layout', id],
    queryFn: ({ signal }) => studioApi.venueLayout(id!, signal),
    enabled: id !== null && id > 0,
    staleTime: Infinity,
  })

export const useAttendees = (id: number, q: AttendeeQuery) => {
  const uid = useUid()
  return useQuery({
    queryKey: ['studio', uid, 'attendees', id, q],
    queryFn: ({ signal }) => studioApi.attendees(id, q, signal),
    placeholderData: keepPreviousData,
  })
}

/** Anything that changes an event: refresh the studio, admin queue and public lists. */
function useInvalidateEvents() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['studio'] })
    void qc.invalidateQueries({ queryKey: ['admin'] })
    void qc.invalidateQueries({ queryKey: ['events'] })
    void qc.invalidateQueries({ queryKey: ['event'] })
    void qc.invalidateQueries({ queryKey: ['cities'] })
  }
}

export function useSaveEvent(id: number | null) {
  const invalidate = useInvalidateEvents()
  const qc = useQueryClient()
  const uid = useUid()
  return useMutation({
    mutationFn: (body: EventFormBody) =>
      id === null ? studioApi.create(body) : studioApi.update(id, body),
    onSuccess: (saved) => {
      // Seed the cache with what the server saved, so reopening the form never shows old values.
      qc.setQueryData(['studio', uid, 'event', saved.id], saved)
      invalidate()
    },
  })
}

export function useSubmitEvent() {
  const invalidate = useInvalidateEvents()
  return useMutation({ mutationFn: (id: number) => studioApi.submit(id), onSuccess: invalidate })
}

export { useInvalidateEvents }

// ── Organizer profile and the per-event hub ──────────────────────────────────────────

const Ok = z.object({ ok: z.boolean() }).passthrough()

export const organizerApi = {
  profile: (signal?: AbortSignal) => apiFetch('/studio/profile', OrganizerProfile, { signal }),
  saveProfile: (body: OrganizerProfileBody) =>
    apiFetch('/studio/profile', OrganizerProfile, { method: 'PUT', body }),
  publicPage: (id: number, signal?: AbortSignal) =>
    apiFetch(`/organizers/${id}`, OrganizerPublic, { signal }),
  saveVenue: (id: number, body: { name: string; city: string; info: VenueInfo }) =>
    apiFetch(`/studio/venues/${id}`, Ok, { method: 'PUT', body }),
  overview: (id: number, signal?: AbortSignal) =>
    apiFetch(`/studio/events/${id}/overview`, EventOverview, { signal }),
  booking: (id: number, signal?: AbortSignal) =>
    apiFetch(`/studio/bookings/${id}`, ManagedBooking, { signal }),
  refund: (id: number, body: RefundBody) =>
    apiFetch(`/studio/bookings/${id}/refund`, ManagedBooking, { method: 'POST', body }),
  resend: (id: number) => apiFetch(`/studio/bookings/${id}/resend`, Ok, { method: 'POST' }),
  checkIn: (id: number) =>
    apiFetch(`/studio/bookings/${id}/check-in`, ManagedBooking, { method: 'POST' }),
  pause: (id: number, paused: boolean) =>
    apiFetch(`/studio/events/${id}/pause`, StudioEvent, { method: 'POST', body: { paused } }),
  cancel: (id: number, body: CancelEventBody) =>
    apiFetch(`/studio/events/${id}/cancel`, StudioEvent, { method: 'POST', body }),
  duplicate: (id: number) =>
    apiFetch(`/studio/events/${id}/duplicate`, StudioEvent, { method: 'POST' }),
  createPromo: (id: number, body: PromoBody) =>
    apiFetch(`/studio/events/${id}/promos`, StudioPromo, { method: 'POST', body }),
  setPromo: (promoId: number, active: boolean) =>
    apiFetch(`/studio/promos/${promoId}`, StudioPromo, { method: 'PATCH', body: { active } }),
  comp: (id: number, body: CompBody) =>
    apiFetch(`/studio/events/${id}/comps`, ManagedBooking, { method: 'POST', body }),
  block: (id: number, body: BlockBody) =>
    apiFetch(`/studio/events/${id}/blocks`, Ok, { method: 'POST', body }),
  unblock: (blockId: number) => apiFetch(`/studio/blocks/${blockId}`, Ok, { method: 'DELETE' }),
  announce: (id: number, body: AnnouncementBody) =>
    apiFetch(`/studio/events/${id}/announcements`, Announcement, { method: 'POST', body }),
  payouts: (signal?: AbortSignal) => apiFetch('/studio/payouts', PayoutList, { signal }),
  inbox: (signal?: AbortSignal) => apiFetch('/me/inbox', AnnouncementList, { signal }),
}

export const useOrganizerProfile = (enabled = true) => {
  const uid = useUid()
  return useQuery({
    queryKey: ['studio', uid, 'profile'],
    queryFn: ({ signal }) => organizerApi.profile(signal),
    enabled,
  })
}

export const useOrganizerPage = (id: number) =>
  useQuery({
    queryKey: ['organizer', id],
    queryFn: ({ signal }) => organizerApi.publicPage(id, signal),
  })

export const useEventOverview = (id: number) => {
  const uid = useUid()
  return useQuery({
    queryKey: ['studio', uid, 'overview', id],
    queryFn: ({ signal }) => organizerApi.overview(id, signal),
  })
}

export const useManagedBooking = (id: number | null) => {
  const uid = useUid()
  return useQuery({
    queryKey: ['studio', uid, 'booking', id],
    queryFn: ({ signal }) => organizerApi.booking(id!, signal),
    enabled: id !== null,
  })
}

export const usePayouts = () => {
  const uid = useUid()
  return useQuery({
    queryKey: ['studio', uid, 'payouts'],
    queryFn: ({ signal }) => organizerApi.payouts(signal),
  })
}

export const useInbox = () => {
  const uid = useUid()
  return useQuery({
    queryKey: ['me', uid, 'inbox'],
    queryFn: ({ signal }) => organizerApi.inbox(signal),
  })
}

/** Any organizer action: refresh studio data, public pages, bookings and seat maps. */
export function useOrganizerAction<A, R>(fn: (a: A) => Promise<R>) {
  const invalidate = useInvalidateEvents()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      invalidate()
      void qc.invalidateQueries({ queryKey: ['me'] })
      void qc.invalidateQueries({ queryKey: ['bookings'] })
      void qc.invalidateQueries({ queryKey: ['tickets'] })
      void qc.invalidateQueries({ queryKey: ['organizer'] })
      void qc.invalidateQueries({ queryKey: ['seat-status'] })
    },
  })
}

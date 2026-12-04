import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/features/auth/session'
import { apiFetch } from './client'
import { qs } from './qs'
import {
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

import { useQuery } from '@tanstack/react-query'
import { apiFetch } from './client'
import { Event, EventList } from './schemas'

export interface EventQuery {
  q?: string
  category?: string
  city?: string
  sort?: 'date' | 'price' | 'popular'
  page?: number
  pageSize?: number
}

function qs(params: object) {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') s.set(k, String(v))
  const str = s.toString()
  return str ? `?${str}` : ''
}

export const eventsApi = {
  list: (q: EventQuery = {}, signal?: AbortSignal) =>
    apiFetch(`/events${qs(q)}`, EventList, { signal }),
  get: (id: number, signal?: AbortSignal) => apiFetch(`/events/${id}`, Event, { signal }),
}

export const useEvents = (q: EventQuery = {}) =>
  useQuery({ queryKey: ['events', q], queryFn: ({ signal }) => eventsApi.list(q, signal) })

export const useEvent = (id: number) =>
  useQuery({ queryKey: ['event', id], queryFn: ({ signal }) => eventsApi.get(id, signal) })

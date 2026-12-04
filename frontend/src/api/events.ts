import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { apiFetch } from './client'
import { Event, EventList } from './schemas'

const CityList = z.object({ items: z.array(z.string()) })

export interface EventQuery {
  q?: string
  category?: string
  city?: string
  /** yyyy-mm-dd, inclusive. */
  from?: string
  to?: string
  /** Paisa. */
  minPrice?: number
  maxPrice?: number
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
  cities: (signal?: AbortSignal) => apiFetch('/cities', CityList, { signal }),
}

export const useEvents = (q: EventQuery = {}, enabled = true) =>
  useQuery({
    queryKey: ['events', q],
    queryFn: ({ signal }) => eventsApi.list(q, signal),
    enabled,
    placeholderData: keepPreviousData,
  })

export const useEvent = (id: number) =>
  useQuery({ queryKey: ['event', id], queryFn: ({ signal }) => eventsApi.get(id, signal) })

/** Discover's "load more" list: pages are appended, the previous result stays while filters change. */
export const useEventsInfinite = (q: Omit<EventQuery, 'page'>) =>
  useInfiniteQuery({
    queryKey: ['events', 'infinite', q],
    queryFn: ({ pageParam, signal }) => eventsApi.list({ ...q, page: pageParam }, signal),
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.page * last.pageSize < last.total ? last.page + 1 : undefined,
    placeholderData: keepPreviousData,
  })

export const useCities = () =>
  useQuery({
    queryKey: ['cities'],
    queryFn: ({ signal }) => eventsApi.cities(signal),
    staleTime: 10 * 60_000,
  })

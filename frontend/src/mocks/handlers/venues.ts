import { http, HttpResponse } from 'msw'
import { db } from '../db'
import { apiError, latency } from '../http'
import { seatState, statusSince } from '../seats'
import { venueLayouts } from '../seed'

const findEvent = (id: unknown) =>
  db.events.find((e) => e.id === Number(id) && e.status === 'PUBLISHED')
/** The layout stays readable after the event, for its page and tickets. */
const findListedEvent = (id: unknown) =>
  db.events.find(
    (e) => e.id === Number(id) && (e.status === 'PUBLISHED' || e.status === 'COMPLETED'),
  )

export const venueHandlers = [
  // Real backend: a hierarchical query VENUES → ZONES → SEATS, cached per venue.
  http.get('/api/events/:id/layout', async ({ params }) => {
    await latency()
    const e = findListedEvent(params.id)
    if (!e) return apiError(404, 'NOT_FOUND', 'That event does not exist.')
    const layout = venueLayouts[e.venueId]
    if (!layout) return apiError(404, 'NO_LAYOUT', 'This venue has no seat map yet.')
    return HttpResponse.json(layout)
  }),

  // Real backend: EVENT_SEATS rows that aren't AVAILABLE, or those changed since a version.
  http.get('/api/events/:id/seat-status', async ({ params, request }) => {
    const sinceRaw = new URL(request.url).searchParams.get('since')
    if (sinceRaw === null) await latency()
    const e = findEvent(params.id)
    if (!e) return apiError(404, 'NOT_FOUND', 'That event does not exist.')
    const st = seatState(e.id)
    if (!st) return apiError(404, 'NO_LAYOUT', 'This venue has no seat map yet.')
    const since = sinceRaw === null ? null : Number(sinceRaw)
    return HttpResponse.json(statusSince(st, Number.isFinite(since) ? since : null))
  }),
]

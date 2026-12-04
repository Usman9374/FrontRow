import { http, HttpResponse } from 'msw'
import { db, persist } from '../db'
import { apiError, latency, userFromRequest } from '../http'

// Saved events. Mirrors a FAVOURITES(user_id, event_id) table with PK(user_id, event_id).

const publicEvent = ({ organizerId: _o, soldPct: _s, ...e }: (typeof db.events)[number]) => e

function customer(request: Request) {
  const user = userFromRequest(request)
  if (!user) return { error: apiError(401, 'UNAUTHENTICATED', 'Log in to save events.') }
  if (user.role !== 'CUSTOMER')
    return { error: apiError(403, 'FORBIDDEN', 'Only customer accounts can save events.') }
  return { user }
}

function body(userId: number) {
  const ids = [...(db.favourites.get(userId) ?? [])]
  const items = db.events
    .filter((e) => ids.includes(e.id) && e.status === 'PUBLISHED')
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map(publicEvent)
  return { ids: items.map((e) => e.id), items }
}

export const favouriteHandlers = [
  http.get('/api/me/favourites', async ({ request }) => {
    await latency()
    const c = customer(request)
    if (c.error) return c.error
    return HttpResponse.json(body(c.user.id))
  }),

  http.put('/api/me/favourites/:eventId', async ({ request, params }) => {
    await latency()
    const c = customer(request)
    if (c.error) return c.error
    const id = Number(params.eventId)
    if (!db.events.some((e) => e.id === id && e.status === 'PUBLISHED'))
      return apiError(404, 'NOT_FOUND', 'That event does not exist.')
    const set = db.favourites.get(c.user.id) ?? new Set<number>()
    set.add(id) // idempotent: saving twice is fine
    db.favourites.set(c.user.id, set)
    persist()
    return HttpResponse.json(body(c.user.id))
  }),

  http.delete('/api/me/favourites/:eventId', async ({ request, params }) => {
    await latency()
    const c = customer(request)
    if (c.error) return c.error
    db.favourites.get(c.user.id)?.delete(Number(params.eventId))
    persist()
    return HttpResponse.json(body(c.user.id))
  }),
]

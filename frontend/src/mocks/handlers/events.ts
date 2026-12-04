import { http, HttpResponse } from 'msw'
import { db } from '../db'
import { apiError, latency } from '../http'

const publicEvent = ({ organizerId: _o, soldPct: _s, ...e }: (typeof db.events)[number]) => e

export const eventHandlers = [
  // Mirrors view v_event_listing: only published events, basic filters, paging.
  http.get('/api/events', async ({ request }) => {
    await latency()
    const p = new URL(request.url).searchParams
    const q = p.get('q')?.toLowerCase().trim()
    const category = p.get('category')
    const city = p.get('city')
    const sort = p.get('sort') ?? 'date'
    const page = Math.max(1, Number(p.get('page') ?? 1))
    const pageSize = Math.min(50, Math.max(1, Number(p.get('pageSize') ?? 12)))

    let items = db.events.filter((e) => e.status === 'PUBLISHED')
    if (q)
      items = items.filter((e) =>
        `${e.title} ${e.subtitle} ${e.venueName} ${e.city}`.toLowerCase().includes(q),
      )
    if (category) items = items.filter((e) => e.category === category)
    if (city) items = items.filter((e) => e.city === city)
    items = [...items].sort((a, b) =>
      sort === 'price'
        ? a.priceFrom - b.priceFrom
        : sort === 'popular'
          ? a.seatsLeft / a.capacity - b.seatsLeft / b.capacity
          : a.startsAt.localeCompare(b.startsAt),
    )

    return HttpResponse.json({
      items: items.slice((page - 1) * pageSize, page * pageSize).map(publicEvent),
      total: items.length,
      page,
      pageSize,
    })
  }),

  http.get('/api/events/:id', async ({ params }) => {
    await latency()
    const e = db.events.find((x) => x.id === Number(params.id))
    if (!e || e.status !== 'PUBLISHED')
      return apiError(404, 'NOT_FOUND', 'That event does not exist.')
    return HttpResponse.json(publicEvent(e))
  }),
]

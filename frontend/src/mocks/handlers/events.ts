import { http, HttpResponse } from 'msw'
import { db } from '../db'
import { apiError, latency } from '../http'

export const publicEvent = ({ soldPct: _s, rejectReason: _r, ...e }: (typeof db.events)[number]) =>
  e

export const eventHandlers = [
  // Mirrors view v_event_listing: only published events, basic filters, paging.
  http.get('/api/events', async ({ request }) => {
    await latency()
    const p = new URL(request.url).searchParams
    const q = p.get('q')?.toLowerCase().trim()
    const category = p.get('category')
    const city = p.get('city')
    // Dates are local calendar days (yyyy-mm-dd), both ends inclusive.
    const from = p.get('from') ? new Date(`${p.get('from')}T00:00:00`) : null
    const to = p.get('to') ? new Date(`${p.get('to')}T23:59:59.999`) : null
    // Paisa. An event matches when any of its tiers falls inside the range.
    const minPrice = p.get('minPrice') ? Number(p.get('minPrice')) : null
    const maxPrice = p.get('maxPrice') ? Number(p.get('maxPrice')) : null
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
    if (from) items = items.filter((e) => new Date(e.startsAt) >= from)
    if (to) items = items.filter((e) => new Date(e.startsAt) <= to)
    if (minPrice !== null) items = items.filter((e) => e.priceTo >= minPrice)
    if (maxPrice !== null) items = items.filter((e) => e.priceFrom <= maxPrice)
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

  // Cities that have published events, for the discover filter.
  http.get('/api/cities', async () => {
    await latency()
    const cities = [
      ...new Set(db.events.filter((e) => e.status === 'PUBLISHED').map((e) => e.city)),
    ].sort()
    return HttpResponse.json({ items: cities })
  }),

  http.get('/api/events/:id', async ({ params }) => {
    await latency()
    const e = db.events.find((x) => x.id === Number(params.id))
    // Completed events keep their page (tickets and reviews link to it); drafts stay hidden.
    // Cancelled events keep theirs too, so ticket holders can read why.
    if (!e || e.status === 'DRAFT' || e.status === 'PENDING')
      return apiError(404, 'NOT_FOUND', 'That event does not exist.')
    return HttpResponse.json(publicEvent(e))
  }),
]

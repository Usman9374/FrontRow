// The organizer studio: dashboard stats, the four reports, event create/edit/submit and
// the attendee list. Organizers see their own events; admins see everyone's.

import { http, HttpResponse } from 'msw'
import { EventFormBody, type ReportType } from '@/api/schemas'
import { TIER_ORDER } from '@/components/tiers'
import { clampParams } from '@/features/venue/params/fields'
import { layoutStats } from '@/features/venue/generators'
import {
  checkInsFor,
  dailySeries,
  eventBookings,
  eventTotals,
  movingAvg,
  REPORT_SQL,
  runningTotal,
  scopedEvents,
  tierRank,
  trend,
} from '../analytics'
import { db } from '../db'
import { apiError, iso, latency, signedIn } from '../http'
import { audit, ledger, saveLedger } from '../ledger'
import { brandOf } from '../organizers'
import { venueLayouts, type DbEvent, type DbUser } from '../seed'
import { registerVenue, studio, upsertEvent } from '../studio'

const DAY = 86_400_000
const STUDIO_ROLES: DbUser['role'][] = ['ORGANIZER', 'ADMIN']

const canSee = (user: DbUser, e: DbEvent) => user.role === 'ADMIN' || e.organizerId === user.id

export function studioEventView(e: DbEvent) {
  const { soldPct: _s, ...rest } = e
  const sold = e.status === 'PUBLISHED' || e.status === 'COMPLETED' || e.status === 'CANCELLED'
  const totals = sold ? eventTotals(e) : null
  const refunded = sold ? eventBookings(e).reduce((n, b) => n + b.refunded, 0) : 0
  const comps = ledger.bookings
    .filter((b) => b.eventId === e.id && b.source === 'COMP' && b.status === 'CONFIRMED')
    .reduce((n, b) => n + b.items.reduce((m, i) => m + i.qty, 0), 0)
  return {
    ...rest,
    organizerName: brandOf(e.organizerId),
    refunded,
    comps,
    ticketsSold: totals?.tickets ?? 0,
    revenue: totals?.revenue ?? 0,
    checkedIn: totals?.checkedIn ?? 0,
    venueLocked: e.status === 'PUBLISHED' || e.status === 'COMPLETED',
  }
}

const pct = (now: number, before: number) =>
  before === 0 ? null : Math.round(((now - before) / before) * 1000) / 10

function tierKeysOf(venueId: number) {
  const layout = venueLayouts[venueId]
  const keys = new Set(layout?.zones.map((z) => z.tier) ?? [])
  return TIER_ORDER.filter((k) => keys.has(k))
}

type Issue = { status: number; code: string; message: string; field: string | null }

/** Server-side rules the shared schema can't check: they need the database. */
function businessRules(user: DbUser, body: EventFormBody, existing: DbEvent | null): Issue | null {
  const ownerId = existing?.organizerId ?? user.id
  const clash = db.events.find(
    (e) =>
      e.organizerId === ownerId &&
      e.id !== existing?.id &&
      e.status !== 'COMPLETED' &&
      e.title.trim().toLowerCase() === body.title.trim().toLowerCase(),
  )
  if (clash)
    return {
      status: 422,
      code: 'VALIDATION',
      message: 'You already have an event with this title.',
      field: 'title',
    }
  if (
    body.venue.mode === 'existing' &&
    !db.venues.some((v) => v.id === (body.venue as { venueId: number }).venueId)
  )
    return {
      status: 422,
      code: 'VALIDATION',
      message: 'That venue does not exist.',
      field: 'venue.venueId',
    }
  return null
}

function readQuery(request: Request) {
  return new URL(request.url).searchParams
}

export const studioHandlers = [
  http.get('/api/studio/stats', async ({ request }) => {
    await latency()
    const g = signedIn(request, STUDIO_ROLES)
    if (g.error) return g.error
    const days = Math.min(90, Math.max(7, Number(readQuery(request).get('days') ?? 30)))
    const events = scopedEvents(g.user)
    const series = dailySeries(events, days * 2)
    const cur = series.slice(days)
    const prev = series.slice(0, days)
    const sum = (rows: typeof series, k: 'tickets' | 'revenue') =>
      rows.reduce((n, r) => n + r[k], 0)

    const upcomingAll = events.filter((e) => e.status === 'PUBLISHED')
    const cap = upcomingAll.reduce((n, e) => n + e.capacity, 0)
    // Sold = confirmed tickets (the same source as tickets sold and revenue), not seats that
    // are merely held or blocked on the live map.
    const sold = upcomingAll.reduce((n, e) => n + eventTotals(e).tickets, 0)
    const occupancy = cap ? Math.round((sold / cap) * 1000) / 10 : 0
    // Occupancy `days` ago: remove what was sold in this period.
    const soldBefore =
      sold -
      upcomingAll.reduce((n, e) => {
        const since = Date.now() - days * DAY
        return (
          n +
          eventBookings(e)
            .filter((b) => b.status === 'CONFIRMED' && b.createdAt >= since)
            .reduce((m, b) => m + b.qty, 0)
        )
      }, 0)
    const occBefore = cap ? Math.round((Math.max(0, soldBefore) / cap) * 1000) / 10 : 0

    const now = Date.now()
    const checkNow = checkInsFor(events, now - days * DAY, now + 1)
    const checkPrev = checkInsFor(events, now - 2 * days * DAY, now - days * DAY)

    return HttpResponse.json({
      days,
      stats: {
        ticketsSold: {
          value: sum(cur, 'tickets'),
          changePct: pct(sum(cur, 'tickets'), sum(prev, 'tickets')),
        },
        revenue: {
          value: sum(cur, 'revenue'),
          changePct: pct(sum(cur, 'revenue'), sum(prev, 'revenue')),
        },
        occupancyPct: {
          value: occupancy,
          changePct: occBefore ? Math.round((occupancy - occBefore) * 10) / 10 : null,
        },
        checkIns: { value: checkNow, changePct: pct(checkNow, checkPrev) },
      },
      daily: cur,
      upcoming: upcomingAll
        .filter((e) => new Date(e.startsAt).getTime() > now)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        .slice(0, 6)
        .map(studioEventView),
    })
  }),

  http.get('/api/studio/reports/:type', async ({ request, params }) => {
    await latency()
    const g = signedIn(request, STUDIO_ROLES)
    if (g.error) return g.error
    const type = String(params.type) as ReportType
    if (!(type in REPORT_SQL)) return apiError(404, 'NOT_FOUND', 'Unknown report.')
    const q = readQuery(request)
    const days = Math.min(120, Math.max(7, Number(q.get('days') ?? 30)))
    const eventId = q.get('eventId') ? Number(q.get('eventId')) : null
    let events = scopedEvents(g.user)
    if (eventId !== null) events = events.filter((e) => e.id === eventId)
    const rows =
      type === 'running-total'
        ? runningTotal(events)
        : type === 'moving-avg'
          ? movingAvg(events, days)
          : type === 'tier-rank'
            ? tierRank(events)
            : trend(events, days)
    return HttpResponse.json({ type, sql: REPORT_SQL[type], rows })
  }),

  http.get('/api/studio/venues', async ({ request }) => {
    await latency()
    const g = signedIn(request, STUDIO_ROLES)
    if (g.error) return g.error
    // Every venue can be booked by any organizer; only its owner edits its details.
    const items = db.venues.map((v) => ({
      ...v,
      tierKeys: tierKeysOf(v.id),
      params: studio.venues.find((c) => c.id === v.id)?.params as
        Record<string, unknown> | undefined,
      events: db.events.filter((e) => e.venueId === v.id).length,
    }))
    return HttpResponse.json({ items })
  }),

  http.get('/api/studio/venues/:id/layout', async ({ request, params }) => {
    const g = signedIn(request, STUDIO_ROLES)
    if (g.error) return g.error
    const layout = venueLayouts[Number(params.id)]
    if (!layout) return apiError(404, 'NOT_FOUND', 'That venue does not exist.')
    return HttpResponse.json(layout)
  }),

  http.get('/api/studio/events', async ({ request }) => {
    await latency()
    const g = signedIn(request, STUDIO_ROLES)
    if (g.error) return g.error
    const p = readQuery(request)
    const q = p.get('q')?.toLowerCase().trim()
    const status = p.get('status')
    let items = db.events.filter((e) => canSee(g.user, e))
    if (q)
      items = items.filter((e) =>
        `${e.title} ${e.subtitle} ${e.venueName} ${e.city}`.toLowerCase().includes(q),
      )
    if (status === 'REJECTED') items = items.filter((e) => e.status === 'DRAFT' && e.rejectReason)
    else if (status) items = items.filter((e) => e.status === status)
    items = [...items].sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    return HttpResponse.json({ items: items.map(studioEventView) })
  }),

  http.get('/api/studio/events/:id', async ({ request, params }) => {
    await latency()
    const g = signedIn(request, STUDIO_ROLES)
    if (g.error) return g.error
    const e = db.events.find((x) => x.id === Number(params.id))
    if (!e || !canSee(g.user, e)) return apiError(404, 'NOT_FOUND', 'That event does not exist.')
    return HttpResponse.json(studioEventView(e))
  }),

  // Create (POST) and edit (PUT). Real backend: INSERT/UPDATE EVENTS + TICKET_TIERS,
  // and for a custom venue VENUES → ZONES → SEATS from the generator output.
  ...(['post', 'put'] as const).map((method) =>
    http[method](
      method === 'post' ? '/api/studio/events' : '/api/studio/events/:id',
      async ({ request, params }) => {
        await latency()
        const g = signedIn(request, STUDIO_ROLES)
        if (g.error) return g.error
        const existing =
          method === 'put' ? (db.events.find((x) => x.id === Number(params.id)) ?? null) : null
        if (method === 'put') {
          if (!existing || !canSee(g.user, existing))
            return apiError(404, 'NOT_FOUND', 'That event does not exist.')
          if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED')
            return apiError(422, 'EVENT_LOCKED', 'Finished events can no longer be edited.')
        }
        const parsed = EventFormBody.safeParse(await request.json().catch(() => null))
        if (!parsed.success) {
          const i = parsed.error.issues[0]
          return apiError(422, 'VALIDATION', i.message, i.path.join('.') || null)
        }
        const body = parsed.data
        const rule = businessRules(g.user, body, existing)
        if (rule) return apiError(rule.status, rule.code, rule.message, rule.field)

        const locked = existing !== null && existing.status === 'PUBLISHED'
        let venueId = existing?.venueId ?? 0
        if (!locked) {
          if (body.venue.mode === 'existing') venueId = body.venue.venueId
          else {
            const params = clampParams(body.venue.kind, body.venue.params)
            // Editing an event on a custom venue updates that venue instead of adding another.
            const prior = existing ? studio.venues.find((x) => x.id === existing.venueId) : null
            const v = {
              id: prior?.id ?? studio.seq.venue,
              name: body.venue.name,
              city: body.venue.city,
              kind: body.venue.kind,
              params,
              info: body.venue.info,
              ownerId: prior?.ownerId ?? existing?.organizerId ?? g.user.id,
            }
            const row = registerVenue(v)
            if (row.capacity < 10 || row.capacity > 80_000) {
              if (prior) registerVenue(prior)
              else {
                delete venueLayouts[v.id]
                db.venues.splice(db.venues.indexOf(row), 1)
              }
              return apiError(
                422,
                'VALIDATION',
                `That layout holds ${row.capacity.toLocaleString()} people; keep it between 10 and 80,000.`,
                'venue',
              )
            }
            // The tiers must be priced before the venue is kept.
            const keys = tierKeysOf(v.id)
            const unpriced = keys.find((k) => !body.tiers.some((t) => t.tierKey === k))
            if (unpriced) {
              if (prior) registerVenue(prior)
              else {
                delete venueLayouts[v.id]
                db.venues.splice(db.venues.indexOf(row), 1)
              }
              return apiError(
                422,
                'VALIDATION',
                `Set a price for every tier in this venue (missing ${unpriced}).`,
                'tiers',
              )
            }
            if (prior) Object.assign(prior, v)
            else {
              studio.venues.push(v)
              studio.seq.venue++
            }
            venueId = v.id
          }
        }
        const venue = db.venues.find((v) => v.id === venueId)!
        const needed = tierKeysOf(venueId)
        const tiers = needed.map((k) => body.tiers.find((t) => t.tierKey === k))
        const missing = needed.find((_, i) => !tiers[i])
        if (missing)
          return apiError(
            422,
            'VALIDATION',
            `Set a price for every tier in this venue (missing ${missing}).`,
            'tiers',
          )
        const finalTiers = locked
          ? existing!.tiers.map((t) => {
              const b = body.tiers.find((x) => x.tierKey === t.tierKey)
              return b
                ? { ...t, price: b.price, cap: b.cap, perks: b.perks, visibility: b.visibility }
                : t
            })
          : tiers.map((t) => t!)
        // A tier can't be capped above the seats it has.
        const layoutNow = venueLayouts[venueId]
        for (const [i, t] of finalTiers.entries()) {
          if (!t.cap) continue
          const capacity = layoutNow.zones
            .filter((z) => z.tier === t.tierKey)
            .reduce((n, z) => n + z.capacity, 0)
          if (t.cap > capacity)
            return apiError(
              422,
              'VALIDATION',
              `${t.name} has ${capacity.toLocaleString('en-PK')} places; cap it at that or less.`,
              `tiers.${i}.cap`,
            )
        }
        if (finalTiers.every((t) => t.visibility === 'HIDDEN'))
          return apiError(422, 'VALIDATION', 'At least one tier must be on public sale.', 'tiers')
        const prices = finalTiers.map((t) => t.price)

        const id = existing?.id ?? studio.seq.event++
        const capacity = layoutStats(venueLayouts[venueId]).capacity
        const row: DbEvent = {
          id,
          organizerId: existing?.organizerId ?? g.user.id,
          organizerName: brandOf(existing?.organizerId ?? g.user.id),
          featured: existing?.featured ?? false,
          title: body.title,
          subtitle: body.subtitle,
          description: body.description,
          category: body.category,
          city: venue.city,
          venueId,
          venueName: venue.name,
          venueKind: venue.kind,
          startsAt: new Date(body.startsAt).toISOString(),
          endsAt: new Date(body.endsAt).toISOString(),
          saleStart: new Date(body.saleStart).toISOString(),
          saleEnd: new Date(body.saleEnd).toISOString(),
          maxPerOrder: body.maxPerOrder,
          status: existing?.status ?? 'DRAFT',
          posterHue: body.posterHue,
          // Seed events use a stock photo the form can't send back: keep it unless replaced.
          posterUrl:
            body.posterUrl ??
            (existing?.posterUrl?.startsWith('/images/') ? existing.posterUrl : null),
          tiers: finalTiers,
          priceFrom: Math.min(...prices),
          priceTo: Math.max(...prices),
          capacity,
          seatsLeft: existing && locked ? existing.seatsLeft : capacity,
          soldPct: existing?.soldPct ?? 0,
          rejectReason: existing?.rejectReason ?? null,
          createdAt: existing?.createdAt ?? new Date().toISOString(),
          details: body.details,
          venueInfo: venue.info ?? null,
          salesPaused: existing?.salesPaused ?? false,
          cancelReason: existing?.cancelReason ?? null,
        }
        upsertEvent(row)
        audit({
          actorId: g.user.id,
          actorName: g.user.fullName,
          action: existing ? 'EVENT_UPDATED' : 'EVENT_CREATED',
          entity: 'EVENT',
          entityId: String(id),
          clientRequestId: null,
          details: `${row.title} (${row.status})`,
        })
        saveLedger()
        return HttpResponse.json(studioEventView(row), { status: existing ? 200 : 201 })
      },
    ),
  ),

  // DRAFT → PENDING. A rejected event goes back to DRAFT and can be submitted again.
  http.post('/api/studio/events/:id/submit', async ({ request, params }) => {
    await latency()
    const g = signedIn(request, STUDIO_ROLES)
    if (g.error) return g.error
    const e = db.events.find((x) => x.id === Number(params.id))
    if (!e || !canSee(g.user, e)) return apiError(404, 'NOT_FOUND', 'That event does not exist.')
    if (e.status !== 'DRAFT')
      return apiError(
        409,
        'BAD_STATUS',
        `Only drafts can be submitted (this one is ${e.status.toLowerCase()}).`,
      )
    if (new Date(e.startsAt).getTime() <= Date.now())
      return apiError(
        422,
        'VALIDATION',
        'The event date has passed. Edit it before submitting.',
        'startsAt',
      )
    if (new Date(e.saleEnd).getTime() <= Date.now())
      return apiError(
        422,
        'VALIDATION',
        'Ticket sales would already be closed. Move the sale end date before submitting.',
        'saleEnd',
      )
    const row = { ...e, status: 'PENDING' as const, rejectReason: null }
    upsertEvent(row)
    audit({
      actorId: g.user.id,
      actorName: g.user.fullName,
      action: 'EVENT_SUBMITTED',
      entity: 'EVENT',
      entityId: String(e.id),
      clientRequestId: null,
      details: e.title,
    })
    saveLedger()
    return HttpResponse.json(studioEventView(row))
  }),

  http.get('/api/studio/events/:id/bookings', async ({ request, params }) => {
    await latency()
    const g = signedIn(request, STUDIO_ROLES)
    if (g.error) return g.error
    const e = db.events.find((x) => x.id === Number(params.id))
    if (!e || !canSee(g.user, e)) return apiError(404, 'NOT_FOUND', 'That event does not exist.')
    const p = readQuery(request)
    const q = p.get('q')?.toLowerCase().trim()
    const status = p.get('status')
    const tier = p.get('tier')
    const page = Math.max(1, Number(p.get('page') ?? 1))
    const pageSize = Math.min(20_000, Math.max(1, Number(p.get('pageSize') ?? 50)))

    let rows = eventBookings(e)
    if (q) rows = rows.filter((b) => `${b.ref} ${b.name} ${b.email}`.toLowerCase().includes(q))
    if (status) rows = rows.filter((b) => b.status === status)
    if (tier) rows = rows.filter((b) => b.tierKey === tier)
    rows = [...rows].sort((a, b) => b.createdAt - a.createdAt)
    const ok = rows.filter((b) => b.status === 'CONFIRMED')
    return HttpResponse.json({
      items: rows.slice((page - 1) * pageSize, page * pageSize).map((b) => ({
        id: b.bookingId ?? null,
        refundedAmount: b.refunded,
        source: b.source,
        ref: b.ref,
        name: b.name,
        email: b.email,
        tierKey: b.tierKey,
        tierName: b.tierName,
        qty: b.qty,
        total: b.total,
        status: b.status,
        checkedIn: b.checkedIn,
        createdAt: iso(b.createdAt)!,
        synthetic: b.synthetic,
      })),
      total: rows.length,
      page,
      pageSize,
      summary: {
        bookings: new Set(ok.map((b) => b.ref)).size,
        tickets: ok.reduce((n, b) => n + b.qty, 0),
        revenue: ok.reduce((n, b) => n + b.total - b.refunded, 0),
        checkedIn: ok.reduce((n, b) => n + b.checkedIn, 0),
      },
    })
  }),
]

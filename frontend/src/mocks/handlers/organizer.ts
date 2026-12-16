// The organizer's side of bookings: profile, the per-event hub (refunds, cancel, pause,
// promo codes, guest list, blocked seats, announcements, payouts), the public organizer page
// and the customer inbox. Each handler names the Oracle procedure it stands in for.

import { http, HttpResponse } from 'msw'
import {
  AnnouncementBody,
  BlockBody,
  CancelEventBody,
  CompBody,
  OrganizerProfileBody,
  PLATFORM_FEE,
  PROCESSING_FEE,
  PromoBody,
  RefundBody,
  VenueInfo,
} from '@/api/schemas'
import { z } from 'zod'
import { eventBookings, eventTotals } from '../analytics'
import { db } from '../db'
import { apiError, iso, latency, signedIn, userFromRequest } from '../http'
import {
  audit,
  bookingRef,
  ledger,
  saveLedger,
  ticketCode,
  type BookingRow,
  type HoldItem,
  type PromoRow,
} from '../ledger'
import { brandOf, organizerProfile, saveOrganizer } from '../organizers'
import { seatState, setSeat, syncEvent } from '../seats'
import { venueLayouts, type DbEvent, type DbUser } from '../seed'
import { registerVenue, saveStudio, studio, upsertEvent } from '../studio'
import { releaseBookingSeats } from './booking'
import { publicEvent } from './events'
import { studioEventView } from './studio'

const DAY = 86_400_000
const STUDIO: DbUser['role'][] = ['ORGANIZER', 'ADMIN']

const canSee = (u: DbUser, e: DbEvent) => u.role === 'ADMIN' || e.organizerId === u.id

function parse<T extends z.ZodType>(schema: T, raw: unknown) {
  const r = schema.safeParse(raw)
  if (r.success) return { data: r.data as z.infer<T> }
  const i = r.error.issues[0]
  return { error: apiError(422, 'VALIDATION', i.message, i.path.join('.') || null) }
}

/** The event, if this organizer may manage it. */
function ownEvent(request: Request, id: unknown) {
  const g = signedIn(request, STUDIO)
  if (g.error) return { error: g.error }
  const e = db.events.find((x) => x.id === Number(id))
  if (!e || !canSee(g.user, e))
    return { error: apiError(404, 'NOT_FOUND', 'That event does not exist.') }
  return { user: g.user, event: e }
}

function ownBooking(request: Request, id: unknown) {
  const g = signedIn(request, STUDIO)
  if (g.error) return { error: g.error }
  const b = ledger.bookings.find((x) => x.id === Number(id))
  const e = b && db.events.find((x) => x.id === b.eventId)
  if (!b || !e || !canSee(g.user, e))
    return { error: apiError(404, 'NOT_FOUND', 'That booking does not exist.') }
  return { user: g.user, booking: b, event: e }
}

// ── Views ───────────────────────────────────────────────────────────────────────────

function profileView(userId: number) {
  const p = organizerProfile(userId)!
  const u = db.users.find((x) => x.id === userId)!
  const mine = db.events.filter((e) => e.organizerId === userId)
  return {
    ...p,
    fullName: u.fullName,
    email: u.email,
    createdAt: iso(p.createdAt)!,
    steps: {
      profile: Boolean(p.phone && p.city && p.bio),
      venue: !p.ownsVenue || db.venues.some((v) => v.ownerId === userId),
      event: mine.length > 0,
      payout: p.payout !== null,
    },
  }
}

export function managedBooking(b: BookingRow) {
  const tickets = ledger.tickets.filter((t) => t.bookingId === b.id)
  return {
    id: b.id,
    ref: b.ref,
    status: b.status,
    source: b.source ?? 'ONLINE',
    attendee: b.attendee,
    items: b.items,
    subtotal: b.subtotal,
    discount: b.discount,
    total: b.total,
    refundedAmount: b.refundedAmount ?? 0,
    promoCode: b.promoCode,
    createdAt: iso(b.createdAt)!,
    cancelledAt: iso(b.cancelledAt),
    note: b.note ?? null,
    tickets: tickets.map((t) => ({
      code: t.code,
      status: t.status,
      seat: t.item.seatLabel
        ? `${t.item.zoneName} · Row ${t.item.row} · Seat ${t.item.seatLabel}`
        : `${t.item.zoneName} (standing)`,
      tierName: t.item.tierName,
      usedAt: iso(t.usedAt),
    })),
    refunds: ledger.refunds
      .filter((r) => r.bookingId === b.id)
      .map((r) => ({
        id: r.id,
        amount: r.amount,
        reason: r.reason,
        byName: r.byName,
        createdAt: iso(r.createdAt)!,
      })),
  }
}

function promoView(p: PromoRow) {
  const given = ledger.bookings
    .filter((b) => b.promoCode === p.code && b.status === 'CONFIRMED')
    .reduce((n, b) => n + b.discount, 0)
  return {
    id: p.id,
    code: p.code,
    eventId: p.eventId,
    kind: p.kind,
    amount: p.amount,
    usageLimit: p.usageLimit,
    usedCount: p.usedCount,
    validFrom: iso(p.validFrom)!,
    validTo: iso(p.validTo)!,
    active: p.active !== false,
    // Seeded codes have uses with no ledger booking behind them: estimate those.
    discountGiven: given || Math.round(p.usedCount * (p.kind === 'FIXED' ? p.amount : 40_000)),
  }
}

function announcementView(a: (typeof ledger.announcements)[number]) {
  return {
    id: a.id,
    eventId: a.eventId,
    eventTitle: db.events.find((e) => e.id === a.eventId)?.title ?? 'Event',
    title: a.title,
    body: a.body,
    fromName: brandOf(a.fromId),
    sentTo: a.sentTo,
    createdAt: iso(a.createdAt)!,
  }
}

/** fn_event_payout: gross − refunds − fees, paid 3 days after the event. */
export function payoutOf(e: DbEvent) {
  const rows = eventBookings(e).filter((b) => b.source !== 'COMP')
  const gross = rows
    .filter((b) => b.status !== 'CANCELLED' || b.refunded > 0)
    .reduce((n, b) => n + b.total, 0)
  const refunds = rows.reduce((n, b) => n + b.refunded, 0)
  const tickets = rows.filter((b) => b.status === 'CONFIRMED').reduce((n, b) => n + b.qty, 0)
  const net0 = gross - refunds
  const platformFee = Math.round(net0 * PLATFORM_FEE)
  const processingFee = Math.round(net0 * PROCESSING_FEE)
  // PASS: the buyer paid the platform fee on top, so it isn't taken from the payout.
  const absorbed = e.details?.feeMode === 'ABSORB'
  const net = net0 - processingFee - (absorbed ? platformFee : 0)
  const end = new Date(e.endsAt).getTime()
  const payDate = end + 3 * DAY
  const status =
    e.status === 'CANCELLED' || net0 <= 0
      ? 'NONE'
      : e.status === 'COMPLETED' || payDate < Date.now()
        ? 'PAID'
        : 'SCHEDULED'
  return {
    eventId: e.id,
    eventTitle: e.title,
    startsAt: e.startsAt,
    eventStatus: e.status,
    status,
    tickets,
    gross,
    refunds,
    platformFee: absorbed ? platformFee : 0,
    processingFee,
    net: Math.max(0, net),
    payDate: status === 'NONE' ? null : new Date(payDate).toISOString(),
  } as const
}

function overview(e: DbEvent) {
  const layout = venueLayouts[e.venueId]
  const st = seatState(e.id)
  const rows = eventBookings(e)
  const tiers = e.tiers.map((t) => {
    const zones = layout.zones.filter((z) => z.tier === t.tierKey)
    const mine = rows.filter((b) => b.tierKey === t.tierKey && b.status === 'CONFIRMED')
    const blocked = ledger.blocks
      .filter((b) => b.eventId === e.id && zones.some((z) => z.id === b.zoneId))
      .reduce((n, b) => n + b.seatIds.length, 0)
    return {
      tierKey: t.tierKey,
      name: t.name,
      price: t.price,
      cap: t.cap ?? null,
      capacity: zones.reduce((n, z) => n + z.capacity, 0),
      sold: mine.filter((b) => b.source !== 'COMP').reduce((n, b) => n + b.qty, 0),
      comps: mine.filter((b) => b.source === 'COMP').reduce((n, b) => n + b.qty, 0),
      blocked,
      revenue: mine.reduce((n, b) => n + b.total - b.refunded, 0),
    }
  })
  const zones = layout.zones.map((z) => {
    let free = 0
    if (z.standing) free = z.capacity - (st?.standingSold.get(z.id) ?? 0)
    else for (const r of z.rows) for (const s of r.seats) if (!st?.status.has(s.id)) free++
    return {
      id: z.id,
      name: z.name,
      tierKey: z.tier,
      standing: z.standing,
      free: Math.max(0, free),
    }
  })
  return {
    event: studioEventView(e),
    tiers,
    blocks: ledger.blocks
      .filter((b) => b.eventId === e.id)
      .map((b) => ({
        id: b.id,
        label: b.label,
        zoneId: b.zoneId,
        zoneName: b.zoneName,
        seats: b.seatIds.length,
        createdAt: iso(b.createdAt)!,
      })),
    zones,
    payout: payoutOf(e),
    promos: ledger.promos.filter((p) => p.eventId === e.id).map(promoView),
    announcements: ledger.announcements
      .filter((a) => a.eventId === e.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(announcementView),
  }
}

// ── Actions shared by refund and cancel ─────────────────────────────────────────────

/** sp_refund_booking: give money back; a full refund also voids the tickets and frees seats. */
function refundBooking(b: BookingRow, amount: number, reason: string, by: DbUser, full: boolean) {
  const left = b.total - (b.refundedAmount ?? 0)
  const give = Math.min(amount, left)
  if (give > 0)
    ledger.refunds.push({
      id: ledger.seq.refund++,
      bookingId: b.id,
      eventId: b.eventId,
      amount: give,
      reason,
      byId: by.id,
      byName: by.fullName,
      createdAt: Date.now(),
    })
  b.refundedAmount = (b.refundedAmount ?? 0) + give
  if (full || b.refundedAmount >= b.total) {
    b.status = 'REFUNDED'
    b.cancelledAt = Date.now()
    for (const t of ledger.tickets) if (t.bookingId === b.id) t.status = 'CANCELLED'
    releaseBookingSeats(b)
    // A refunded booking gives its promo use back (trg_promo_refund).
    const p = b.promoCode ? ledger.promos.find((x) => x.code === b.promoCode) : null
    if (p && p.usedCount > 0) p.usedCount--
  }
  audit({
    actorId: by.id,
    actorName: by.fullName,
    action: full ? 'BOOKING_REFUNDED' : 'BOOKING_PARTIAL_REFUND',
    entity: 'BOOKING',
    entityId: b.ref,
    clientRequestId: null,
    details: `Rs ${Math.round(give / 100).toLocaleString('en-PK')}: ${reason}`,
  })
  return give
}

/** First free seats of a zone (or standing places), for comps and blocks. */
function takeFree(e: DbEvent, zoneIds: string[], count: number, status: 'sold' | 'blocked') {
  const st = seatState(e.id)
  if (!st) return null
  const picked: HoldItem[] = []
  const seatIds: string[] = []
  for (const z of st.layout.zones.filter((x) => zoneIds.includes(x.id))) {
    if (picked.reduce((n, i) => n + i.qty, 0) + seatIds.length >= count) break
    const tier = e.tiers.find((t) => t.tierKey === z.tier)
    if (!tier) continue
    if (z.standing) {
      if (status === 'blocked') continue
      const need = count - picked.reduce((n, i) => n + i.qty, 0)
      const left = z.capacity - (st.standingSold.get(z.id) ?? 0)
      const qty = Math.min(need, left)
      if (qty <= 0) continue
      picked.push({
        seatId: null,
        seatLabel: null,
        row: null,
        zoneId: z.id,
        zoneName: z.name,
        tierKey: z.tier,
        tierName: tier.name,
        qty,
        unitPrice: 0,
      })
      continue
    }
    for (const r of z.rows)
      for (const s of r.seats) {
        if (picked.length + seatIds.length >= count) break
        if (st.status.has(s.id)) continue
        if (status === 'blocked') seatIds.push(s.id)
        else
          picked.push({
            seatId: s.id,
            seatLabel: s.label,
            row: r.label,
            zoneId: z.id,
            zoneName: z.name,
            tierKey: z.tier,
            tierName: tier.name,
            qty: 1,
            unitPrice: 0,
          })
      }
  }
  const got = picked.reduce((n, i) => n + i.qty, 0) + seatIds.length
  if (got < count) return null
  st.version++
  for (const i of picked) {
    if (i.seatId) setSeat(st, i.seatId, 'sold')
    else st.standingSold.set(i.zoneId, (st.standingSold.get(i.zoneId) ?? 0) + i.qty)
  }
  for (const id of seatIds) setSeat(st, id, 'blocked')
  syncEvent(st)
  return { items: picked, seatIds }
}

const ok = () => saveLedger()

// ── Handlers ────────────────────────────────────────────────────────────────────────

export const organizerHandlers = [
  http.get('/api/studio/profile', async ({ request }) => {
    await latency()
    const g = signedIn(request, ['ORGANIZER'])
    if (g.error) return g.error
    return HttpResponse.json(profileView(g.user.id))
  }),

  http.put('/api/studio/profile', async ({ request }) => {
    await latency()
    const g = signedIn(request, ['ORGANIZER'])
    if (g.error) return g.error
    const p = parse(OrganizerProfileBody, await request.json().catch(() => null))
    if (p.error) return p.error
    const prev = organizerProfile(g.user.id)!
    saveOrganizer({ ...prev, ...p.data, userId: g.user.id })
    // The brand shows on their events.
    for (const e of db.events.filter((x) => x.organizerId === g.user.id))
      if (e.organizerName !== p.data.orgName) upsertEvent({ ...e, organizerName: p.data.orgName })
    audit({
      actorId: g.user.id,
      actorName: g.user.fullName,
      action: 'ORGANIZER_UPDATED',
      entity: 'ORGANIZER',
      entityId: String(g.user.id),
      clientRequestId: null,
      details: p.data.orgName,
    })
    ok()
    return HttpResponse.json(profileView(g.user.id))
  }),

  // Public organizer page.
  http.get('/api/organizers/:id', async ({ params }) => {
    await latency()
    const id = Number(params.id)
    const p = organizerProfile(id)
    if (!p) return apiError(404, 'NOT_FOUND', 'That organizer does not exist.')
    const events = db.events.filter((e) => e.organizerId === id)
    const listed = events.filter((e) => e.status === 'PUBLISHED' || e.status === 'COMPLETED')
    return HttpResponse.json({
      id,
      orgName: p.orgName,
      orgType: p.orgType,
      city: p.city,
      bio: p.bio,
      website: p.website,
      logoUrl: p.logoUrl,
      since: iso(p.createdAt),
      eventsHosted: listed.length,
      ticketsSold: listed.reduce((n, e) => n + eventTotals(e).tickets, 0),
      upcoming: listed
        .filter((e) => e.status === 'PUBLISHED')
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        .map(publicEvent),
      past: listed
        .filter((e) => e.status === 'COMPLETED')
        .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
        .map(publicEvent),
    })
  }),

  // Venue owners edit their venue's details (layout stays: events are sold on it).
  http.put('/api/studio/venues/:id', async ({ request, params }) => {
    await latency()
    const g = signedIn(request, STUDIO)
    if (g.error) return g.error
    const v = db.venues.find((x) => x.id === Number(params.id))
    if (!v || (v.ownerId !== g.user.id && g.user.role !== 'ADMIN'))
      return apiError(404, 'NOT_FOUND', 'That venue does not exist.')
    const p = parse(
      z.object({
        name: z.string().trim().min(3, 'Name the venue.').max(80),
        city: z.string().trim().min(2, 'Which city?').max(40),
        info: VenueInfo,
      }),
      await request.json().catch(() => null),
    )
    if (p.error) return p.error
    Object.assign(v, p.data)
    const custom = studio.venues.find((c) => c.id === v.id)
    if (custom) {
      Object.assign(custom, p.data)
      registerVenue(custom)
    }
    for (const e of db.events.filter((x) => x.venueId === v.id))
      upsertEvent({ ...e, venueName: v.name, city: v.city, venueInfo: v.info })
    saveStudio()
    return HttpResponse.json({ ok: true })
  }),

  http.get('/api/studio/events/:id/overview', async ({ request, params }) => {
    await latency()
    const o = ownEvent(request, params.id)
    if (o.error) return o.error
    return HttpResponse.json(overview(o.event))
  }),

  http.get('/api/studio/bookings/:id', async ({ request, params }) => {
    await latency()
    const o = ownBooking(request, params.id)
    if (o.error) return o.error
    return HttpResponse.json(managedBooking(o.booking))
  }),

  // sp_refund_booking
  http.post('/api/studio/bookings/:id/refund', async ({ request, params }) => {
    await latency()
    const o = ownBooking(request, params.id)
    if (o.error) return o.error
    const p = parse(RefundBody, await request.json().catch(() => null))
    if (p.error) return p.error
    const b = o.booking
    if (b.status !== 'CONFIRMED')
      return apiError(409, 'BAD_STATUS', 'This booking is already cancelled or refunded.')
    const left = b.total - (b.refundedAmount ?? 0)
    if (b.source === 'COMP' && !p.data.full)
      return apiError(
        422,
        'VALIDATION',
        'Guest-list tickets are free: void them instead.',
        'amount',
      )
    if (left <= 0 && !p.data.full)
      return apiError(422, 'VALIDATION', 'Nothing is left to refund on this booking.', 'amount')
    if (p.data.amount > left && left > 0)
      return apiError(
        422,
        'VALIDATION',
        `At most Rs ${Math.round(left / 100).toLocaleString('en-PK')} is left to refund.`,
        'amount',
      )
    if (ledger.tickets.some((t) => t.bookingId === b.id && t.status === 'USED') && p.data.full)
      return apiError(
        422,
        'TICKET_USED',
        'A ticket from this booking was already scanned. Give a partial refund instead.',
      )
    refundBooking(b, left > 0 ? p.data.amount : 0, p.data.reason, o.user, p.data.full)
    ok()
    return HttpResponse.json(managedBooking(b))
  }),

  http.post('/api/studio/bookings/:id/resend', async ({ request, params }) => {
    await latency()
    const o = ownBooking(request, params.id)
    if (o.error) return o.error
    audit({
      actorId: o.user.id,
      actorName: o.user.fullName,
      action: 'TICKETS_RESENT',
      entity: 'BOOKING',
      entityId: o.booking.ref,
      clientRequestId: null,
      details: `to ${o.booking.attendee.email}`,
    })
    ok()
    return HttpResponse.json({ ok: true, sentTo: o.booking.attendee.email })
  }),

  // Let a whole booking in by hand (lost phone at the gate).
  http.post('/api/studio/bookings/:id/check-in', async ({ request, params }) => {
    await latency()
    const o = ownBooking(request, params.id)
    if (o.error) return o.error
    if (o.booking.status !== 'CONFIRMED')
      return apiError(409, 'BAD_STATUS', 'Only confirmed bookings can be checked in.')
    for (const t of ledger.tickets)
      if (t.bookingId === o.booking.id && t.status === 'VALID') {
        t.status = 'USED'
        t.usedAt = Date.now()
      }
    audit({
      actorId: o.user.id,
      actorName: o.user.fullName,
      action: 'MANUAL_CHECK_IN',
      entity: 'BOOKING',
      entityId: o.booking.ref,
      clientRequestId: null,
      details: o.booking.attendee.fullName,
    })
    ok()
    return HttpResponse.json(managedBooking(o.booking))
  }),

  http.post('/api/studio/events/:id/pause', async ({ request, params }) => {
    await latency()
    const o = ownEvent(request, params.id)
    if (o.error) return o.error
    const p = parse(z.object({ paused: z.boolean() }), await request.json().catch(() => null))
    if (p.error) return p.error
    if (o.event.status !== 'PUBLISHED')
      return apiError(409, 'BAD_STATUS', 'Only events on sale can be paused.')
    upsertEvent({ ...o.event, salesPaused: p.data.paused })
    audit({
      actorId: o.user.id,
      actorName: o.user.fullName,
      action: p.data.paused ? 'SALES_PAUSED' : 'SALES_RESUMED',
      entity: 'EVENT',
      entityId: String(o.event.id),
      clientRequestId: null,
      details: o.event.title,
    })
    ok()
    return HttpResponse.json(studioEventView(db.events.find((e) => e.id === o.event.id)!))
  }),

  // sp_cancel_event: cancel, refund every booking, void tickets, tell ticket holders.
  http.post('/api/studio/events/:id/cancel', async ({ request, params }) => {
    await latency()
    const o = ownEvent(request, params.id)
    if (o.error) return o.error
    const p = parse(CancelEventBody, await request.json().catch(() => null))
    if (p.error) return p.error
    const e = o.event
    if (e.status === 'CANCELLED' || e.status === 'COMPLETED')
      return apiError(409, 'BAD_STATUS', `This event is already ${e.status.toLowerCase()}.`)
    let refunded = 0
    let bookings = 0
    const holders = new Set<number>()
    for (const b of ledger.bookings.filter((x) => x.eventId === e.id && x.status === 'CONFIRMED')) {
      refunded += refundBooking(b, b.total, 'Event cancelled by the organizer', o.user, true)
      bookings++
      if (b.source !== 'COMP') holders.add(b.userId)
    }
    for (const h of ledger.holds)
      if (h.eventId === e.id && h.status === 'ACTIVE') h.status = 'RELEASED'
    upsertEvent({ ...e, status: 'CANCELLED', salesPaused: false, cancelReason: p.data.reason })
    ledger.announcements.push({
      id: ledger.seq.announcement++,
      eventId: e.id,
      title: `${e.title} is cancelled`,
      body: `${p.data.reason}\n\nYour booking has been refunded in full.`,
      fromId: e.organizerId,
      fromName: brandOf(e.organizerId),
      sentTo: holders.size,
      createdAt: Date.now(),
    })
    audit({
      actorId: o.user.id,
      actorName: o.user.fullName,
      action: 'EVENT_CANCELLED',
      entity: 'EVENT',
      entityId: String(e.id),
      clientRequestId: null,
      details: `${e.title}: ${bookings} bookings, Rs ${Math.round(refunded / 100).toLocaleString('en-PK')} refunded`,
    })
    ok()
    return HttpResponse.json(studioEventView(db.events.find((x) => x.id === e.id)!))
  }),

  // A new draft with the same details, a month later.
  http.post('/api/studio/events/:id/duplicate', async ({ request, params }) => {
    await latency()
    const o = ownEvent(request, params.id)
    if (o.error) return o.error
    const e = o.event
    const shift = (s: string) => {
      const t = new Date(s).getTime()
      const base = Math.max(t, Date.now())
      return new Date(base + (t < Date.now() ? 30 * DAY : 28 * DAY)).toISOString()
    }
    const startsAt = shift(e.startsAt)
    const delta = new Date(startsAt).getTime() - new Date(e.startsAt).getTime()
    const move = (s: string) => new Date(new Date(s).getTime() + delta).toISOString()
    let n = 2
    let title = `${e.title} (copy)`
    while (db.events.some((x) => x.organizerId === e.organizerId && x.title === title))
      title = `${e.title} (copy ${n++})`
    const id = studio.seq.event++
    const capacity = e.capacity
    const row: DbEvent = {
      ...e,
      id,
      title: title.slice(0, 80),
      status: 'DRAFT',
      featured: false,
      startsAt,
      endsAt: move(e.endsAt),
      saleStart: new Date().toISOString(),
      saleEnd: move(e.saleEnd),
      seatsLeft: capacity,
      soldPct: 0,
      rejectReason: null,
      salesPaused: false,
      cancelReason: null,
      createdAt: new Date().toISOString(),
      details: e.details
        ? {
            ...e.details,
            doorsAt: e.details.doorsAt ? move(e.details.doorsAt) : null,
            earlyBird: null,
            sessions: e.details.sessions.map((s) => ({
              ...s,
              startsAt: move(s.startsAt),
              endsAt: move(s.endsAt),
            })),
          }
        : e.details,
    }
    upsertEvent(row)
    audit({
      actorId: o.user.id,
      actorName: o.user.fullName,
      action: 'EVENT_DUPLICATED',
      entity: 'EVENT',
      entityId: String(id),
      clientRequestId: null,
      details: `from #${e.id}`,
    })
    ok()
    return HttpResponse.json(studioEventView(row), { status: 201 })
  }),

  http.post('/api/studio/events/:id/promos', async ({ request, params }) => {
    await latency()
    const o = ownEvent(request, params.id)
    if (o.error) return o.error
    const p = parse(PromoBody, await request.json().catch(() => null))
    if (p.error) return p.error
    if (ledger.promos.some((x) => x.code === p.data.code))
      return apiError(409, 'CODE_TAKEN', 'That code is already in use. Pick another.', 'code')
    if (p.data.kind === 'FIXED') {
      const top = Math.max(...o.event.tiers.map((t) => t.price))
      if (p.data.amount > top)
        return apiError(422, 'VALIDATION', 'That is more than your priciest ticket.', 'amount')
    }
    const row: PromoRow = {
      id: ledger.seq.promo++,
      code: p.data.code,
      eventId: o.event.id,
      kind: p.data.kind,
      amount: p.data.amount,
      usageLimit: p.data.usageLimit,
      usedCount: 0,
      validFrom: new Date(p.data.validFrom).getTime(),
      validTo: new Date(p.data.validTo).getTime(),
      active: true,
      createdBy: o.user.id,
    }
    ledger.promos.push(row)
    audit({
      actorId: o.user.id,
      actorName: o.user.fullName,
      action: 'PROMO_CREATED',
      entity: 'PROMO',
      entityId: row.code,
      clientRequestId: null,
      details: o.event.title,
    })
    ok()
    return HttpResponse.json(promoView(row), { status: 201 })
  }),

  http.patch('/api/studio/promos/:id', async ({ request, params }) => {
    await latency()
    const g = signedIn(request, STUDIO)
    if (g.error) return g.error
    const promo = ledger.promos.find((x) => x.id === Number(params.id))
    const e = promo?.eventId ? db.events.find((x) => x.id === promo.eventId) : null
    if (!promo || !e || !canSee(g.user, e))
      return apiError(404, 'NOT_FOUND', 'That promo code does not exist.')
    const p = parse(z.object({ active: z.boolean() }), await request.json().catch(() => null))
    if (p.error) return p.error
    promo.active = p.data.active
    ok()
    return HttpResponse.json(promoView(promo))
  }),

  // sp_issue_comp: free tickets on the guest list.
  http.post('/api/studio/events/:id/comps', async ({ request, params }) => {
    await latency()
    const o = ownEvent(request, params.id)
    if (o.error) return o.error
    const p = parse(CompBody, await request.json().catch(() => null))
    if (p.error) return p.error
    const e = o.event
    if (e.status !== 'PUBLISHED')
      return apiError(409, 'BAD_STATUS', 'Guest tickets can only be added to events on sale.')
    const zones = venueLayouts[e.venueId].zones.filter((z) => z.tier === p.data.tierKey)
    if (!zones.length) return apiError(422, 'VALIDATION', 'This venue has no such tier.', 'tierKey')
    const got = takeFree(
      e,
      zones.map((z) => z.id),
      p.data.qty,
      'sold',
    )
    if (!got) return apiError(409, 'SEAT_TAKEN', 'Not enough free places left in that tier.', 'qty')
    const id = ledger.seq.booking++
    const now = Date.now()
    const b: BookingRow = {
      id,
      ref: bookingRef(id),
      clientRequestId: crypto.randomUUID(),
      requestHash: 'comp',
      userId: o.user.id,
      eventId: e.id,
      holdId: 'comp',
      status: 'CONFIRMED',
      attendee: { fullName: p.data.name, email: p.data.email, phone: '03000000000' },
      items: got.items,
      subtotal: 0,
      discount: 0,
      total: 0,
      promoCode: null,
      createdAt: now,
      cancelledAt: null,
      refundedAmount: 0,
      source: 'COMP',
      note: p.data.note || 'Guest list',
    }
    ledger.bookings.push(b)
    for (const item of got.items)
      for (let k = 0; k < item.qty; k++)
        ledger.tickets.push({
          id: ledger.seq.ticket++,
          code: ticketCode(),
          bookingId: id,
          eventId: e.id,
          userId: o.user.id,
          item: { ...item, qty: 1 },
          status: 'VALID',
          holderName: p.data.name,
          issuedAt: now,
          usedAt: null,
        })
    audit({
      actorId: o.user.id,
      actorName: o.user.fullName,
      action: 'COMP_ISSUED',
      entity: 'BOOKING',
      entityId: b.ref,
      clientRequestId: null,
      details: `${p.data.qty} × ${got.items[0].tierName} for ${p.data.name}`,
    })
    ok()
    return HttpResponse.json(managedBooking(b), { status: 201 })
  }),

  http.post('/api/studio/events/:id/blocks', async ({ request, params }) => {
    await latency()
    const o = ownEvent(request, params.id)
    if (o.error) return o.error
    const p = parse(BlockBody, await request.json().catch(() => null))
    if (p.error) return p.error
    const z0 = venueLayouts[o.event.venueId].zones.find((z) => z.id === p.data.zoneId)
    if (!z0 || z0.standing)
      return apiError(422, 'VALIDATION', 'Pick a seated section to block.', 'zoneId')
    const got = takeFree(o.event, [z0.id], p.data.count, 'blocked')
    if (!got) return apiError(409, 'SEAT_TAKEN', 'Not that many free seats left there.', 'count')
    const row = {
      id: ledger.seq.block++,
      eventId: o.event.id,
      label: p.data.label,
      zoneId: z0.id,
      zoneName: z0.name,
      seatIds: got.seatIds,
      createdAt: Date.now(),
    }
    ledger.blocks.push(row)
    audit({
      actorId: o.user.id,
      actorName: o.user.fullName,
      action: 'SEATS_BLOCKED',
      entity: 'EVENT',
      entityId: String(o.event.id),
      clientRequestId: null,
      details: `${row.seatIds.length} in ${row.zoneName}: ${row.label}`,
    })
    ok()
    return HttpResponse.json({ ok: true }, { status: 201 })
  }),

  http.delete('/api/studio/blocks/:id', async ({ request, params }) => {
    await latency()
    const g = signedIn(request, STUDIO)
    if (g.error) return g.error
    const i = ledger.blocks.findIndex((b) => b.id === Number(params.id))
    const row = ledger.blocks[i]
    const e = row && db.events.find((x) => x.id === row.eventId)
    if (!row || !e || !canSee(g.user, e))
      return apiError(404, 'NOT_FOUND', 'Those seats are not blocked.')
    ledger.blocks.splice(i, 1)
    const st = seatState(e.id)
    if (st) {
      st.version++
      for (const id of row.seatIds)
        if (st.status.get(id) === 'blocked') setSeat(st, id, 'available')
      syncEvent(st)
    }
    ok()
    return HttpResponse.json({ ok: true })
  }),

  http.post('/api/studio/events/:id/announcements', async ({ request, params }) => {
    await latency()
    const o = ownEvent(request, params.id)
    if (o.error) return o.error
    const p = parse(AnnouncementBody, await request.json().catch(() => null))
    if (p.error) return p.error
    const holders = new Set(
      ledger.bookings
        .filter((b) => b.eventId === o.event.id && b.status === 'CONFIRMED' && b.source !== 'COMP')
        .map((b) => b.userId),
    )
    const synthetic = eventBookings(o.event).filter((b) => b.synthetic && b.status === 'CONFIRMED')
    const row = {
      id: ledger.seq.announcement++,
      eventId: o.event.id,
      title: p.data.title,
      body: p.data.body,
      fromId: o.event.organizerId,
      fromName: brandOf(o.event.organizerId),
      sentTo: holders.size + synthetic.length,
      createdAt: Date.now(),
    }
    ledger.announcements.push(row)
    audit({
      actorId: o.user.id,
      actorName: o.user.fullName,
      action: 'ANNOUNCEMENT_SENT',
      entity: 'EVENT',
      entityId: String(o.event.id),
      clientRequestId: null,
      details: `${row.title} → ${row.sentTo} ticket holders`,
    })
    ok()
    return HttpResponse.json(announcementView(row), { status: 201 })
  }),

  http.get('/api/studio/payouts', async ({ request }) => {
    await latency()
    const g = signedIn(request, STUDIO)
    if (g.error) return g.error
    const items = db.events
      .filter(
        (e) =>
          canSee(g.user, e) &&
          (e.status === 'PUBLISHED' || e.status === 'COMPLETED' || e.status === 'CANCELLED'),
      )
      .map(payoutOf)
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    const sum = (k: 'gross' | 'net', f?: (p: (typeof items)[number]) => boolean) =>
      items.filter(f ?? (() => true)).reduce((n, p) => n + p[k], 0)
    return HttpResponse.json({
      items,
      totals: {
        gross: sum('gross'),
        net: sum('net'),
        paid: sum('net', (p) => p.status === 'PAID'),
        scheduled: sum('net', (p) => p.status === 'SCHEDULED'),
      },
      account: g.user.role === 'ORGANIZER' ? (organizerProfile(g.user.id)?.payout ?? null) : null,
    })
  }),

  // Messages from organizers of events the customer has tickets for.
  http.get('/api/me/inbox', async ({ request }) => {
    await latency()
    const u = userFromRequest(request)
    if (!u) return apiError(401, 'UNAUTHENTICATED', 'Log in first.')
    const events = new Set(ledger.bookings.filter((b) => b.userId === u.id).map((b) => b.eventId))
    const items = ledger.announcements
      .filter((a) => events.has(a.eventId))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(announcementView)
    return HttpResponse.json({ items })
  }),
]

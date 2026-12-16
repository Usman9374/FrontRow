// The business transaction: hold → (promo) → book → tickets, plus cancel and the audit log.
// The rules copy what the Oracle side must do (docs/ORACLE_HANDOFF.md, ROADMAP §5):
//   - holds expire (hold_until) and free their seats
//   - a seat can only be held or sold once (the check and the write happen with no await
//     in between, which is this mock's FOR UPDATE NOWAIT)
//   - client_request_id: same id + same body → the saved booking (200), same id + a
//     different body → 409 IDEMPOTENCY_CONFLICT
//   - a failed booking leaves nothing behind and writes no success audit row

import { delay, http, HttpResponse } from 'msw'
import { z } from 'zod'
import { REFUND_CUTOFF_MS, REFUND_LABEL, type RefundPolicy } from '@/api/schemas'
import { MAX_PER_ORDER } from '@/features/booking/rules'
import { db } from '../db'
import { apiError, iso, latency, signedIn, userFromRequest, type Guard } from '../http'
import {
  audit,
  bookingRef,
  ledger,
  saveLedger,
  ticketCode,
  type BookingRow,
  type HoldItem,
  type HoldRow,
  type PromoRow,
  type TicketRow,
} from '../ledger'
import { seatState, setSeat, syncEvent } from '../seats'

export const HOLD_MS = 10 * 60_000
/** Bookings can be cancelled until this long before the event starts. */
export const CANCEL_CUTOFF_MS = 48 * 3_600_000
/** How long the "timeout" test payment keeps the response back (the client gives up sooner). */
const TIMEOUT_DELAY_MS = 15_000

// ── Who may call ────────────────────────────────────────────────────────────────────

/** Customers buy tickets. Admins may too, so the Retry Lab can run its tests. */
function buyer(request: Request): Guard {
  const user = userFromRequest(request)
  if (!user) return { error: apiError(401, 'UNAUTHENTICATED', 'Log in to book tickets.') }
  if (user.role !== 'CUSTOMER' && user.role !== 'ADMIN')
    return { error: apiError(403, 'FORBIDDEN', 'Only customer accounts can book tickets.') }
  return { user }
}

// ── Views (what the API returns) ────────────────────────────────────────────────────

export function eventSummary(eventId: number) {
  const e = db.events.find((x) => x.id === eventId)!
  return {
    id: e.id,
    title: e.title,
    subtitle: e.subtitle,
    category: e.category,
    startsAt: e.startsAt,
    venueName: e.venueName,
    city: e.city,
    posterHue: e.posterHue,
    posterUrl: e.posterUrl ?? null,
    status: e.status,
  }
}

const subtotalOf = (items: HoldItem[]) => items.reduce((n, i) => n + i.unitPrice * i.qty, 0)

function holdView(h: HoldRow) {
  return {
    holdId: h.id,
    requestId: h.requestId,
    eventId: h.eventId,
    status: h.status,
    holdUntil: iso(h.holdUntil)!,
    serverNow: new Date().toISOString(),
    items: h.items,
    subtotal: subtotalOf(h.items),
    event: eventSummary(h.eventId),
  }
}

/** The QR payload: scheme, version, ticket code and event. The gate looks the code up. */
export const qrPayload = (t: TicketRow) => `FRONTROW:1:${t.code}:${t.eventId}`

export function ticketView(t: TicketRow) {
  const b = ledger.bookings.find((x) => x.id === t.bookingId)!
  return {
    id: t.id,
    code: t.code,
    bookingId: t.bookingId,
    bookingRef: b.ref,
    status: t.status,
    seatLabel: t.item.seatLabel,
    row: t.item.row,
    zoneName: t.item.zoneName,
    tierKey: t.item.tierKey,
    tierName: t.item.tierName,
    price: t.item.unitPrice,
    holderName: t.holderName,
    issuedAt: iso(t.issuedAt)!,
    usedAt: iso(t.usedAt),
    qrPayload: qrPayload(t),
    event: eventSummary(t.eventId),
  }
}

export function refundPolicyOf(eventId: number): RefundPolicy {
  return db.events.find((e) => e.id === eventId)?.details?.refundPolicy ?? '48H'
}

function cancelBlock(b: BookingRow): string | null {
  if (b.status === 'REFUNDED') return 'This booking was refunded by the organizer.'
  if (b.status !== 'CONFIRMED') return 'This booking is already cancelled.'
  if (b.source === 'COMP')
    return 'Guest-list tickets can’t be cancelled here. Contact the organizer.'
  const policy = refundPolicyOf(b.eventId)
  const cutoff = REFUND_CUTOFF_MS[policy]
  if (cutoff === null) return 'Tickets for this event are non-refundable.'
  const start = new Date(eventSummary(b.eventId).startsAt).getTime()
  if (start - Date.now() < Math.max(cutoff, 1))
    return `${REFUND_LABEL[policy]}, so this booking can no longer be cancelled.`
  const tickets = ledger.tickets.filter((t) => t.bookingId === b.id)
  if (tickets.some((t) => t.status === 'USED'))
    return 'A ticket from this booking has already been scanned at the gate.'
  return null
}

export function bookingView(b: BookingRow, replayed = false) {
  const block = cancelBlock(b)
  return {
    id: b.id,
    ref: b.ref,
    clientRequestId: b.clientRequestId,
    status: b.status,
    eventId: b.eventId,
    event: eventSummary(b.eventId),
    attendee: b.attendee,
    items: b.items,
    subtotal: b.subtotal,
    discount: b.discount,
    total: b.total,
    promoCode: b.promoCode,
    createdAt: iso(b.createdAt)!,
    cancelledAt: iso(b.cancelledAt),
    canCancel: block === null,
    cancelBlockedReason: block,
    refundedAmount: b.refundedAmount ?? 0,
    refundPolicy: refundPolicyOf(b.eventId),
    refundReason: [...ledger.refunds].reverse().find((r) => r.bookingId === b.id)?.reason ?? null,
    source: b.source ?? 'ONLINE',
    tickets: ledger.tickets.filter((t) => t.bookingId === b.id).map(ticketView),
    replayed,
  }
}

/** Give a booking's seats and standing places back to the map (cancel, refund). */
export function releaseBookingSeats(b: BookingRow) {
  const st = seatState(b.eventId)
  if (!st) return
  st.version++
  for (const it of b.items) {
    if (it.seatId) {
      setSeat(st, it.seatId, 'available')
      st.reserved.delete(it.seatId)
    } else
      st.standingSold.set(it.zoneId, Math.max(0, (st.standingSold.get(it.zoneId) ?? 0) - it.qty))
  }
  syncEvent(st)
}

/** Tickets of one tier already sold, comped or in an active hold (for tier caps). */
export function tierUsed(eventId: number, tierKey: string) {
  const now = Date.now()
  let n = 0
  for (const b of ledger.bookings)
    if (b.eventId === eventId && b.status === 'CONFIRMED')
      for (const i of b.items) if (i.tierKey === tierKey) n += i.qty
  for (const h of ledger.holds)
    if (h.eventId === eventId && h.status === 'ACTIVE' && h.holdUntil > now)
      for (const i of h.items) if (i.tierKey === tierKey) n += i.qty
  // The seat map's made-up sales count too, so a capped tier fills up like the map shows.
  const e = db.events.find((x) => x.id === eventId)
  const st = seatState(eventId)
  if (e && st) {
    let synthetic = 0
    for (const z of st.layout.zones) {
      if (z.tier !== tierKey) continue
      if (z.standing) synthetic += st.standingSold.get(z.id) ?? 0
      else
        for (const r of z.rows)
          for (const s of r.seats) if (st.status.get(s.id) === 'sold') synthetic++
    }
    n = Math.max(n, synthetic)
  }
  return n
}

// ── Holds ───────────────────────────────────────────────────────────────────────────

/** Give a hold's seats back (expiry, early release, a declined payment). */
function releaseHold(h: HoldRow, status: 'RELEASED' | 'EXPIRED') {
  if (h.status !== 'ACTIVE') return
  h.status = status
  const st = seatState(h.eventId)
  if (st) {
    st.version++
    for (const it of h.items) {
      if (it.seatId) {
        st.reserved.delete(it.seatId)
        if (st.status.get(it.seatId) === 'held') setSeat(st, it.seatId, 'available')
      } else {
        st.standingSold.set(it.zoneId, Math.max(0, (st.standingSold.get(it.zoneId) ?? 0) - it.qty))
      }
    }
    syncEvent(st)
  }
}

/** sp_release_expired_holds: the cursor over expired holds, run every couple of seconds. */
function sweepExpired() {
  const now = Date.now()
  let changed = false
  for (const h of ledger.holds)
    if (h.status === 'ACTIVE' && h.holdUntil <= now) {
      releaseHold(h, 'EXPIRED')
      audit({
        actorId: null,
        actorName: 'system',
        action: 'HOLD_EXPIRED',
        entity: 'HOLD',
        entityId: h.id,
        clientRequestId: null,
        details: `${h.items.length} line(s) released`,
      })
      changed = true
    }
  // Keep the table small: old finished holds are dropped after an hour.
  const before = ledger.holds.length
  ledger.holds = ledger.holds.filter((h) => h.status === 'ACTIVE' || now - h.holdUntil < 3_600_000)
  if (changed || before !== ledger.holds.length) saveLedger()
}
setInterval(sweepExpired, 2000)

const HoldBody = z.object({
  eventId: z.number().int(),
  seatIds: z.array(z.string()).default([]),
  standing: z.array(z.object({ zoneId: z.string(), qty: z.number().int().positive() })).default([]),
  requestId: z.string().min(8),
})

// ── Bookings ────────────────────────────────────────────────────────────────────────

const BookingBody = z.object({
  clientRequestId: z.uuid('client_request_id must be a UUID.'),
  holdId: z.string(),
  eventId: z.number().int(),
  attendee: z.object({
    fullName: z.string().trim().min(2, 'Enter the attendee’s full name.').max(80),
    email: z.email('Enter a valid email address.'),
    phone: z
      .string()
      .trim()
      .regex(/^(\+92|0)3\d{9}$/, 'Use a Pakistani mobile number, e.g. 03001234567.'),
  }),
  promoCode: z.string().trim().toUpperCase().nullish(),
  /** Simulated gateway token: tok_ok, tok_decline or tok_timeout. Not part of the hash. */
  paymentToken: z.enum(['tok_ok', 'tok_decline', 'tok_timeout']),
})
type BookingBody = z.infer<typeof BookingBody>

/** request_hash: what makes two requests "the same" (the payment token is left out). */
function requestHash(b: BookingBody) {
  const canonical = JSON.stringify([
    b.eventId,
    b.holdId,
    b.attendee.fullName.trim(),
    b.attendee.email.toLowerCase(),
    b.attendee.phone.trim(),
    b.promoCode || null,
  ])
  let h = 0x811c9dc5
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

function applyPromo(
  code: string,
  eventId: number,
  subtotal: number,
): { ok: false; error: string } | { ok: true; promo: PromoRow; discount: number } {
  const p = ledger.promos.find((x) => x.code === code.trim().toUpperCase())
  const now = Date.now()
  if (!p) return { ok: false, error: 'That promo code does not exist.' }
  if (p.eventId !== null && p.eventId !== eventId)
    return { ok: false, error: 'That code is not valid for this event.' }
  if (p.active === false) return { ok: false, error: 'That promo code is paused right now.' }
  if (now < p.validFrom || now > p.validTo)
    return { ok: false, error: 'That promo code has expired.' }
  if (p.usedCount >= p.usageLimit) return { ok: false, error: 'That promo code has been used up.' }
  const discount: number =
    p.kind === 'PERCENT' ? Math.floor((subtotal * p.amount) / 100) : Math.min(p.amount, subtotal)
  return { ok: true, promo: p, discount }
}

const firstIssue = (e: z.ZodError) => {
  const issue = e.issues[0]
  return { message: issue.message, field: issue.path.join('.') || null }
}

export const bookingHandlers = [
  // sp_hold_seats
  http.post('/api/holds', async ({ request }) => {
    await latency()
    const g = buyer(request)
    if (g.error) return g.error
    const parsed = HoldBody.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      const i = firstIssue(parsed.error)
      return apiError(422, 'VALIDATION', i.message, i.field)
    }
    const body = parsed.data

    // Calling again with the same request id returns the hold it already made.
    const again = ledger.holds.find((h) => h.requestId === body.requestId && h.userId === g.user.id)
    if (again) {
      if (again.status !== 'ACTIVE')
        return apiError(409, 'HOLD_EXPIRED', 'That hold has ended. Pick your seats again.')
      return HttpResponse.json(holdView(again), { status: 200 })
    }

    const event = db.events.find((e) => e.id === body.eventId)
    if (!event || event.status !== 'PUBLISHED')
      return apiError(404, 'NOT_FOUND', 'That event is not on sale.')
    // trg_bookings_bi: only inside the sale window.
    const now = Date.now()
    if (now < new Date(event.saleStart).getTime())
      return apiError(422, 'SALE_NOT_OPEN', 'Tickets for this event are not on sale yet.')
    if (now > new Date(event.saleEnd).getTime() || new Date(event.startsAt).getTime() < now)
      return apiError(422, 'SALE_CLOSED', 'Sales for this event have closed.')
    if (event.salesPaused)
      return apiError(
        422,
        'SALES_PAUSED',
        'The organizer has paused ticket sales for now. Try again later.',
      )
    const qty = body.seatIds.length + body.standing.reduce((n, s) => n + s.qty, 0)
    if (qty === 0) return apiError(422, 'VALIDATION', 'Pick at least one seat.')
    const maxPerOrder = Math.min(MAX_PER_ORDER, event.maxPerOrder)
    if (qty > maxPerOrder)
      return apiError(
        422,
        'MAX_PER_ORDER',
        `You can book up to ${maxPerOrder} tickets per order for this event.`,
      )
    if (new Set(body.seatIds).size !== body.seatIds.length)
      return apiError(422, 'VALIDATION', 'The same seat is listed twice.')

    const st = seatState(event.id)
    if (!st) return apiError(404, 'NO_LAYOUT', 'This venue has no seat map yet.')
    const tierOf = (key: string) => event.tiers.find((t) => t.tierKey === key)

    // Build the lines, refusing anything that isn't free right now.
    const items: HoldItem[] = []
    const taken: string[] = []
    for (const seatId of body.seatIds) {
      let found: HoldItem | null = null
      for (const z of st.layout.zones) {
        for (const r of z.rows) {
          const s = r.seats.find((x) => x.id === seatId)
          if (!s) continue
          const t = tierOf(z.tier)
          if (!t) break
          found = {
            seatId,
            seatLabel: s.label,
            row: r.label,
            zoneId: z.id,
            zoneName: z.name,
            tierKey: z.tier,
            tierName: t.name,
            qty: 1,
            unitPrice: t.price,
          }
        }
        if (found) break
      }
      if (!found) return apiError(422, 'VALIDATION', `Seat ${seatId} does not exist.`)
      if (st.status.has(seatId)) taken.push(found.seatLabel!)
      items.push(found)
    }
    if (taken.length)
      return apiError(
        409,
        'SEAT_TAKEN',
        `${taken.length === 1 ? 'Seat' : 'Seats'} ${taken.join(', ')} ${taken.length === 1 ? 'was' : 'were'} just taken by someone else.`,
      )
    for (const s of body.standing) {
      const z = st.layout.zones.find((x) => x.id === s.zoneId && x.standing)
      const t = z && tierOf(z.tier)
      if (!z || !t) return apiError(422, 'VALIDATION', 'That standing area does not exist.')
      const left = z.capacity - (st.standingSold.get(z.id) ?? 0)
      if (left < s.qty)
        return apiError(
          409,
          'SEAT_TAKEN',
          left === 0
            ? `${z.name} just sold out.`
            : `Only ${left} place${left === 1 ? '' : 's'} left in ${z.name}.`,
        )
      items.push({
        seatId: null,
        seatLabel: null,
        row: null,
        zoneId: z.id,
        zoneName: z.name,
        tierKey: z.tier,
        tierName: t.name,
        qty: s.qty,
        unitPrice: t.price,
      })
    }

    // Tier rules from the organizer: hidden tiers aren't sold here, and caps are honoured.
    for (const key of new Set(items.map((i) => i.tierKey))) {
      const tier = tierOf(key)!
      if (tier.visibility === 'HIDDEN')
        return apiError(422, 'TIER_HIDDEN', `${tier.name} tickets are not on public sale.`)
      if (tier.cap) {
        const want = items.filter((i) => i.tierKey === key).reduce((n, i) => n + i.qty, 0)
        const used = tierUsed(event.id, key)
        if (used + want > tier.cap)
          return apiError(
            409,
            'TIER_SOLD_OUT',
            used >= tier.cap
              ? `${tier.name} has sold out.`
              : `Only ${tier.cap - used} ${tier.name} ticket${tier.cap - used === 1 ? '' : 's'} left.`,
          )
      }
    }

    // All free: take them (no await between the check above and this write).
    st.version++
    for (const it of items) {
      if (it.seatId) {
        setSeat(st, it.seatId, 'held')
        st.reserved.add(it.seatId)
      } else st.standingSold.set(it.zoneId, (st.standingSold.get(it.zoneId) ?? 0) + it.qty)
    }
    syncEvent(st)
    const hold: HoldRow = {
      id: 'H-' + crypto.randomUUID().slice(0, 8).toUpperCase(),
      requestId: body.requestId,
      userId: g.user.id,
      eventId: event.id,
      items,
      holdUntil: now + HOLD_MS,
      createdAt: now,
      status: 'ACTIVE',
    }
    ledger.holds.push(hold)
    audit({
      actorId: g.user.id,
      actorName: g.user.fullName,
      action: 'HOLD_CREATED',
      entity: 'HOLD',
      entityId: hold.id,
      clientRequestId: null,
      details: `${items.map((i) => i.seatLabel ?? `${i.qty}× ${i.zoneName}`).join(', ')} until ${new Date(hold.holdUntil).toLocaleTimeString()}`,
    })
    saveLedger()
    return HttpResponse.json(holdView(hold), { status: 201 })
  }),

  http.get('/api/holds/:id', async ({ request, params }) => {
    await latency()
    const g = buyer(request)
    if (g.error) return g.error
    sweepExpired()
    const h = ledger.holds.find((x) => x.id === params.id && x.userId === g.user.id)
    if (!h) return apiError(404, 'HOLD_NOT_FOUND', 'That hold does not exist or has ended.')
    return HttpResponse.json(holdView(h))
  }),

  http.delete('/api/holds/:id', async ({ request, params }) => {
    await latency()
    const g = buyer(request)
    if (g.error) return g.error
    const h = ledger.holds.find((x) => x.id === params.id && x.userId === g.user.id)
    if (!h) return apiError(404, 'HOLD_NOT_FOUND', 'That hold does not exist.')
    if (h.status === 'ACTIVE') {
      releaseHold(h, 'RELEASED')
      audit({
        actorId: g.user.id,
        actorName: g.user.fullName,
        action: 'HOLD_RELEASED',
        entity: 'HOLD',
        entityId: h.id,
        clientRequestId: null,
        details: 'Released early by the customer',
      })
      saveLedger()
    }
    return HttpResponse.json(holdView(h))
  }),

  // fn_apply_promo
  http.post('/api/promo/validate', async ({ request }) => {
    await latency()
    const g = buyer(request)
    if (g.error) return g.error
    const body = z
      .object({ code: z.string().trim().min(1), eventId: z.number(), subtotal: z.number() })
      .safeParse(await request.json().catch(() => null))
    if (!body.success) return apiError(422, 'VALIDATION', 'Enter a promo code.', 'promoCode')
    const r = applyPromo(body.data.code, body.data.eventId, body.data.subtotal)
    if (!r.ok) return apiError(422, 'PROMO_INVALID', r.error, 'promoCode')
    return HttpResponse.json({
      code: r.promo.code,
      kind: r.promo.kind,
      amount: r.promo.amount,
      discount: r.discount,
    })
  }),

  // sp_book_seats: the critical multi-table transaction.
  http.post('/api/bookings', async ({ request }) => {
    await latency()
    const g = buyer(request)
    if (g.error) return g.error
    const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const parsed = BookingBody.safeParse(raw)
    if (!parsed.success) {
      const i = firstIssue(parsed.error)
      return apiError(422, 'VALIDATION', i.message, i.field)
    }
    const body = parsed.data
    const hash = requestHash(body)
    const crid = body.clientRequestId

    // 1) Idempotency: have we seen this client_request_id before?
    const seen = ledger.bookings.find((b) => b.clientRequestId === crid)
    if (seen) {
      if (seen.requestHash === hash && seen.userId === g.user.id) {
        audit({
          actorId: g.user.id,
          actorName: g.user.fullName,
          action: 'IDEMPOTENT_REPLAY',
          entity: 'BOOKING',
          entityId: String(seen.id),
          clientRequestId: crid,
          details: 'Same id, same body: returned the saved booking, nothing new written',
        })
        saveLedger()
        return HttpResponse.json(bookingView(seen, true), { status: 200 })
      }
      audit({
        actorId: g.user.id,
        actorName: g.user.fullName,
        action: 'IDEMPOTENCY_CONFLICT',
        entity: 'BOOKING',
        entityId: String(seen.id),
        clientRequestId: crid,
        details: 'Same id, different body: refused (ORA-20010)',
      })
      saveLedger()
      return apiError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'This request id was already used for a different order. Start checkout again.',
      )
    }

    // 2) The seats must be held by this customer, and the hold still alive.
    sweepExpired()
    const hold = ledger.holds.find((h) => h.id === body.holdId)
    if (!hold || hold.userId !== g.user.id)
      return apiError(404, 'HOLD_NOT_FOUND', 'Your seat hold was not found. Pick your seats again.')
    if (hold.eventId !== body.eventId)
      return apiError(422, 'VALIDATION', 'The hold is for a different event.')
    if (hold.status !== 'ACTIVE')
      return apiError(
        409,
        'HOLD_EXPIRED',
        hold.status === 'CONVERTED'
          ? 'These seats were already booked with another request.'
          : 'Your 10-minute hold ran out and the seats were released.',
      )

    const subtotal = subtotalOf(hold.items)
    let discount = 0
    let promo: PromoRow | null = null
    if (body.promoCode) {
      const r = applyPromo(body.promoCode, body.eventId, subtotal)
      if (!r.ok) return apiError(422, 'PROMO_INVALID', r.error, 'promoCode')
      discount = r.discount
      promo = r.promo
    }

    // 3) Payment. A decline rolls everything back: no booking, and the held seats go free.
    if (body.paymentToken === 'tok_decline') {
      releaseHold(hold, 'RELEASED')
      audit({
        actorId: g.user.id,
        actorName: g.user.fullName,
        action: 'BOOKING_FAILED',
        entity: 'BOOKING',
        entityId: null,
        clientRequestId: crid,
        details: 'Payment declined: rolled back, hold released, no booking row',
      })
      saveLedger()
      return apiError(
        402,
        'PAYMENT_DECLINED',
        'Your bank declined the payment. Nothing was charged and your seats were released.',
      )
    }

    // 4) Commit: booking, items, tickets, seats SOLD, promo used_count + 1, audit row.
    const st = seatState(hold.eventId)
    if (st) {
      st.version++
      for (const it of hold.items)
        if (it.seatId) {
          st.reserved.delete(it.seatId)
          setSeat(st, it.seatId, 'sold')
        }
      syncEvent(st)
    }
    hold.status = 'CONVERTED'
    if (promo) promo.usedCount++
    const now = Date.now()
    const id = ledger.seq.booking++
    const booking: BookingRow = {
      id,
      ref: bookingRef(id),
      clientRequestId: crid,
      requestHash: hash,
      userId: g.user.id,
      eventId: hold.eventId,
      holdId: hold.id,
      status: 'CONFIRMED',
      attendee: body.attendee,
      items: hold.items,
      subtotal,
      discount,
      total: subtotal - discount,
      promoCode: promo?.code ?? null,
      createdAt: now,
      cancelledAt: null,
    }
    ledger.bookings.push(booking)
    for (const item of hold.items)
      for (let i = 0; i < item.qty; i++)
        ledger.tickets.push({
          id: ledger.seq.ticket++,
          code: ticketCode(),
          bookingId: id,
          eventId: hold.eventId,
          userId: g.user.id,
          item: { ...item, qty: 1 },
          status: 'VALID',
          holderName: body.attendee.fullName,
          issuedAt: now,
          usedAt: null,
        })
    audit({
      actorId: g.user.id,
      actorName: g.user.fullName,
      action: 'BOOKING_CONFIRMED',
      entity: 'BOOKING',
      entityId: String(id),
      clientRequestId: crid,
      details: `${booking.ref}: ${hold.items.reduce((n, i) => n + i.qty, 0)} ticket(s), total ${booking.total / 100} PKR`,
    })
    saveLedger()

    // The "timeout" test card: the booking is saved, but the answer never arrives in time.
    if (body.paymentToken === 'tok_timeout') await delay(TIMEOUT_DELAY_MS)
    return HttpResponse.json(bookingView(booking), { status: 201 })
  }),

  http.get('/api/me/bookings', async ({ request }) => {
    await latency()
    const g = buyer(request)
    if (g.error) return g.error
    const items = ledger.bookings
      .filter((b) => b.userId === g.user.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((b) => bookingView(b))
    return HttpResponse.json({ items })
  }),

  // sp_cancel_booking
  http.post('/api/bookings/:id/cancel', async ({ request, params }) => {
    await latency()
    const g = buyer(request)
    if (g.error) return g.error
    const b = ledger.bookings.find((x) => x.id === Number(params.id) && x.userId === g.user.id)
    if (!b) return apiError(404, 'NOT_FOUND', 'That booking does not exist.')
    const block = cancelBlock(b)
    if (block) return apiError(b.status === 'CANCELLED' ? 409 : 422, 'CANCEL_NOT_ALLOWED', block)
    const back = b.total - (b.refundedAmount ?? 0)
    b.status = 'CANCELLED'
    b.cancelledAt = Date.now()
    b.refundedAmount = b.total
    if (back > 0)
      ledger.refunds.push({
        id: ledger.seq.refund++,
        bookingId: b.id,
        eventId: b.eventId,
        amount: back,
        reason: 'Cancelled by the customer',
        byId: g.user.id,
        byName: g.user.fullName,
        createdAt: Date.now(),
      })
    for (const t of ledger.tickets) if (t.bookingId === b.id) t.status = 'CANCELLED'
    releaseBookingSeats(b)
    audit({
      actorId: g.user.id,
      actorName: g.user.fullName,
      action: 'BOOKING_CANCELLED',
      entity: 'BOOKING',
      entityId: String(b.id),
      clientRequestId: b.clientRequestId,
      details: `${b.ref}: seats released`,
    })
    saveLedger()
    return HttpResponse.json(bookingView(b))
  }),

  http.get('/api/me/tickets', async ({ request }) => {
    await latency()
    const g = buyer(request)
    if (g.error) return g.error
    const items = ledger.tickets
      .filter((t) => t.userId === g.user.id)
      .map(ticketView)
      .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt))
    return HttpResponse.json({ items })
  }),

  http.get('/api/tickets/:code', async ({ request, params }) => {
    await latency()
    const g = signedIn(request, ['CUSTOMER', 'STAFF', 'ADMIN'])
    if (g.error) return g.error
    const t = ledger.tickets.find((x) => x.code === String(params.code).toUpperCase())
    if (!t || (g.user.role === 'CUSTOMER' && t.userId !== g.user.id))
      return apiError(404, 'NOT_FOUND', 'That ticket does not exist.')
    return HttpResponse.json(ticketView(t))
  }),
]

// Dev hook: make every active hold run out soon, to demo the amber ring and expiry.
window.__frontrow = {
  ...window.__frontrow!,
  shortenHolds(seconds: number) {
    let n = 0
    for (const h of ledger.holds)
      if (h.status === 'ACTIVE') {
        h.holdUntil = Date.now() + seconds * 1000
        n++
      }
    saveLedger()
    return n
  },
}

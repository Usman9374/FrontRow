import { query, queryOne } from '../db/oracle.js'
import type { Category, Role, TierKey, VenueKind } from '../schemas/index.js'
import {
  emptyDetails,
  REFUND_CUTOFF_MS,
  REFUND_LABEL,
  type EventDetails,
  type RefundPolicy,
} from '../schemas/organizer.contract.js'
import { requireIsoUtc, toIsoUtc } from './dates.js'

export interface EventListingRow {
  EVENT_ID: number
  ORGANIZER_USER_ID: number
  VENUE_ID: number
  TITLE: string
  SUBTITLE: string
  CATEGORY: Category
  DESCRIPTION: string | null
  VENUE_NAME: string
  VENUE_KIND: VenueKind
  CITY: string
  STARTS_AT: Date
  ENDS_AT: Date
  SALE_START: Date
  SALE_END: Date
  MAX_PER_ORDER: number
  STATUS: 'DRAFT' | 'PENDING' | 'PUBLISHED' | 'CANCELLED' | 'COMPLETED'
  POSTER_HUE: number
  POSTER_URL: string | null
  REJECT_REASON: string | null
  SEAT_VERSION: number
  CREATED_AT: Date
  PRICE_FROM: number
  PRICE_TO: number
  CAPACITY: number
  SEATS_LEFT: number
  EVENT_TYPE?: EventDetails['eventType']
  AGE_LIMIT?: EventDetails['ageLimit']
  DOORS_AT?: Date | null
  REFUND_POLICY?: RefundPolicy
  FEE_MODE?: EventDetails['feeMode']
  EARLY_BIRD_END?: Date | null
  EARLY_BIRD_PCT?: number | null
  SALES_PAUSED?: 'Y' | 'N'
  CANCEL_REASON?: string | null
  ONLINE_URL?: string | null
  DETAILS_JSON?: string | null
  VENUE_ADDRESS?: string | null
  VENUE_FACILITIES?: string | null
  VENUE_GATES?: string | null
  VENUE_TRANSPORT?: string | null
}

/** Lineup, days and FAQs live in their own tables; loaded per batch of events. */
export interface EventExtras {
  lineup: EventDetails['lineup']
  sessions: EventDetails['sessions']
  faqs: EventDetails['faqs']
}

export async function loadEventExtras(eventIds: number[]): Promise<Map<number, EventExtras>> {
  const map = new Map<number, EventExtras>()
  if (eventIds.length === 0) return map
  const placeholders = eventIds.map((_, i) => `:id${i}`).join(',')
  const binds: Record<string, number> = {}
  eventIds.forEach((id, i) => {
    binds[`id${i}`] = id
  })
  const get = (id: number) => {
    let x = map.get(id)
    if (!x) {
      x = { lineup: [], sessions: [], faqs: [] }
      map.set(id, x)
    }
    return x
  }
  const [perf, sess, faqs] = await Promise.all([
    query<{ EVENT_ID: number; NAME: string; ROLE: string | null; HEADLINER: 'Y' | 'N' }>(
      `SELECT event_id, name, role, headliner FROM event_performers
        WHERE event_id IN (${placeholders}) ORDER BY event_id, position`,
      binds,
    ),
    query<{ EVENT_ID: number; LABEL: string; STARTS_AT: Date; ENDS_AT: Date }>(
      `SELECT event_id, label, starts_at, ends_at FROM event_sessions
        WHERE event_id IN (${placeholders}) ORDER BY event_id, starts_at`,
      binds,
    ),
    query<{ EVENT_ID: number; QUESTION: string; ANSWER: string }>(
      `SELECT event_id, question, answer FROM event_faqs
        WHERE event_id IN (${placeholders}) ORDER BY event_id, position`,
      binds,
    ),
  ])
  for (const r of perf)
    get(r.EVENT_ID).lineup.push({ name: r.NAME, role: r.ROLE ?? '', headliner: r.HEADLINER === 'Y' })
  for (const r of sess)
    get(r.EVENT_ID).sessions.push({
      label: r.LABEL,
      startsAt: requireIsoUtc(r.STARTS_AT),
      endsAt: requireIsoUtc(r.ENDS_AT),
    })
  for (const r of faqs) get(r.EVENT_ID).faqs.push({ q: r.QUESTION, a: r.ANSWER })
  return map
}

function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback
  try {
    return JSON.parse(s) as T
  } catch {
    return fallback
  }
}

/** The event's details object, from its columns, its JSON and its child tables. */
export function eventDetails(e: EventListingRow, extras?: EventExtras): EventDetails | null {
  if (!e.EVENT_TYPE) return null
  const json = parseJson<Partial<EventDetails>>(e.DETAILS_JSON, {})
  return {
    ...emptyDetails(),
    ...json,
    eventType: e.EVENT_TYPE,
    ageLimit: e.AGE_LIMIT ?? 'ALL',
    doorsAt: toIsoUtc(e.DOORS_AT ?? null),
    refundPolicy: e.REFUND_POLICY ?? '48H',
    feeMode: e.FEE_MODE ?? 'PASS',
    earlyBird:
      e.EARLY_BIRD_END && e.EARLY_BIRD_PCT
        ? { endsAt: requireIsoUtc(e.EARLY_BIRD_END), pct: e.EARLY_BIRD_PCT }
        : null,
    onlineUrl: e.ONLINE_URL ?? '',
    lineup: extras?.lineup ?? [],
    sessions: extras?.sessions ?? [],
    faqs: extras?.faqs ?? [],
  }
}

export function venueInfoOf(e: EventListingRow) {
  if (e.VENUE_FACILITIES === undefined) return null
  return {
    address: e.VENUE_ADDRESS ?? '',
    facilities: parseJson<string[]>(e.VENUE_FACILITIES, []),
    gates: e.VENUE_GATES ?? '',
    transport: e.VENUE_TRANSPORT ?? '',
  }
}

export interface TierRow {
  EVENT_ID: number
  TIER_KEY: TierKey
  NAME: string
  PRICE: number
  QTY_CAP: number | null
  PERKS: string | null
  VISIBILITY: 'PUBLIC' | 'HIDDEN'
}

export interface TierView {
  tierKey: TierKey
  name: string
  price: number
  cap: number | null
  perks: string
  visibility: 'PUBLIC' | 'HIDDEN'
}

export async function loadTiersByEventIds(eventIds: number[]): Promise<Map<number, TierView[]>> {
  const map = new Map<number, TierView[]>()
  if (eventIds.length === 0) return map
  const placeholders = eventIds.map((_, i) => `:id${i}`).join(',')
  const binds: Record<string, number> = {}
  eventIds.forEach((id, i) => {
    binds[`id${i}`] = id
  })
  const rows = await query<TierRow>(
    `SELECT event_id, tier_key, name, price, qty_cap, perks, visibility
       FROM ticket_tiers
      WHERE event_id IN (${placeholders})
      ORDER BY tier_id`,
    binds,
  )
  for (const r of rows) {
    const arr = map.get(r.EVENT_ID) ?? []
    arr.push({
      tierKey: r.TIER_KEY,
      name: r.NAME,
      price: r.PRICE,
      cap: r.QTY_CAP ?? null,
      perks: r.PERKS ?? '',
      visibility: r.VISIBILITY ?? 'PUBLIC',
    })
    map.set(r.EVENT_ID, arr)
  }
  return map
}

export function serializeEvent(e: EventListingRow, tiers: TierView[], extras?: EventExtras) {
  return {
    id: e.EVENT_ID,
    title: e.TITLE,
    subtitle: e.SUBTITLE,
    category: e.CATEGORY,
    city: e.CITY,
    venueId: e.VENUE_ID,
    venueName: e.VENUE_NAME,
    venueKind: e.VENUE_KIND,
    startsAt: requireIsoUtc(e.STARTS_AT),
    status: e.STATUS,
    posterHue: e.POSTER_HUE,
    tiers,
    priceFrom: e.PRICE_FROM,
    priceTo: e.PRICE_TO,
    seatsLeft: e.SEATS_LEFT,
    capacity: e.CAPACITY,
    posterUrl: e.POSTER_URL ?? null,
    description: e.DESCRIPTION ?? '',
    organizerId: e.ORGANIZER_USER_ID,
    details: eventDetails(e, extras),
    venueInfo: venueInfoOf(e),
    salesPaused: e.SALES_PAUSED === 'Y',
    cancelReason: e.CANCEL_REASON ?? null,
  }
}

export function serializeEventSummary(e: {
  EVENT_ID: number
  TITLE: string
  SUBTITLE: string
  CATEGORY: Category
  STARTS_AT: Date
  VENUE_NAME: string
  CITY: string
  POSTER_HUE: number
  POSTER_URL: string | null
  STATUS: 'DRAFT' | 'PENDING' | 'PUBLISHED' | 'CANCELLED' | 'COMPLETED'
}) {
  return {
    id: e.EVENT_ID,
    title: e.TITLE,
    subtitle: e.SUBTITLE,
    category: e.CATEGORY,
    startsAt: requireIsoUtc(e.STARTS_AT),
    venueName: e.VENUE_NAME,
    city: e.CITY,
    posterHue: e.POSTER_HUE,
    posterUrl: e.POSTER_URL ?? null,
    status: e.STATUS,
  }
}

export async function loadStudioEvents(rows: EventListingRow[]) {
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.EVENT_ID)
  const [tiersMap, extrasMap] = await Promise.all([loadTiersByEventIds(ids), loadEventExtras(ids)])

  const placeholders = ids.map((_, i) => `:eid${i}`).join(',')
  const binds: Record<string, number> = {}
  ids.forEach((id, i) => {
    binds[`eid${i}`] = id
  })

  const [orgRows, salesRows, checkInRows, refundRows] = await Promise.all([
    query<{ EVENT_ID: number; FULL_NAME: string }>(
      `SELECT e.event_id, NVL(o.org_name, u.full_name) AS full_name
         FROM events e
         JOIN users u ON u.user_id = e.organizer_user_id
         LEFT JOIN organizers o ON o.user_id = e.organizer_user_id
        WHERE e.event_id IN (${placeholders})`,
      binds,
    ),
    query<{ EVENT_ID: number; TICKETS_SOLD: number; COMPS: number; REVENUE: number }>(
      `SELECT b.event_id,
              NVL(SUM(CASE WHEN b.source = 'ONLINE' THEN bi.qty END), 0) AS tickets_sold,
              NVL(SUM(CASE WHEN b.source = 'COMP' THEN bi.qty END), 0) AS comps,
              NVL(SUM(ROUND(bi.qty * bi.unit_price * CASE WHEN b.subtotal > 0 THEN (b.total - b.refunded_amount) / b.subtotal ELSE 1 END)), 0) AS revenue
         FROM bookings b
         JOIN booking_items bi ON bi.booking_id = b.booking_id
        WHERE b.event_id IN (${placeholders})
          AND b.status = 'CONFIRMED'
        GROUP BY b.event_id`,
      binds,
    ),
    query<{ EVENT_ID: number; CHECKED_IN: number }>(
      `SELECT event_id, COUNT(*) AS checked_in
         FROM tickets
        WHERE event_id IN (${placeholders})
          AND status = 'USED'
        GROUP BY event_id`,
      binds,
    ),
    query<{ EVENT_ID: number; REFUNDED: number }>(
      `SELECT event_id, NVL(SUM(amount), 0) AS refunded
         FROM refunds
        WHERE event_id IN (${placeholders})
        GROUP BY event_id`,
      binds,
    ),
  ])
  const refundMap = new Map(refundRows.map((r) => [r.EVENT_ID, r.REFUNDED]))

  const orgMap = new Map(orgRows.map((r) => [r.EVENT_ID, r.FULL_NAME]))
  const salesMap = new Map(salesRows.map((r) => [r.EVENT_ID, r]))
  const ciMap = new Map(checkInRows.map((r) => [r.EVENT_ID, r.CHECKED_IN]))

  return rows.map((e) => {
    const base = serializeEvent(e, tiersMap.get(e.EVENT_ID) ?? [], extrasMap.get(e.EVENT_ID))
    const s = salesMap.get(e.EVENT_ID)
    const showSales = e.STATUS === 'PUBLISHED' || e.STATUS === 'COMPLETED' || e.STATUS === 'CANCELLED'
    return {
      ...base,
      description: e.DESCRIPTION ?? '',
      endsAt: requireIsoUtc(e.ENDS_AT),
      saleStart: requireIsoUtc(e.SALE_START),
      saleEnd: requireIsoUtc(e.SALE_END),
      maxPerOrder: e.MAX_PER_ORDER,
      rejectReason: e.REJECT_REASON ?? null,
      createdAt: requireIsoUtc(e.CREATED_AT),
      organizerId: e.ORGANIZER_USER_ID,
      organizerName: orgMap.get(e.EVENT_ID) ?? 'Unknown',
      ticketsSold: showSales ? (s?.TICKETS_SOLD ?? 0) : 0,
      revenue: showSales ? (s?.REVENUE ?? 0) : 0,
      checkedIn: showSales ? (ciMap.get(e.EVENT_ID) ?? 0) : 0,
      venueLocked: e.STATUS === 'PUBLISHED' || e.STATUS === 'COMPLETED',
      refunded: refundMap.get(e.EVENT_ID) ?? 0,
      comps: s?.COMPS ?? 0,
    }
  })
}

export async function loadHoldView(holdId: string) {
  const hold = await queryOne<{
    HOLD_ID: string
    REQUEST_ID: string
    EVENT_ID: number
    STATUS: 'ACTIVE' | 'RELEASED' | 'EXPIRED' | 'CONVERTED'
    HOLD_UNTIL: Date
    SUBTOTAL: number
    TITLE: string
    SUBTITLE: string
    CATEGORY: Category
    STARTS_AT: Date
    VENUE_NAME: string
    CITY: string
    POSTER_HUE: number
    POSTER_URL: string | null
    EV_STATUS: 'DRAFT' | 'PENDING' | 'PUBLISHED' | 'CANCELLED' | 'COMPLETED'
  }>(
    `SELECT h.hold_id, h.request_id, h.event_id, h.status, h.hold_until, h.subtotal,
            e.title, e.subtitle, e.category, e.starts_at, v.name AS venue_name,
            v.city, e.poster_hue, e.poster_url, e.status AS ev_status
       FROM holds h
       JOIN events e ON e.event_id = h.event_id
       JOIN venues v ON v.venue_id = e.venue_id
      WHERE h.hold_id = :holdId`,
    { holdId },
  )
  if (!hold) return null

  const items = await query<{
    SEAT_EXT_ID: string | null
    SEAT_LABEL: string | null
    ROW_LABEL: string | null
    ZONE_EXT_ID: string
    ZONE_NAME: string
    TIER_KEY: TierKey
    TIER_NAME: string
    QTY: number
    UNIT_PRICE: number
  }>(
    `SELECT s.ext_id AS seat_ext_id, s.seat_label, s.row_label,
            z.ext_id AS zone_ext_id, z.name AS zone_name,
            tt.tier_key, tt.name AS tier_name, hi.qty, hi.unit_price
       FROM hold_items hi
       JOIN zones z ON z.zone_id = hi.zone_id
       JOIN ticket_tiers tt ON tt.tier_id = hi.tier_id
       LEFT JOIN seats s ON s.seat_id = hi.seat_id
      WHERE hi.hold_id = :holdId
      ORDER BY hi.hold_item_id`,
    { holdId },
  )

  return {
    holdId: hold.HOLD_ID,
    requestId: hold.REQUEST_ID,
    eventId: hold.EVENT_ID,
    status: hold.STATUS,
    holdUntil: requireIsoUtc(hold.HOLD_UNTIL),
    serverNow: new Date().toISOString(),
    items: items.map((it) => ({
      seatId: it.SEAT_EXT_ID ?? null,
      seatLabel: it.SEAT_LABEL ?? null,
      row: it.ROW_LABEL ?? null,
      zoneId: it.ZONE_EXT_ID,
      zoneName: it.ZONE_NAME,
      tierKey: it.TIER_KEY,
      tierName: it.TIER_NAME,
      qty: it.QTY,
      unitPrice: it.UNIT_PRICE,
    })),
    subtotal: hold.SUBTOTAL,
    event: serializeEventSummary({
      EVENT_ID: hold.EVENT_ID,
      TITLE: hold.TITLE,
      SUBTITLE: hold.SUBTITLE,
      CATEGORY: hold.CATEGORY,
      STARTS_AT: hold.STARTS_AT,
      VENUE_NAME: hold.VENUE_NAME,
      CITY: hold.CITY,
      POSTER_HUE: hold.POSTER_HUE,
      POSTER_URL: hold.POSTER_URL,
      STATUS: hold.EV_STATUS,
    }),
  }
}

export interface TicketDbRow {
  TICKET_ID: number
  TICKET_CODE: string
  BOOKING_ID: number
  BOOKING_REF: string
  STATUS: 'VALID' | 'USED' | 'CANCELLED'
  SEAT_LABEL: string | null
  ROW_LABEL: string | null
  ZONE_NAME: string
  TIER_KEY: TierKey
  TIER_NAME: string
  UNIT_PRICE: number
  HOLDER_NAME: string
  ISSUED_AT: Date
  USED_AT: Date | null
  EVENT_ID: number
  TITLE: string
  SUBTITLE: string
  CATEGORY: Category
  STARTS_AT: Date
  VENUE_NAME: string
  CITY: string
  POSTER_HUE: number
  POSTER_URL: string | null
  EV_STATUS: 'DRAFT' | 'PENDING' | 'PUBLISHED' | 'CANCELLED' | 'COMPLETED'
}

export function serializeTicket(t: TicketDbRow) {
  return {
    id: t.TICKET_ID,
    code: t.TICKET_CODE,
    bookingId: t.BOOKING_ID,
    bookingRef: t.BOOKING_REF,
    status: t.STATUS,
    seatLabel: t.SEAT_LABEL ?? null,
    row: t.ROW_LABEL ?? null,
    zoneName: t.ZONE_NAME,
    tierKey: t.TIER_KEY,
    tierName: t.TIER_NAME,
    price: t.UNIT_PRICE,
    holderName: t.HOLDER_NAME,
    issuedAt: requireIsoUtc(t.ISSUED_AT),
    usedAt: toIsoUtc(t.USED_AT),
    qrPayload: `FRONTROW:1:${t.TICKET_CODE}:${t.EVENT_ID}`,
    event: serializeEventSummary({
      EVENT_ID: t.EVENT_ID,
      TITLE: t.TITLE,
      SUBTITLE: t.SUBTITLE,
      CATEGORY: t.CATEGORY,
      STARTS_AT: t.STARTS_AT,
      VENUE_NAME: t.VENUE_NAME,
      CITY: t.CITY,
      POSTER_HUE: t.POSTER_HUE,
      POSTER_URL: t.POSTER_URL,
      STATUS: t.EV_STATUS,
    }),
  }
}

export async function loadTicketById(ticketId: number) {
  const row = await queryOne<TicketDbRow>(
    `SELECT t.ticket_id, t.ticket_code, b.booking_id, b.ref AS booking_ref,
            t.status, s.seat_label, s.row_label, z.name AS zone_name,
            tt.tier_key, tt.name AS tier_name, bi.unit_price, t.holder_name,
            t.issued_at, t.used_at, t.event_id,
            e.title, e.subtitle, e.category, e.starts_at, v.name AS venue_name,
            v.city, e.poster_hue, e.poster_url, e.status AS ev_status
       FROM tickets t
       JOIN booking_items bi ON bi.item_id = t.item_id
       JOIN bookings b ON b.booking_id = bi.booking_id
       JOIN zones z ON z.zone_id = t.zone_id
       JOIN ticket_tiers tt ON tt.tier_id = bi.tier_id
       JOIN events e ON e.event_id = t.event_id
       JOIN venues v ON v.venue_id = e.venue_id
       LEFT JOIN seats s ON s.seat_id = t.seat_id
      WHERE t.ticket_id = :ticketId`,
    { ticketId },
  )
  return row ? serializeTicket(row) : null
}

export async function loadBookingView(bookingId: number, replayed = false) {
  const b = await queryOne<{
    BOOKING_ID: number
    REF: string
    CLIENT_REQUEST_ID: string
    STATUS: 'CONFIRMED' | 'CANCELLED' | 'REFUNDED'
    EVENT_ID: number
    SOURCE: 'ONLINE' | 'COMP'
    REFUNDED_AMOUNT: number
    REFUND_POLICY: RefundPolicy
    REFUND_REASON: string | null
    ATTENDEE_NAME: string
    ATTENDEE_EMAIL: string
    ATTENDEE_PHONE: string
    SUBTOTAL: number
    DISCOUNT: number
    TOTAL: number
    PROMO_CODE: string | null
    CREATED_AT: Date
    CANCELLED_AT: Date | null
    TITLE: string
    SUBTITLE: string
    CATEGORY: Category
    STARTS_AT: Date
    VENUE_NAME: string
    CITY: string
    POSTER_HUE: number
    POSTER_URL: string | null
    EV_STATUS: 'DRAFT' | 'PENDING' | 'PUBLISHED' | 'CANCELLED' | 'COMPLETED'
  }>(
    `SELECT b.booking_id, b.ref, b.client_request_id, b.status, b.event_id,
            b.source, b.refunded_amount, e.refund_policy,
            (SELECT r.reason FROM refunds r WHERE r.booking_id = b.booking_id
              ORDER BY r.created_at DESC FETCH FIRST 1 ROW ONLY) AS refund_reason,
            b.attendee_name, b.attendee_email, b.attendee_phone,
            b.subtotal, b.discount, b.total, p.code AS promo_code,
            b.created_at, b.cancelled_at,
            e.title, e.subtitle, e.category, e.starts_at, v.name AS venue_name,
            v.city, e.poster_hue, e.poster_url, e.status AS ev_status
       FROM bookings b
       JOIN events e ON e.event_id = b.event_id
       JOIN venues v ON v.venue_id = e.venue_id
       LEFT JOIN promo_codes p ON p.promo_id = b.promo_id
      WHERE b.booking_id = :bookingId`,
    { bookingId },
  )
  if (!b) return null

  const [itemRows, ticketRows] = await Promise.all([
    query<{
      SEAT_EXT_ID: string | null
      SEAT_LABEL: string | null
      ROW_LABEL: string | null
      ZONE_EXT_ID: string
      ZONE_NAME: string
      TIER_KEY: TierKey
      TIER_NAME: string
      QTY: number
      UNIT_PRICE: number
    }>(
      `SELECT s.ext_id AS seat_ext_id, s.seat_label, s.row_label,
              z.ext_id AS zone_ext_id, z.name AS zone_name,
              tt.tier_key, tt.name AS tier_name, bi.qty, bi.unit_price
         FROM booking_items bi
         JOIN zones z ON z.zone_id = bi.zone_id
         JOIN ticket_tiers tt ON tt.tier_id = bi.tier_id
         LEFT JOIN seats s ON s.seat_id = bi.seat_id
        WHERE bi.booking_id = :bookingId
        ORDER BY bi.item_id`,
      { bookingId },
    ),
    query<TicketDbRow>(
      `SELECT t.ticket_id, t.ticket_code, b.booking_id, b.ref AS booking_ref,
              t.status, s.seat_label, s.row_label, z.name AS zone_name,
              tt.tier_key, tt.name AS tier_name, bi.unit_price, t.holder_name,
              t.issued_at, t.used_at, t.event_id,
              e.title, e.subtitle, e.category, e.starts_at, v.name AS venue_name,
              v.city, e.poster_hue, e.poster_url, e.status AS ev_status
         FROM tickets t
         JOIN booking_items bi ON bi.item_id = t.item_id
         JOIN bookings b ON b.booking_id = bi.booking_id
         JOIN zones z ON z.zone_id = t.zone_id
         JOIN ticket_tiers tt ON tt.tier_id = bi.tier_id
         JOIN events e ON e.event_id = t.event_id
         JOIN venues v ON v.venue_id = e.venue_id
         LEFT JOIN seats s ON s.seat_id = t.seat_id
        WHERE b.booking_id = :bookingId
        ORDER BY t.ticket_id`,
      { bookingId },
    ),
  ])

  const tickets = ticketRows.map(serializeTicket)
  let cancelBlockedReason: string | null = null
  const cutoff = REFUND_CUTOFF_MS[b.REFUND_POLICY ?? '48H']
  if (b.STATUS === 'REFUNDED') {
    cancelBlockedReason = 'This booking was refunded by the organizer.'
  } else if (b.STATUS !== 'CONFIRMED') {
    cancelBlockedReason = 'This booking is already cancelled.'
  } else if (b.SOURCE === 'COMP') {
    cancelBlockedReason = 'Guest-list tickets can’t be cancelled here. Contact the organizer.'
  } else if (cutoff === null) {
    cancelBlockedReason = 'Tickets for this event are non-refundable.'
  } else if (new Date(b.STARTS_AT).getTime() - Date.now() < Math.max(cutoff, 1)) {
    cancelBlockedReason = `${REFUND_LABEL[b.REFUND_POLICY]}, so this booking can no longer be cancelled.`
  } else if (tickets.some((t) => t.status === 'USED')) {
    cancelBlockedReason = 'A ticket from this booking has already been scanned at the gate.'
  }

  return {
    id: b.BOOKING_ID,
    ref: b.REF,
    clientRequestId: b.CLIENT_REQUEST_ID,
    status: b.STATUS,
    eventId: b.EVENT_ID,
    event: serializeEventSummary({
      EVENT_ID: b.EVENT_ID,
      TITLE: b.TITLE,
      SUBTITLE: b.SUBTITLE,
      CATEGORY: b.CATEGORY,
      STARTS_AT: b.STARTS_AT,
      VENUE_NAME: b.VENUE_NAME,
      CITY: b.CITY,
      POSTER_HUE: b.POSTER_HUE,
      POSTER_URL: b.POSTER_URL,
      STATUS: b.EV_STATUS,
    }),
    attendee: {
      fullName: b.ATTENDEE_NAME,
      email: b.ATTENDEE_EMAIL,
      phone: b.ATTENDEE_PHONE,
    },
    items: itemRows.map((it) => ({
      seatId: it.SEAT_EXT_ID ?? null,
      seatLabel: it.SEAT_LABEL ?? null,
      row: it.ROW_LABEL ?? null,
      zoneId: it.ZONE_EXT_ID,
      zoneName: it.ZONE_NAME,
      tierKey: it.TIER_KEY,
      tierName: it.TIER_NAME,
      qty: it.QTY,
      unitPrice: it.UNIT_PRICE,
    })),
    subtotal: b.SUBTOTAL,
    discount: b.DISCOUNT,
    total: b.TOTAL,
    promoCode: b.PROMO_CODE ?? null,
    createdAt: requireIsoUtc(b.CREATED_AT),
    cancelledAt: toIsoUtc(b.CANCELLED_AT),
    canCancel: cancelBlockedReason === null,
    cancelBlockedReason,
    refundedAmount: b.REFUNDED_AMOUNT ?? 0,
    refundPolicy: b.REFUND_POLICY ?? '48H',
    refundReason: b.REFUND_REASON ?? null,
    source: b.SOURCE ?? 'ONLINE',
    tickets,
    replayed,
  }
}

export async function loadAdminUser(userId: number) {
  const row = await queryOne<{
    USER_ID: number
    FULL_NAME: string
    EMAIL: string
    ROLE_NAME: Role
    STATUS: 'ACTIVE' | 'DISABLED'
    ORG_NAME: string | null
    BOOKINGS: number
    EVENTS: number
  }>(
    `SELECT u.user_id, u.full_name, u.email, r.role_name, u.status,
            (SELECT o.org_name FROM organizers o WHERE o.user_id = u.user_id) AS org_name,
            (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.user_id) AS bookings,
            (SELECT COUNT(*) FROM events e WHERE e.organizer_user_id = u.user_id) AS events
       FROM users u
       JOIN roles r ON r.role_id = u.role_id
      WHERE u.user_id = :id`,
    { id: userId },
  )
  if (!row) return null
  return {
    id: row.USER_ID,
    fullName: row.FULL_NAME,
    email: row.EMAIL,
    role: row.ROLE_NAME,
    orgName: row.ORG_NAME ?? null,
    status: row.STATUS,
    bookings: row.BOOKINGS,
    events: row.EVENTS,
  }
}

// The organizer's side of bookings, on Oracle: profile, the per-event hub (refunds, cancel,
// pause, duplicate, promo codes, guest list, blocked seats, announcements, payout), the
// public organizer page and the customer inbox. Same contract as the frontend mock
// (frontend/src/mocks/handlers/organizer.ts).

import { Router, type Request } from 'express'
import oracledb from 'oracledb'
import { z } from 'zod'
import { query, queryOne, withConnection, withTx } from '../db/oracle.js'
import {
  AnnouncementBody,
  BlockBody,
  CancelEventBody,
  CompBody,
  OrganizerProfileBody,
  PromoBody,
  RefundBody,
  VenueInfo,
} from '../schemas/index.js'
import { requireAuth } from '../utils/auth.js'
import { requireIsoUtc, toIsoUtc } from '../utils/dates.js'
import { AppError, firstZodIssue } from '../utils/errors.js'
import {
  loadEventExtras,
  loadStudioEvents,
  loadTiersByEventIds,
  serializeEvent,
  type EventListingRow,
} from '../utils/serializers.js'
import { populateEventSeats } from '../utils/venueDb.js'

export const organizerRouter = Router()

const STUDIO = requireAuth(['ORGANIZER', 'ADMIN'], 'Organizer access required.')
const HOST = requireAuth(['ORGANIZER'], 'Organizer access required.')

function parse<T extends z.ZodType>(schema: T, raw: unknown): z.infer<T> {
  const r = schema.safeParse(raw ?? null)
  if (!r.success) {
    const i = firstZodIssue(r.error)
    throw new AppError(422, 'VALIDATION', i.message, i.field)
  }
  return r.data
}

const idParam = (v: unknown) => {
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) throw new AppError(404, 'NOT_FOUND', 'Not found.')
  return n
}

/** The event, if the caller may manage it. */
async function ownEvent(req: Request, id: number) {
  const e = await queryOne<{ EVENT_ID: number; ORGANIZER_USER_ID: number; STATUS: string }>(
    `SELECT event_id, organizer_user_id, status FROM events WHERE event_id = :id`,
    { id },
  )
  if (!e || (req.user!.role !== 'ADMIN' && e.ORGANIZER_USER_ID !== req.user!.id))
    throw new AppError(404, 'NOT_FOUND', 'That event does not exist.')
  return e
}

async function ownBooking(req: Request, id: number) {
  const b = await queryOne<{ BOOKING_ID: number; EVENT_ID: number; REF: string; EMAIL: string; NAME: string }>(
    `SELECT b.booking_id, b.event_id, b.ref, b.attendee_email AS email, b.attendee_name AS name
       FROM bookings b JOIN events e ON e.event_id = b.event_id
      WHERE b.booking_id = :id AND (e.organizer_user_id = :uid OR :role = 'ADMIN')`,
    { id, uid: req.user!.id, role: req.user!.role },
  )
  if (!b) throw new AppError(404, 'NOT_FOUND', 'That booking does not exist.')
  return b
}

async function studioEvent(id: number) {
  const row = await queryOne<EventListingRow>(`SELECT * FROM v_event_listing WHERE event_id = :id`, { id })
  const [view] = await loadStudioEvents([row!])
  return view
}

async function audit(req: Request, action: string, entity: string, entityId: string, details: string) {
  await withTx((conn) =>
    conn.execute(
      `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, details)
       VALUES (:aid, :aname, :act, :ent, :eid, :det)`,
      {
        aid: req.user!.id,
        aname: req.user!.fullName,
        act: action,
        ent: entity,
        eid: entityId,
        det: details.slice(0, 500),
      },
    ),
  )
}

// ── Views ───────────────────────────────────────────────────────────────────────────

async function profileView(userId: number) {
  const o = await queryOne<{
    USER_ID: number
    FULL_NAME: string
    EMAIL: string
    ORG_NAME: string | null
    ORG_TYPE: string | null
    PHONE: string | null
    CITY: string | null
    WEBSITE: string | null
    BIO: string | null
    OWNS_VENUE: 'Y' | 'N' | null
    LOGO_URL: string | null
    PAYOUT_BANK: string | null
    PAYOUT_TITLE: string | null
    PAYOUT_LAST4: string | null
    CREATED_AT: Date
    VENUES: number
    EVENTS: number
  }>(
    `SELECT u.user_id, u.full_name, u.email, o.org_name, o.org_type, o.phone, o.city, o.website,
            o.bio, o.owns_venue, o.logo_url, o.payout_bank, o.payout_title, o.payout_last4,
            NVL(o.created_at, u.created_at) AS created_at,
            (SELECT COUNT(*) FROM venues v WHERE v.owner_user_id = u.user_id) AS venues,
            (SELECT COUNT(*) FROM events e WHERE e.organizer_user_id = u.user_id) AS events
       FROM users u LEFT JOIN organizers o ON o.user_id = u.user_id
      WHERE u.user_id = :id`,
    { id: userId },
  )
  if (!o) throw new AppError(404, 'NOT_FOUND', 'That organizer does not exist.')
  const owns = o.OWNS_VENUE === 'Y'
  const payout = o.PAYOUT_BANK
    ? { bank: o.PAYOUT_BANK, accountTitle: o.PAYOUT_TITLE ?? '', last4: o.PAYOUT_LAST4 ?? '' }
    : null
  return {
    userId: o.USER_ID,
    fullName: o.FULL_NAME,
    email: o.EMAIL,
    orgName: o.ORG_NAME ?? o.FULL_NAME,
    orgType: o.ORG_TYPE ?? 'PROMOTER',
    phone: o.PHONE ?? '',
    city: o.CITY ?? '',
    website: o.WEBSITE ?? '',
    bio: o.BIO ?? '',
    ownsVenue: owns,
    logoUrl: o.LOGO_URL ?? null,
    payout,
    createdAt: requireIsoUtc(o.CREATED_AT),
    steps: {
      profile: Boolean(o.PHONE && o.CITY && o.BIO),
      venue: !owns || o.VENUES > 0,
      event: o.EVENTS > 0,
      payout: payout !== null,
    },
  }
}

async function payoutRows(where: string, binds: Record<string, unknown>) {
  const rows = await query<{
    EVENT_ID: number
    TITLE: string
    STARTS_AT: Date
    EVENT_STATUS: string
    TICKETS: number
    GROSS: number
    REFUNDS: number
    PLATFORM_FEE: number
    PROCESSING_FEE: number
    NET: number
    PAYOUT_STATUS: 'SCHEDULED' | 'PAID' | 'NONE'
    PAY_DATE: Date
  }>(`SELECT * FROM v_event_payouts WHERE ${where} ORDER BY starts_at DESC`, binds)
  return rows.map((r) => ({
    eventId: r.EVENT_ID,
    eventTitle: r.TITLE,
    startsAt: requireIsoUtc(r.STARTS_AT),
    eventStatus: r.EVENT_STATUS,
    status: r.PAYOUT_STATUS,
    tickets: r.TICKETS,
    gross: r.GROSS,
    refunds: r.REFUNDS,
    platformFee: r.PLATFORM_FEE,
    processingFee: r.PROCESSING_FEE,
    net: r.NET,
    payDate: r.PAYOUT_STATUS === 'NONE' ? null : requireIsoUtc(r.PAY_DATE),
  }))
}

const PROMO_SQL = `
  SELECT p.promo_id, p.code, p.event_id, p.kind, p.amount, p.usage_limit, p.used_count,
         p.valid_from, p.valid_to, p.active,
         NVL((SELECT SUM(b.discount) FROM bookings b WHERE b.promo_id = p.promo_id AND b.status = 'CONFIRMED'), 0) AS given
    FROM promo_codes p`

function promoView(p: {
  PROMO_ID: number
  CODE: string
  EVENT_ID: number | null
  KIND: 'PERCENT' | 'FIXED'
  AMOUNT: number
  USAGE_LIMIT: number
  USED_COUNT: number
  VALID_FROM: Date
  VALID_TO: Date
  ACTIVE: 'Y' | 'N'
  GIVEN: number
}) {
  return {
    id: p.PROMO_ID,
    code: p.CODE,
    eventId: p.EVENT_ID,
    kind: p.KIND,
    amount: p.AMOUNT,
    usageLimit: p.USAGE_LIMIT,
    usedCount: p.USED_COUNT,
    validFrom: requireIsoUtc(p.VALID_FROM),
    validTo: requireIsoUtc(p.VALID_TO),
    active: p.ACTIVE === 'Y',
    discountGiven: p.GIVEN,
  }
}
type PromoRow = Parameters<typeof promoView>[0]

const ANN_SQL = `
  SELECT a.announcement_id, a.event_id, e.title AS event_title, a.title, a.body,
         NVL(o.org_name, u.full_name) AS from_name, a.sent_to, a.created_at
    FROM announcements a
    JOIN events e ON e.event_id = a.event_id
    JOIN users u ON u.user_id = a.from_user_id
    LEFT JOIN organizers o ON o.user_id = e.organizer_user_id`

function annView(a: {
  ANNOUNCEMENT_ID: number
  EVENT_ID: number
  EVENT_TITLE: string
  TITLE: string
  BODY: string
  FROM_NAME: string
  SENT_TO: number
  CREATED_AT: Date
}) {
  return {
    id: a.ANNOUNCEMENT_ID,
    eventId: a.EVENT_ID,
    eventTitle: a.EVENT_TITLE,
    title: a.TITLE,
    body: a.BODY,
    fromName: a.FROM_NAME,
    sentTo: a.SENT_TO,
    createdAt: requireIsoUtc(a.CREATED_AT),
  }
}
type AnnRow = Parameters<typeof annView>[0]

async function managedBooking(id: number) {
  const b = await queryOne<{
    BOOKING_ID: number
    REF: string
    STATUS: 'CONFIRMED' | 'CANCELLED' | 'REFUNDED'
    SOURCE: 'ONLINE' | 'COMP'
    ATTENDEE_NAME: string
    ATTENDEE_EMAIL: string
    ATTENDEE_PHONE: string
    SUBTOTAL: number
    DISCOUNT: number
    TOTAL: number
    REFUNDED_AMOUNT: number
    PROMO_CODE: string | null
    CREATED_AT: Date
    CANCELLED_AT: Date | null
    NOTE: string | null
  }>(
    `SELECT b.booking_id, b.ref, b.status, b.source, b.attendee_name, b.attendee_email,
            b.attendee_phone, b.subtotal, b.discount, b.total, b.refunded_amount,
            p.code AS promo_code, b.created_at, b.cancelled_at, b.note
       FROM bookings b LEFT JOIN promo_codes p ON p.promo_id = b.promo_id
      WHERE b.booking_id = :id`,
    { id },
  )
  if (!b) throw new AppError(404, 'NOT_FOUND', 'That booking does not exist.')
  const [items, tickets, refunds] = await Promise.all([
    query<{
      SEAT_EXT_ID: string | null
      SEAT_LABEL: string | null
      ROW_LABEL: string | null
      ZONE_EXT_ID: string
      ZONE_NAME: string
      TIER_KEY: string
      TIER_NAME: string
      QTY: number
      UNIT_PRICE: number
    }>(
      `SELECT s.ext_id AS seat_ext_id, s.seat_label, s.row_label, z.ext_id AS zone_ext_id,
              z.name AS zone_name, tt.tier_key, tt.name AS tier_name, bi.qty, bi.unit_price
         FROM booking_items bi
         JOIN zones z ON z.zone_id = bi.zone_id
         JOIN ticket_tiers tt ON tt.tier_id = bi.tier_id
         LEFT JOIN seats s ON s.seat_id = bi.seat_id
        WHERE bi.booking_id = :id ORDER BY bi.item_id`,
      { id },
    ),
    query<{
      TICKET_CODE: string
      STATUS: 'VALID' | 'USED' | 'CANCELLED'
      SEAT_LABEL: string | null
      ROW_LABEL: string | null
      ZONE_NAME: string
      TIER_NAME: string
      USED_AT: Date | null
    }>(
      `SELECT t.ticket_code, t.status, s.seat_label, s.row_label, z.name AS zone_name,
              tt.name AS tier_name, t.used_at
         FROM tickets t
         JOIN booking_items bi ON bi.item_id = t.item_id
         JOIN zones z ON z.zone_id = t.zone_id
         JOIN ticket_tiers tt ON tt.tier_id = bi.tier_id
         LEFT JOIN seats s ON s.seat_id = t.seat_id
        WHERE bi.booking_id = :id ORDER BY t.ticket_id`,
      { id },
    ),
    query<{ REFUND_ID: number; AMOUNT: number; REASON: string; BY_NAME: string; CREATED_AT: Date }>(
      `SELECT r.refund_id, r.amount, r.reason, u.full_name AS by_name, r.created_at
         FROM refunds r JOIN users u ON u.user_id = r.actor_id
        WHERE r.booking_id = :id ORDER BY r.created_at`,
      { id },
    ),
  ])
  return {
    id: b.BOOKING_ID,
    ref: b.REF,
    status: b.STATUS,
    source: b.SOURCE,
    attendee: { fullName: b.ATTENDEE_NAME, email: b.ATTENDEE_EMAIL, phone: b.ATTENDEE_PHONE },
    items: items.map((it) => ({
      seatId: it.SEAT_EXT_ID,
      seatLabel: it.SEAT_LABEL,
      row: it.ROW_LABEL,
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
    refundedAmount: b.REFUNDED_AMOUNT,
    promoCode: b.PROMO_CODE,
    createdAt: requireIsoUtc(b.CREATED_AT),
    cancelledAt: toIsoUtc(b.CANCELLED_AT),
    note: b.NOTE,
    tickets: tickets.map((t) => ({
      code: t.TICKET_CODE,
      status: t.STATUS,
      seat: t.SEAT_LABEL
        ? `${t.ZONE_NAME} · Row ${t.ROW_LABEL} · Seat ${t.SEAT_LABEL}`
        : `${t.ZONE_NAME} (standing)`,
      tierName: t.TIER_NAME,
      usedAt: toIsoUtc(t.USED_AT),
    })),
    refunds: refunds.map((r) => ({
      id: r.REFUND_ID,
      amount: r.AMOUNT,
      reason: r.REASON,
      byName: r.BY_NAME,
      createdAt: requireIsoUtc(r.CREATED_AT),
    })),
  }
}

// ── Profile and public page ─────────────────────────────────────────────────────────

organizerRouter.get('/studio/profile', HOST, async (req, res, next) => {
  try {
    res.json(await profileView(req.user!.id))
  } catch (err) {
    next(err)
  }
})

organizerRouter.put('/studio/profile', HOST, async (req, res, next) => {
  try {
    const b = parse(OrganizerProfileBody, req.body)
    await withTx(async (conn) => {
      await conn.execute(
        `MERGE INTO organizers o
         USING (SELECT :uid AS user_id FROM dual) s ON (o.user_id = s.user_id)
         WHEN MATCHED THEN UPDATE SET
           org_name = :orgName, org_type = :orgType, phone = :phone, city = :city,
           website = :website, bio = :bio, owns_venue = :owns, logo_url = :logo,
           payout_bank = :bank, payout_title = :title, payout_last4 = :last4
         WHEN NOT MATCHED THEN INSERT
           (user_id, org_name, org_type, phone, city, website, bio, owns_venue, logo_url,
            payout_bank, payout_title, payout_last4)
           VALUES (:uid, :orgName, :orgType, :phone, :city, :website, :bio, :owns, :logo,
                   :bank, :title, :last4)`,
        {
          uid: req.user!.id,
          orgName: b.orgName,
          orgType: b.orgType,
          phone: b.phone,
          city: b.city,
          website: b.website || null,
          bio: b.bio || null,
          owns: b.ownsVenue ? 'Y' : 'N',
          logo: b.logoUrl,
          bank: b.payout?.bank ?? null,
          title: b.payout?.accountTitle ?? null,
          last4: b.payout?.last4 ?? null,
        },
      )
      await conn.execute(
        `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, details)
         VALUES (:uid, :name, 'ORGANIZER_UPDATED', 'ORGANIZER', TO_CHAR(:uid), :orgName)`,
        { uid: req.user!.id, name: req.user!.fullName, orgName: b.orgName },
      )
    })
    res.json(await profileView(req.user!.id))
  } catch (err) {
    next(err)
  }
})

organizerRouter.get('/organizers/:id', async (req, res, next) => {
  try {
    const id = idParam(req.params.id)
    const p = await profileView(id)
    const rows = await query<EventListingRow>(
      `SELECT * FROM v_event_listing
        WHERE organizer_user_id = :id AND status IN ('PUBLISHED', 'COMPLETED')
        ORDER BY starts_at`,
      { id },
    )
    const ids = rows.map((r) => r.EVENT_ID)
    const [tiers, extras, sold] = await Promise.all([
      loadTiersByEventIds(ids),
      loadEventExtras(ids),
      queryOne<{ N: number }>(
        `SELECT NVL(SUM(bi.qty), 0) AS n
           FROM bookings b JOIN booking_items bi ON bi.booking_id = b.booking_id
           JOIN events e ON e.event_id = b.event_id
          WHERE e.organizer_user_id = :id AND b.status = 'CONFIRMED' AND b.source = 'ONLINE'`,
        { id },
      ),
    ])
    const events = rows.map((r) => ({
      ...serializeEvent(r, tiers.get(r.EVENT_ID) ?? [], extras.get(r.EVENT_ID)),
      organizerName: p.orgName,
    }))
    res.json({
      id,
      orgName: p.orgName,
      orgType: p.orgType,
      city: p.city,
      bio: p.bio,
      website: p.website,
      logoUrl: p.logoUrl,
      since: p.createdAt,
      eventsHosted: rows.length,
      ticketsSold: sold?.N ?? 0,
      upcoming: events.filter((e) => e.status === 'PUBLISHED'),
      past: events.filter((e) => e.status === 'COMPLETED').reverse(),
    })
  } catch (err) {
    next(err)
  }
})

organizerRouter.put('/studio/venues/:id', STUDIO, async (req, res, next) => {
  try {
    const id = idParam(req.params.id)
    const b = parse(
      z.object({
        name: z.string().trim().min(3, 'Name the venue.').max(80),
        city: z.string().trim().min(2, 'Which city?').max(40),
        info: VenueInfo,
      }),
      req.body,
    )
    const n = await withTx(async (conn) => {
      const r = await conn.execute(
        `UPDATE venues
            SET name = :name, city = :city, address = :address, facilities = :fac,
                gates = :gates, transport = :transport
          WHERE venue_id = :id AND (owner_user_id = :uid OR :role = 'ADMIN')`,
        {
          id,
          uid: req.user!.id,
          role: req.user!.role,
          name: b.name,
          city: b.city,
          address: b.info.address || null,
          fac: JSON.stringify(b.info.facilities),
          gates: b.info.gates || null,
          transport: b.info.transport || null,
        },
      )
      return r.rowsAffected ?? 0
    })
    if (!n) throw new AppError(404, 'NOT_FOUND', 'That venue does not exist.')
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

// ── The event hub ───────────────────────────────────────────────────────────────────

organizerRouter.get('/studio/events/:id/overview', STUDIO, async (req, res, next) => {
  try {
    const id = idParam(req.params.id)
    await ownEvent(req, id)
    const [event, tiers, blocks, zones, payout, promos, anns] = await Promise.all([
      studioEvent(id),
      query<{
        TIER_KEY: string
        NAME: string
        PRICE: number
        QTY_CAP: number | null
        CAPACITY: number
        SOLD: number
        COMPS: number
        BLOCKED: number
        REVENUE: number
      }>(
        `SELECT tt.tier_key, tt.name, tt.price, tt.qty_cap,
                NVL((SELECT SUM(z.capacity) FROM zones z JOIN events e ON e.venue_id = z.venue_id
                      WHERE e.event_id = tt.event_id AND z.tier = tt.tier_key), 0) AS capacity,
                NVL((SELECT SUM(bi.qty) FROM booking_items bi JOIN bookings b ON b.booking_id = bi.booking_id
                      WHERE bi.tier_id = tt.tier_id AND b.status = 'CONFIRMED' AND b.source = 'ONLINE'), 0) AS sold,
                NVL((SELECT SUM(bi.qty) FROM booking_items bi JOIN bookings b ON b.booking_id = bi.booking_id
                      WHERE bi.tier_id = tt.tier_id AND b.status = 'CONFIRMED' AND b.source = 'COMP'), 0) AS comps,
                (SELECT COUNT(*) FROM event_seats es WHERE es.tier_id = tt.tier_id AND es.status = 'blocked') AS blocked,
                NVL((SELECT SUM(ROUND(bi.qty * bi.unit_price * CASE WHEN b.subtotal > 0 THEN (b.total - b.refunded_amount) / b.subtotal ELSE 1 END))
                       FROM booking_items bi JOIN bookings b ON b.booking_id = bi.booking_id
                      WHERE bi.tier_id = tt.tier_id AND b.status = 'CONFIRMED'), 0) AS revenue
           FROM ticket_tiers tt WHERE tt.event_id = :id ORDER BY tt.tier_id`,
        { id },
      ),
      query<{ BLOCK_ID: number; LABEL: string; ZONE_EXT_ID: string; ZONE_NAME: string; SEATS: number; CREATED_AT: Date }>(
        `SELECT sb.block_id, sb.label, z.ext_id AS zone_ext_id, z.name AS zone_name,
                (SELECT COUNT(*) FROM event_seats es WHERE es.block_id = sb.block_id) AS seats, sb.created_at
           FROM seat_blocks sb JOIN zones z ON z.zone_id = sb.zone_id
          WHERE sb.event_id = :id ORDER BY sb.created_at`,
        { id },
      ),
      query<{ EXT_ID: string; NAME: string; TIER: string; IS_STANDING: 'Y' | 'N'; FREE: number }>(
        `SELECT z.ext_id, z.name, z.tier, z.is_standing,
                CASE WHEN z.is_standing = 'Y' THEN
                  z.capacity - NVL((SELECT SUM(bi.qty) FROM booking_items bi JOIN bookings b ON b.booking_id = bi.booking_id
                                     WHERE bi.zone_id = z.zone_id AND b.event_id = e.event_id AND b.status = 'CONFIRMED'), 0)
                ELSE
                  (SELECT COUNT(*) FROM event_seats es JOIN seats s ON s.seat_id = es.seat_id
                    WHERE es.event_id = e.event_id AND s.zone_id = z.zone_id AND es.status = 'available')
                END AS free
           FROM events e JOIN zones z ON z.venue_id = e.venue_id
          WHERE e.event_id = :id AND (z.is_standing = 'Y' OR EXISTS (SELECT 1 FROM seats s WHERE s.zone_id = z.zone_id))
          ORDER BY z.zone_id`,
        { id },
      ),
      payoutRows('event_id = :id', { id }),
      query<PromoRow>(`${PROMO_SQL} WHERE p.event_id = :id ORDER BY p.promo_id`, { id }),
      query<AnnRow>(`${ANN_SQL} WHERE a.event_id = :id ORDER BY a.created_at DESC`, { id }),
    ])
    const blankPayout = {
      eventId: id,
      eventTitle: event.title,
      startsAt: event.startsAt,
      eventStatus: event.status,
      status: 'NONE' as const,
      tickets: 0,
      gross: 0,
      refunds: 0,
      platformFee: 0,
      processingFee: 0,
      net: 0,
      payDate: null,
    }
    res.json({
      event,
      tiers: tiers.map((t) => ({
        tierKey: t.TIER_KEY,
        name: t.NAME,
        price: t.PRICE,
        cap: t.QTY_CAP,
        capacity: t.CAPACITY,
        sold: t.SOLD,
        comps: t.COMPS,
        blocked: t.BLOCKED,
        revenue: t.REVENUE,
      })),
      blocks: blocks.map((b) => ({
        id: b.BLOCK_ID,
        label: b.LABEL,
        zoneId: b.ZONE_EXT_ID,
        zoneName: b.ZONE_NAME,
        seats: b.SEATS,
        createdAt: requireIsoUtc(b.CREATED_AT),
      })),
      zones: zones.map((z) => ({
        id: z.EXT_ID,
        name: z.NAME,
        tierKey: z.TIER,
        standing: z.IS_STANDING === 'Y',
        free: Math.max(0, z.FREE),
      })),
      payout: payout[0] ?? blankPayout,
      promos: promos.map(promoView),
      announcements: anns.map(annView),
    })
  } catch (err) {
    next(err)
  }
})

organizerRouter.get('/studio/bookings/:id', STUDIO, async (req, res, next) => {
  try {
    const b = await ownBooking(req, idParam(req.params.id))
    res.json(await managedBooking(b.BOOKING_ID))
  } catch (err) {
    next(err)
  }
})

// sp_refund_booking
organizerRouter.post('/studio/bookings/:id/refund', STUDIO, async (req, res, next) => {
  try {
    const b = await ownBooking(req, idParam(req.params.id))
    const body = parse(RefundBody, req.body)
    await withConnection((conn) =>
      conn.execute(
        `BEGIN sp_refund_booking(:bid, :amount, :reason, :actor, :full, 1); END;`,
        {
          bid: b.BOOKING_ID,
          amount: body.amount,
          reason: body.reason,
          actor: req.user!.id,
          full: body.full ? 1 : 0,
        },
      ),
    )
    res.json(await managedBooking(b.BOOKING_ID))
  } catch (err) {
    next(err)
  }
})

organizerRouter.post('/studio/bookings/:id/resend', STUDIO, async (req, res, next) => {
  try {
    const b = await ownBooking(req, idParam(req.params.id))
    await audit(req, 'TICKETS_RESENT', 'BOOKING', b.REF, `to ${b.EMAIL}`)
    res.json({ ok: true, sentTo: b.EMAIL })
  } catch (err) {
    next(err)
  }
})

organizerRouter.post('/studio/bookings/:id/check-in', STUDIO, async (req, res, next) => {
  try {
    const b = await ownBooking(req, idParam(req.params.id))
    await withTx(async (conn) => {
      const r = await conn.execute(
        `UPDATE tickets SET status = 'USED', used_at = SYSTIMESTAMP
          WHERE status = 'VALID'
            AND item_id IN (SELECT bi.item_id FROM booking_items bi JOIN bookings bk ON bk.booking_id = bi.booking_id
                             WHERE bk.booking_id = :bid AND bk.status = 'CONFIRMED')`,
        { bid: b.BOOKING_ID },
      )
      if (!r.rowsAffected) throw new AppError(409, 'BAD_STATUS', 'Nothing left to check in on this booking.')
      await conn.execute(
        `INSERT INTO check_ins (ticket_id, ticket_code, event_id, staff_id, result, reason)
         SELECT t.ticket_id, t.ticket_code, t.event_id, :uid, 'ACCEPTED', 'Checked in by the organizer'
           FROM tickets t JOIN booking_items bi ON bi.item_id = t.item_id
          WHERE bi.booking_id = :bid AND t.used_at > SYSTIMESTAMP - INTERVAL '5' SECOND`,
        { bid: b.BOOKING_ID, uid: req.user!.id },
      )
      await conn.execute(
        `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, details)
         VALUES (:uid, :name, 'MANUAL_CHECK_IN', 'BOOKING', :ref, :who)`,
        { uid: req.user!.id, name: req.user!.fullName, ref: b.REF, who: b.NAME },
      )
    })
    res.json(await managedBooking(b.BOOKING_ID))
  } catch (err) {
    next(err)
  }
})

organizerRouter.post('/studio/events/:id/pause', STUDIO, async (req, res, next) => {
  try {
    const id = idParam(req.params.id)
    const e = await ownEvent(req, id)
    const { paused } = parse(z.object({ paused: z.boolean() }), req.body)
    if (e.STATUS !== 'PUBLISHED') throw new AppError(409, 'BAD_STATUS', 'Only events on sale can be paused.')
    await withTx((conn) =>
      conn.execute(`UPDATE events SET sales_paused = :p WHERE event_id = :id`, {
        p: paused ? 'Y' : 'N',
        id,
      }),
    )
    await audit(req, paused ? 'SALES_PAUSED' : 'SALES_RESUMED', 'EVENT', String(id), `event #${id}`)
    res.json(await studioEvent(id))
  } catch (err) {
    next(err)
  }
})

// sp_cancel_event
organizerRouter.post('/studio/events/:id/cancel', STUDIO, async (req, res, next) => {
  try {
    const id = idParam(req.params.id)
    await ownEvent(req, id)
    const { reason } = parse(CancelEventBody, req.body)
    await withConnection((conn) =>
      conn.execute(`BEGIN sp_cancel_event(:id, :reason, :actor, :n, :amt); END;`, {
        id,
        reason,
        actor: req.user!.id,
        n: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        amt: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
      }),
    )
    res.json(await studioEvent(id))
  } catch (err) {
    next(err)
  }
})

// A new draft with the same details, four weeks later (or a month after today if it's past).
organizerRouter.post('/studio/events/:id/duplicate', STUDIO, async (req, res, next) => {
  try {
    const id = idParam(req.params.id)
    await ownEvent(req, id)
    const newId = await withTx(async (conn) => {
      const shift = await conn.execute<{ DAYS: number; VENUE_ID: number; TITLE: string }>(
        `SELECT CASE WHEN starts_at < SYSTIMESTAMP
                     THEN CEIL(CAST(SYSTIMESTAMP AS DATE) - CAST(starts_at AS DATE)) + 30 ELSE 28 END AS days,
                venue_id, title
           FROM events WHERE event_id = :id`,
        { id },
      )
      const { DAYS: days, VENUE_ID: venueId, TITLE: title } = shift.rows![0]
      const ins = await conn.execute<{ nid: number[] }>(
        `INSERT INTO events (
           organizer_user_id, venue_id, title, subtitle, category, description, starts_at, ends_at,
           sale_start, sale_end, max_per_order, status, poster_hue, poster_url, event_type, age_limit,
           doors_at, refund_policy, fee_mode, online_url, details_json)
         SELECT organizer_user_id, venue_id, SUBSTR(title || ' (copy)', 1, 120), subtitle, category,
                description, starts_at + NUMTODSINTERVAL(:d, 'DAY'), ends_at + NUMTODSINTERVAL(:d, 'DAY'),
                SYSTIMESTAMP, sale_end + NUMTODSINTERVAL(:d, 'DAY'), max_per_order, 'DRAFT', poster_hue,
                poster_url, event_type, age_limit, doors_at + NUMTODSINTERVAL(:d, 'DAY'), refund_policy,
                fee_mode, online_url, details_json
           FROM events WHERE event_id = :id
         RETURNING event_id INTO :nid`,
        { id, d: days, nid: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } },
      )
      const nid = ins.outBinds!.nid[0]
      await conn.execute(
        `INSERT INTO ticket_tiers (event_id, tier_key, name, price, qty_cap, perks, visibility)
         SELECT :nid, tier_key, name, price, qty_cap, perks, visibility FROM ticket_tiers WHERE event_id = :id`,
        { id, nid },
      )
      await conn.execute(
        `INSERT INTO event_performers (event_id, position, name, role, headliner)
         SELECT :nid, position, name, role, headliner FROM event_performers WHERE event_id = :id`,
        { id, nid },
      )
      await conn.execute(
        `INSERT INTO event_faqs (event_id, position, question, answer)
         SELECT :nid, position, question, answer FROM event_faqs WHERE event_id = :id`,
        { id, nid },
      )
      await conn.execute(
        `INSERT INTO event_sessions (event_id, label, starts_at, ends_at)
         SELECT :nid, label, starts_at + NUMTODSINTERVAL(:d, 'DAY'), ends_at + NUMTODSINTERVAL(:d, 'DAY')
           FROM event_sessions WHERE event_id = :id`,
        { id, nid, d: days },
      )
      await populateEventSeats(conn, nid, venueId)
      await conn.execute(
        `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, details)
         VALUES (:uid, :name, 'EVENT_DUPLICATED', 'EVENT', TO_CHAR(:nid), :det)`,
        { uid: req.user!.id, name: req.user!.fullName, nid, det: `${title}: from #${id}` },
      )
      return nid
    })
    res.status(201).json(await studioEvent(newId))
  } catch (err) {
    next(err)
  }
})

// ── Promo codes ─────────────────────────────────────────────────────────────────────

organizerRouter.post('/studio/events/:id/promos', STUDIO, async (req, res, next) => {
  try {
    const id = idParam(req.params.id)
    await ownEvent(req, id)
    const b = parse(PromoBody, req.body)
    const clash = await queryOne(`SELECT 1 FROM promo_codes WHERE UPPER(code) = :code`, { code: b.code })
    if (clash) throw new AppError(409, 'CODE_TAKEN', 'That code is already in use. Pick another.', 'code')
    const pid = await withTx(async (conn) => {
      const r = await conn.execute<{ pid: number[] }>(
        `INSERT INTO promo_codes (event_id, code, kind, amount, usage_limit, used_count, valid_from, valid_to, active, created_by)
         VALUES (:id, :code, :kind, :amount, :lim, 0, :vf, :vt, 'Y', :uid)
         RETURNING promo_id INTO :pid`,
        {
          id,
          code: b.code,
          kind: b.kind,
          amount: b.amount,
          lim: b.usageLimit,
          vf: new Date(b.validFrom),
          vt: new Date(b.validTo),
          uid: req.user!.id,
          pid: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        },
      )
      return r.outBinds!.pid[0]
    })
    await audit(req, 'PROMO_CREATED', 'PROMO', b.code, `event #${id}`)
    const row = await queryOne<PromoRow>(`${PROMO_SQL} WHERE p.promo_id = :pid`, { pid })
    res.status(201).json(promoView(row!))
  } catch (err) {
    next(err)
  }
})

organizerRouter.patch('/studio/promos/:id', STUDIO, async (req, res, next) => {
  try {
    const pid = idParam(req.params.id)
    const { active } = parse(z.object({ active: z.boolean() }), req.body)
    const n = await withTx(async (conn) => {
      const r = await conn.execute(
        `UPDATE promo_codes p SET active = :a
          WHERE p.promo_id = :pid
            AND EXISTS (SELECT 1 FROM events e WHERE e.event_id = p.event_id
                         AND (e.organizer_user_id = :uid OR :role = 'ADMIN'))`,
        { a: active ? 'Y' : 'N', pid, uid: req.user!.id, role: req.user!.role },
      )
      return r.rowsAffected ?? 0
    })
    if (!n) throw new AppError(404, 'NOT_FOUND', 'That promo code does not exist.')
    const row = await queryOne<PromoRow>(`${PROMO_SQL} WHERE p.promo_id = :pid`, { pid })
    res.json(promoView(row!))
  } catch (err) {
    next(err)
  }
})

// ── Guest list and blocked seats ────────────────────────────────────────────────────

// sp_issue_comp
organizerRouter.post('/studio/events/:id/comps', STUDIO, async (req, res, next) => {
  try {
    const id = idParam(req.params.id)
    const e = await ownEvent(req, id)
    if (e.STATUS !== 'PUBLISHED')
      throw new AppError(409, 'BAD_STATUS', 'Guest tickets can only be added to events on sale.')
    const b = parse(CompBody, req.body)
    const bid = await withConnection(async (conn) => {
      const r = await conn.execute<{ bid: number }>(
        `BEGIN sp_issue_comp(:id, :tier, :qty, :name, :email, :note, :actor, :bid); END;`,
        {
          id,
          tier: b.tierKey,
          qty: b.qty,
          name: b.name,
          email: b.email,
          note: b.note || null,
          actor: req.user!.id,
          bid: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        },
      )
      return (r.outBinds as { bid: number }).bid
    })
    res.status(201).json(await managedBooking(bid))
  } catch (err) {
    next(err)
  }
})

organizerRouter.post('/studio/events/:id/blocks', STUDIO, async (req, res, next) => {
  try {
    const id = idParam(req.params.id)
    await ownEvent(req, id)
    const b = parse(BlockBody, req.body)
    await withTx(async (conn) => {
      const z = await conn.execute<{ ZONE_ID: number }>(
        `SELECT z.zone_id FROM zones z JOIN events e ON e.venue_id = z.venue_id
          WHERE e.event_id = :id AND z.ext_id = :zone AND z.is_standing = 'N'`,
        { id, zone: b.zoneId },
      )
      const zoneId = z.rows?.[0]?.ZONE_ID
      if (!zoneId) throw new AppError(422, 'VALIDATION', 'Pick a seated section to block.', 'zoneId')
      const ins = await conn.execute<{ bid: number[] }>(
        `INSERT INTO seat_blocks (event_id, zone_id, label, created_by) VALUES (:id, :zid, :label, :uid)
         RETURNING block_id INTO :bid`,
        { id, zid: zoneId, label: b.label, uid: req.user!.id, bid: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } },
      )
      const blockId = ins.outBinds!.bid[0]
      const ver = await conn.execute<{ v: number[] }>(
        `UPDATE events SET seat_version = seat_version + 1 WHERE event_id = :id RETURNING seat_version INTO :v`,
        { id, v: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } },
      )
      const v = ver.outBinds!.v[0]
      // The back rows first: furthest from the front, where cameras and desks usually go.
      const upd = await conn.execute(
        `UPDATE event_seats SET status = 'blocked', block_id = :blockId, version = :v
          WHERE event_id = :id AND status = 'available'
            AND seat_id IN (SELECT seat_id FROM (
                  SELECT s.seat_id FROM seats s JOIN event_seats es ON es.seat_id = s.seat_id AND es.event_id = :id
                   WHERE s.zone_id = :zid AND es.status = 'available'
                   ORDER BY s.seat_id DESC) WHERE ROWNUM <= :n)`,
        { blockId, v, id, zid: zoneId, n: b.count },
      )
      if ((upd.rowsAffected ?? 0) < b.count)
        throw new AppError(409, 'SEAT_TAKEN', 'Not that many free seats left there.', 'count')
      await conn.execute(
        `INSERT INTO seat_changes (event_id, version, seat_ext_id, status)
         SELECT :id, :v, s.ext_id, 'blocked' FROM event_seats es JOIN seats s ON s.seat_id = es.seat_id
          WHERE es.block_id = :blockId`,
        { id, v, blockId },
      )
      await conn.execute(
        `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, details)
         VALUES (:uid, :name, 'SEATS_BLOCKED', 'EVENT', TO_CHAR(:id), :det)`,
        { uid: req.user!.id, name: req.user!.fullName, id, det: `${b.count} seats: ${b.label}` },
      )
    })
    res.status(201).json({ ok: true })
  } catch (err) {
    next(err)
  }
})

organizerRouter.delete('/studio/blocks/:id', STUDIO, async (req, res, next) => {
  try {
    const blockId = idParam(req.params.id)
    const blk = await queryOne<{ EVENT_ID: number }>(`SELECT event_id FROM seat_blocks WHERE block_id = :b`, {
      b: blockId,
    })
    if (!blk) throw new AppError(404, 'NOT_FOUND', 'Those seats are not blocked.')
    await ownEvent(req, blk.EVENT_ID)
    await withTx(async (conn) => {
      const ver = await conn.execute<{ v: number[] }>(
        `UPDATE events SET seat_version = seat_version + 1 WHERE event_id = :id RETURNING seat_version INTO :v`,
        { id: blk.EVENT_ID, v: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } },
      )
      const v = ver.outBinds!.v[0]
      await conn.execute(
        `INSERT INTO seat_changes (event_id, version, seat_ext_id, status)
         SELECT :id, :v, s.ext_id, 'available' FROM event_seats es JOIN seats s ON s.seat_id = es.seat_id
          WHERE es.block_id = :b AND es.status = 'blocked'`,
        { id: blk.EVENT_ID, v, b: blockId },
      )
      await conn.execute(
        `UPDATE event_seats SET status = 'available', block_id = NULL, version = :v
          WHERE block_id = :b AND status = 'blocked'`,
        { v, b: blockId },
      )
      await conn.execute(`DELETE FROM seat_blocks WHERE block_id = :b`, { b: blockId })
    })
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

// ── Announcements, payouts, inbox ───────────────────────────────────────────────────

organizerRouter.post('/studio/events/:id/announcements', STUDIO, async (req, res, next) => {
  try {
    const id = idParam(req.params.id)
    const e = await ownEvent(req, id)
    const b = parse(AnnouncementBody, req.body)
    const aid = await withTx(async (conn) => {
      const r = await conn.execute<{ aid: number[] }>(
        `INSERT INTO announcements (event_id, from_user_id, title, body, sent_to)
         VALUES (:id, :from, :title, :body,
                 (SELECT COUNT(DISTINCT user_id) FROM bookings
                   WHERE event_id = :id AND status = 'CONFIRMED' AND source = 'ONLINE'))
         RETURNING announcement_id INTO :aid`,
        {
          id,
          from: e.ORGANIZER_USER_ID,
          title: b.title,
          body: b.body,
          aid: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        },
      )
      return r.outBinds!.aid[0]
    })
    await audit(req, 'ANNOUNCEMENT_SENT', 'EVENT', String(id), b.title)
    const row = await queryOne<AnnRow>(`${ANN_SQL} WHERE a.announcement_id = :aid`, { aid })
    res.status(201).json(annView(row!))
  } catch (err) {
    next(err)
  }
})

organizerRouter.get('/studio/payouts', STUDIO, async (req, res, next) => {
  try {
    const admin = req.user!.role === 'ADMIN'
    const items = await payoutRows(admin ? '1 = 1' : 'organizer_user_id = :uid', admin ? {} : { uid: req.user!.id })
    const sum = (f: (p: (typeof items)[number]) => number) => items.reduce((n, p) => n + f(p), 0)
    const acct = admin
      ? null
      : await queryOne<{ PAYOUT_BANK: string | null; PAYOUT_TITLE: string | null; PAYOUT_LAST4: string | null }>(
          `SELECT payout_bank, payout_title, payout_last4 FROM organizers WHERE user_id = :uid`,
          { uid: req.user!.id },
        )
    res.json({
      items,
      totals: {
        gross: sum((p) => p.gross),
        net: sum((p) => p.net),
        paid: sum((p) => (p.status === 'PAID' ? p.net : 0)),
        scheduled: sum((p) => (p.status === 'SCHEDULED' ? p.net : 0)),
      },
      account: acct?.PAYOUT_BANK
        ? { bank: acct.PAYOUT_BANK, accountTitle: acct.PAYOUT_TITLE ?? '', last4: acct.PAYOUT_LAST4 ?? '' }
        : null,
    })
  } catch (err) {
    next(err)
  }
})

organizerRouter.get('/me/inbox', requireAuth(undefined, 'Log in first.'), async (req, res, next) => {
  try {
    const rows = await query<AnnRow>(
      `${ANN_SQL}
        WHERE a.event_id IN (SELECT event_id FROM bookings WHERE user_id = :uid)
        ORDER BY a.created_at DESC`,
      { uid: req.user!.id },
    )
    res.json({ items: rows.map(annView) })
  } catch (err) {
    next(err)
  }
})

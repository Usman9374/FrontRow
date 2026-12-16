import { Router } from 'express'
import oracledb from 'oracledb'
import { query, queryOne, withTx } from '../db/oracle.js'
import { EventFormBody, type TierKey } from '../schemas/index.js'
import { requireAuth } from '../utils/auth.js'
import { addKarachiDays, karachiDayBounds, karachiDayKey, requireIsoUtc } from '../utils/dates.js'
import { AppError, firstZodIssue, sendError } from '../utils/errors.js'
import { saveEventDetails } from '../utils/eventDetails.js'
import { getVenueLayout } from '../utils/layoutCache.js'
import { loadStudioEvents, type EventListingRow } from '../utils/serializers.js'
import { persistVenueLayout, populateEventSeats } from '../utils/venueDb.js'
import { clampParams } from '../venue/fields.js'
import { generateLayout, layoutStats } from '../venue/generators/index.js'
import { TIER_ORDER, type VenueKind } from '../venue/types.js'

const REPORT_SQL = {
  'running-total': `SELECT event_id, booking_day, SUM(total) AS revenue,
       SUM(SUM(total)) OVER (PARTITION BY event_id ORDER BY booking_day) AS running_revenue
  FROM v_daily_sales GROUP BY event_id, booking_day;`,
  'moving-avg': `SELECT day, tickets,
       AVG(tickets) OVER (ORDER BY day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS moving_avg_7
  FROM v_daily_tickets;`,
  'tier-rank': `SELECT event_id, tier_key, SUM(qty * unit_price) AS tier_revenue,
       RANK() OVER (PARTITION BY event_id ORDER BY SUM(qty * unit_price) DESC) AS rnk
  FROM booking_items JOIN ticket_tiers USING (tier_id) GROUP BY event_id, tier_key;`,
  trend: `SELECT event_id, day, tickets,
       LAG(tickets) OVER (PARTITION BY event_id ORDER BY day) AS prev_tickets,
       tickets - LAG(tickets) OVER (PARTITION BY event_id ORDER BY day) AS delta
  FROM v_daily_tickets_by_event;`,
} as const

type ReportType = keyof typeof REPORT_SQL

const STUDIO_ROLES = ['ORGANIZER', 'ADMIN'] as const

const pctChange = (nowVal: number, prevVal: number) =>
  prevVal === 0 ? null : Math.round(((nowVal - prevVal) / prevVal) * 1000) / 10

export const studioRouter = Router()

studioRouter.get(
  '/studio/stats',
  requireAuth([...STUDIO_ROLES], 'Organizer access required.'),
  async (req, res, next) => {
    try {
      const days = Math.min(90, Math.max(7, Number(req.query.days ?? 30) || 30))
      const isAdmin = req.user!.role === 'ADMIN'
      const todayKey = karachiDayKey()
      const prevStartKey = addKarachiDays(todayKey, -(days * 2 - 1))
      const curStartKey = addKarachiDays(todayKey, -(days - 1))
      const { start: prevStart } = karachiDayBounds(prevStartKey)
      const { start: curStart } = karachiDayBounds(curStartKey)
      const now = new Date()

      const ownerFilter = isAdmin ? '1=1' : 'e.organizer_user_id = :ownerId'
      const ownerBinds = isAdmin ? {} : { ownerId: req.user!.id }

      const [dailyRows, capRow, soldPublishedRow, soldRecentPublishedRow, checkInCounts, upcomingRows] =
        await Promise.all([
          query<{ DAY: string; TICKETS: number; REVENUE: number }>(
            `SELECT TO_CHAR(CAST(b.created_at AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD') AS day,
                    NVL(SUM(bi.qty), 0) AS tickets,
                    NVL(SUM(ROUND(bi.qty * bi.unit_price * CASE WHEN b.subtotal > 0 THEN b.total / b.subtotal ELSE 1 END)), 0) AS revenue
               FROM bookings b
               JOIN booking_items bi ON bi.booking_id = b.booking_id
               JOIN events e ON e.event_id = b.event_id
              WHERE ${ownerFilter}
                AND e.status IN ('PUBLISHED', 'COMPLETED')
                AND b.status = 'CONFIRMED'
                AND b.created_at >= :prevStart
              GROUP BY TO_CHAR(CAST(b.created_at AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD')`,
            { ...ownerBinds, prevStart },
          ),
          queryOne<{ CAP: number }>(
            `SELECT NVL(SUM(z.capacity), 0) AS cap
               FROM events e
               JOIN zones z ON z.venue_id = e.venue_id
              WHERE ${ownerFilter}
                AND e.status = 'PUBLISHED'`,
            ownerBinds,
          ),
          queryOne<{ SOLD: number }>(
            `SELECT NVL(SUM(bi.qty), 0) AS sold
               FROM bookings b
               JOIN booking_items bi ON bi.booking_id = b.booking_id
               JOIN events e ON e.event_id = b.event_id
              WHERE ${ownerFilter}
                AND e.status = 'PUBLISHED'
                AND b.status = 'CONFIRMED'`,
            ownerBinds,
          ),
          queryOne<{ SOLD: number }>(
            `SELECT NVL(SUM(bi.qty), 0) AS sold
               FROM bookings b
               JOIN booking_items bi ON bi.booking_id = b.booking_id
               JOIN events e ON e.event_id = b.event_id
              WHERE ${ownerFilter}
                AND e.status = 'PUBLISHED'
                AND b.status = 'CONFIRMED'
                AND b.created_at >= :curStart`,
            { ...ownerBinds, curStart },
          ),
          queryOne<{ CUR_CI: number; PREV_CI: number }>(
            `SELECT NVL(SUM(CASE WHEN c.scanned_at >= :curStart THEN 1 ELSE 0 END), 0) AS cur_ci,
                    NVL(SUM(CASE WHEN c.scanned_at >= :prevStart AND c.scanned_at < :curStart THEN 1 ELSE 0 END), 0) AS prev_ci
               FROM check_ins c
               JOIN events e ON e.event_id = c.event_id
              WHERE ${ownerFilter}
                AND e.status IN ('PUBLISHED', 'COMPLETED')
                AND c.result = 'ACCEPTED'
                AND c.scanned_at >= :prevStart`,
            { ...ownerBinds, curStart, prevStart },
          ),
          query<EventListingRow>(
            `SELECT *
               FROM v_event_listing e
              WHERE ${ownerFilter}
                AND e.status = 'PUBLISHED'
                AND e.starts_at > :nowTs
              ORDER BY e.starts_at ASC
              FETCH NEXT 6 ROWS ONLY`,
            { ...ownerBinds, nowTs: now },
          ),
        ])

      const dayMap = new Map(dailyRows.map((r) => [r.DAY, r]))
      const prevSeries: { day: string; tickets: number; revenue: number }[] = []
      const curSeries: { day: string; tickets: number; revenue: number }[] = []

      for (let i = days * 2 - 1; i >= 0; i--) {
        const day = addKarachiDays(todayKey, -i)
        const hit = dayMap.get(day)
        const point = { day, tickets: hit?.TICKETS ?? 0, revenue: hit?.REVENUE ?? 0 }
        if (i >= days) prevSeries.push(point)
        else curSeries.push(point)
      }

      const curTickets = curSeries.reduce((n, r) => n + r.tickets, 0)
      const prevTickets = prevSeries.reduce((n, r) => n + r.tickets, 0)
      const curRev = curSeries.reduce((n, r) => n + r.revenue, 0)
      const prevRev = prevSeries.reduce((n, r) => n + r.revenue, 0)

      const cap = capRow?.CAP ?? 0
      const sold = soldPublishedRow?.SOLD ?? 0
      const soldRecent = soldRecentPublishedRow?.SOLD ?? 0
      const soldBefore = Math.max(0, sold - soldRecent)
      const occupancy = cap ? Math.round((sold / cap) * 1000) / 10 : 0
      const occBefore = cap ? Math.round((soldBefore / cap) * 1000) / 10 : 0

      const checkNow = checkInCounts?.CUR_CI ?? 0
      const checkPrev = checkInCounts?.PREV_CI ?? 0

      const upcoming = await loadStudioEvents(upcomingRows)

      return res.status(200).json({
        days,
        stats: {
          ticketsSold: { value: curTickets, changePct: pctChange(curTickets, prevTickets) },
          revenue: { value: curRev, changePct: pctChange(curRev, prevRev) },
          occupancyPct: {
            value: occupancy,
            changePct: occBefore ? Math.round((occupancy - occBefore) * 10) / 10 : null,
          },
          checkIns: { value: checkNow, changePct: pctChange(checkNow, checkPrev) },
        },
        daily: curSeries,
        upcoming,
      })
    } catch (err) {
      next(err)
    }
  },
)

studioRouter.get(
  '/studio/reports/:type',
  requireAuth([...STUDIO_ROLES], 'Organizer access required.'),
  async (req, res, next) => {
    try {
      const type = String(req.params.type) as ReportType
      if (!(type in REPORT_SQL)) {
        return sendError(res, 404, 'NOT_FOUND', 'Unknown report.')
      }

      const days = Math.min(120, Math.max(7, Number(req.query.days ?? 30) || 30))
      const eventId = req.query.eventId ? Number(req.query.eventId) : null
      const isAdmin = req.user!.role === 'ADMIN'

      const scopeClauses: string[] = [`e.status IN ('PUBLISHED', 'COMPLETED')`]
      const scopeBinds: Record<string, unknown> = {}
      if (!isAdmin) {
        scopeClauses.push(`e.organizer_user_id = :ownerId`)
        scopeBinds.ownerId = req.user!.id
      }
      if (eventId !== null && Number.isInteger(eventId)) {
        scopeClauses.push(`e.event_id = :eventId`)
        scopeBinds.eventId = eventId
      }
      const scopeWhere = scopeClauses.join(' AND ')

      if (type === 'running-total') {
        const rows = await query<{
          EVENT_ID: number
          EVENT_TITLE: string
          DAY: string
          REVENUE: number
          RUNNING_REVENUE: number
        }>(
          `SELECT s.event_id,
                  s.event_title,
                  s.booking_day AS day,
                  SUM(s.total) AS revenue,
                  SUM(SUM(s.total)) OVER (PARTITION BY s.event_id ORDER BY s.booking_day) AS running_revenue
             FROM v_daily_sales s
             JOIN events e ON e.event_id = s.event_id
            WHERE ${scopeWhere}
            GROUP BY s.event_id, s.event_title, s.booking_day
            ORDER BY s.event_id ASC, s.booking_day ASC`,
          scopeBinds,
        )
        return res.status(200).json({
          type,
          sql: REPORT_SQL[type],
          rows: rows.map((r) => ({
            eventId: r.EVENT_ID,
            eventTitle: r.EVENT_TITLE,
            day: r.DAY,
            revenue: r.REVENUE,
            runningRevenue: r.RUNNING_REVENUE,
          })),
        })
      }

      if (type === 'moving-avg') {
        const todayKey = karachiDayKey()
        const windowStartKey = addKarachiDays(todayKey, -(days - 1))
        const fullStartKey = addKarachiDays(todayKey, -(days + 5))
        const totalDays = days + 6

        const rows = await query<{ DAY: string; TICKETS: number; MOVING_AVG_7: number }>(
          `WITH cal AS (
             SELECT TO_CHAR(TO_DATE(:fullStartKey, 'YYYY-MM-DD') + LEVEL - 1, 'YYYY-MM-DD') AS day
               FROM dual
             CONNECT BY LEVEL <= :totalDays
           ),
           daily_agg AS (
             SELECT TO_CHAR(CAST(b.created_at AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD') AS day,
                    SUM(bi.qty) AS tickets
               FROM bookings b
               JOIN booking_items bi ON bi.booking_id = b.booking_id
               JOIN events e ON e.event_id = b.event_id
              WHERE ${scopeWhere}
                AND b.status = 'CONFIRMED'
              GROUP BY TO_CHAR(CAST(b.created_at AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD')
           ),
           series AS (
             SELECT c.day,
                    NVL(d.tickets, 0) AS tickets,
                    ROUND(AVG(NVL(d.tickets, 0)) OVER (ORDER BY c.day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW), 1) AS moving_avg_7
               FROM cal c
               LEFT JOIN daily_agg d ON d.day = c.day
           )
           SELECT day, tickets, moving_avg_7
             FROM series
            WHERE day >= :windowStartKey
            ORDER BY day ASC`,
          { ...scopeBinds, fullStartKey, totalDays, windowStartKey },
        )
        return res.status(200).json({
          type,
          sql: REPORT_SQL[type],
          rows: rows.map((r) => ({
            day: r.DAY,
            tickets: r.TICKETS,
            movingAvg7: r.MOVING_AVG_7,
          })),
        })
      }

      if (type === 'tier-rank') {
        const rows = await query<{
          EVENT_ID: number
          EVENT_TITLE: string
          TIER_KEY: TierKey
          TIER_NAME: string
          REVENUE: number
          TICKETS: number
          RNK: number
        }>(
          `SELECT e.event_id,
                  e.title AS event_title,
                  tt.tier_key,
                  tt.name AS tier_name,
                  NVL(SUM(CASE WHEN b.status = 'CONFIRMED'
                               THEN ROUND(bi.qty * bi.unit_price * CASE WHEN b.subtotal > 0 THEN b.total / b.subtotal ELSE 1 END)
                               ELSE 0 END), 0) AS revenue,
                  NVL(SUM(CASE WHEN b.status = 'CONFIRMED' THEN bi.qty ELSE 0 END), 0) AS tickets,
                  RANK() OVER (
                    PARTITION BY e.event_id
                    ORDER BY NVL(SUM(CASE WHEN b.status = 'CONFIRMED'
                                          THEN ROUND(bi.qty * bi.unit_price * CASE WHEN b.subtotal > 0 THEN b.total / b.subtotal ELSE 1 END)
                                          ELSE 0 END), 0) DESC
                  ) AS rnk
             FROM events e
             JOIN ticket_tiers tt ON tt.event_id = e.event_id
             LEFT JOIN booking_items bi ON bi.tier_id = tt.tier_id
             LEFT JOIN bookings b ON b.booking_id = bi.booking_id
            WHERE ${scopeWhere}
            GROUP BY e.event_id, e.title, tt.tier_key, tt.name
            ORDER BY e.event_id ASC, rnk ASC, tt.tier_key ASC`,
          scopeBinds,
        )
        return res.status(200).json({
          type,
          sql: REPORT_SQL[type],
          rows: rows.map((r) => ({
            eventId: r.EVENT_ID,
            eventTitle: r.EVENT_TITLE,
            tierKey: r.TIER_KEY,
            tierName: r.TIER_NAME,
            revenue: r.REVENUE,
            tickets: r.TICKETS,
            rnk: r.RNK,
          })),
        })
      }

      // trend
      const todayKey = karachiDayKey()
      const startDayKey = addKarachiDays(todayKey, -(days - 1))
      const rows = await query<{
        EVENT_ID: number
        EVENT_TITLE: string
        DAY: string
        TICKETS: number
        PREV_TICKETS: number
        DELTA: number
        DIRECTION: 'UP' | 'DOWN' | 'FLAT'
      }>(
        `WITH base AS (
           SELECT t.event_id,
                  t.event_title,
                  t.day,
                  t.tickets,
                  NVL(LAG(t.tickets) OVER (PARTITION BY t.event_id ORDER BY t.day), 0) AS prev_tickets
             FROM v_daily_tickets_by_event t
             JOIN events e ON e.event_id = t.event_id
            WHERE ${scopeWhere}
              AND t.day >= :startDayKey
         )
         SELECT event_id,
                event_title,
                day,
                tickets,
                prev_tickets,
                tickets - prev_tickets AS delta,
                CASE
                  WHEN tickets - prev_tickets > 0 THEN 'UP'
                  WHEN tickets - prev_tickets < 0 THEN 'DOWN'
                  ELSE 'FLAT'
                END AS direction
           FROM base
          ORDER BY event_id ASC, day ASC`,
        { ...scopeBinds, startDayKey },
      )
      return res.status(200).json({
        type,
        sql: REPORT_SQL[type],
        rows: rows.map((r) => ({
          eventId: r.EVENT_ID,
          eventTitle: r.EVENT_TITLE,
          day: r.DAY,
          tickets: r.TICKETS,
          prevTickets: r.PREV_TICKETS,
          delta: r.DELTA,
          direction: r.DIRECTION,
        })),
      })
    } catch (err) {
      next(err)
    }
  },
)

studioRouter.get(
  '/studio/venues',
  requireAuth([...STUDIO_ROLES], 'Organizer access required.'),
  async (_req, res, next) => {
    try {
      const [venues, tiers] = await Promise.all([
        query<{
          VENUE_ID: number
          NAME: string
          KIND: VenueKind
          CITY: string
          CAPACITY: number
          OWNER_USER_ID: number | null
          ADDRESS: string | null
          FACILITIES: string | null
          GATES: string | null
          TRANSPORT: string | null
          GEN_PARAMS: string | null
          EVENTS: number
        }>(
          // Every venue can be booked by any organizer; only its owner edits its details.
          `SELECT v.venue_id, v.name, v.kind, v.city, v.owner_user_id, v.address, v.facilities,
                  v.gates, v.transport, v.gen_params,
                  NVL((SELECT SUM(z.capacity) FROM zones z WHERE z.venue_id = v.venue_id), 0) AS capacity,
                  (SELECT COUNT(*) FROM events e WHERE e.venue_id = v.venue_id) AS events
             FROM venues v
            ORDER BY v.venue_id ASC`,
        ),
        query<{ VENUE_ID: number; TIER: TierKey }>(
          `SELECT DISTINCT venue_id, tier FROM zones`,
        ),
      ])

      const tierMap = new Map<number, Set<TierKey>>()
      for (const t of tiers) {
        const set = tierMap.get(t.VENUE_ID) ?? new Set<TierKey>()
        set.add(t.TIER)
        tierMap.set(t.VENUE_ID, set)
      }

      return res.status(200).json({
        items: venues.map((v) => {
          const keys = tierMap.get(v.VENUE_ID) ?? new Set<TierKey>()
          return {
            id: v.VENUE_ID,
            name: v.NAME,
            kind: v.KIND,
            city: v.CITY,
            capacity: v.CAPACITY,
            tierKeys: TIER_ORDER.filter((k) => keys.has(k)),
            ownerId: v.OWNER_USER_ID,
            events: v.EVENTS,
            params: v.GEN_PARAMS ? (JSON.parse(v.GEN_PARAMS) as Record<string, unknown>) : null,
            info: {
              address: v.ADDRESS ?? '',
              facilities: v.FACILITIES ? (JSON.parse(v.FACILITIES) as string[]) : [],
              gates: v.GATES ?? '',
              transport: v.TRANSPORT ?? '',
            },
          }
        }),
      })
    } catch (err) {
      next(err)
    }
  },
)

studioRouter.get(
  '/studio/venues/:id/layout',
  requireAuth([...STUDIO_ROLES], 'Organizer access required.'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        return sendError(res, 404, 'NOT_FOUND', 'That venue does not exist.')
      }
      const layout = await getVenueLayout(id)
      if (!layout) {
        return sendError(res, 404, 'NOT_FOUND', 'That venue does not exist.')
      }
      return res.status(200).json(layout)
    } catch (err) {
      next(err)
    }
  },
)

studioRouter.get(
  '/studio/events',
  requireAuth([...STUDIO_ROLES], 'Organizer access required.'),
  async (req, res, next) => {
    try {
      const isAdmin = req.user!.role === 'ADMIN'
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : ''

      const where: string[] = [isAdmin ? '1=1' : 'organizer_user_id = :ownerId']
      const binds: Record<string, unknown> = isAdmin ? {} : { ownerId: req.user!.id }

      if (q) {
        where.push(`LOWER(title || ' ' || subtitle || ' ' || venue_name || ' ' || city) LIKE :q`)
        binds.q = `%${q}%`
      }
      if (status === 'REJECTED') {
        where.push(`status = 'DRAFT' AND reject_reason IS NOT NULL`)
      } else if (status) {
        where.push(`status = :status`)
        binds.status = status
      }

      const rows = await query<EventListingRow>(
        `SELECT * FROM v_event_listing WHERE ${where.join(' AND ')} ORDER BY starts_at DESC`,
        binds,
      )
      const items = await loadStudioEvents(rows)
      return res.status(200).json({ items })
    } catch (err) {
      next(err)
    }
  },
)

studioRouter.get(
  '/studio/events/:id',
  requireAuth([...STUDIO_ROLES], 'Organizer access required.'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }
      const row = await queryOne<EventListingRow>(
        `SELECT * FROM v_event_listing WHERE event_id = :id`,
        { id },
      )
      if (!row || (req.user!.role !== 'ADMIN' && row.ORGANIZER_USER_ID !== req.user!.id)) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }
      const [item] = await loadStudioEvents([row])
      return res.status(200).json(item)
    } catch (err) {
      next(err)
    }
  },
)

async function handleCreateOrUpdateEvent(
  req: import('express').Request,
  res: import('express').Response,
  existingId: number | null,
) {
  let existing: {
    EVENT_ID: number
    ORGANIZER_USER_ID: number
    VENUE_ID: number
    STATUS: string
    GEN_PARAMS: string | null
  } | null = null

  if (existingId !== null) {
    existing = await queryOne(
      `SELECT e.event_id, e.organizer_user_id, e.venue_id, e.status, v.gen_params
         FROM events e
         JOIN venues v ON v.venue_id = e.venue_id
        WHERE e.event_id = :id`,
      { id: existingId },
    )
    if (!existing || (req.user!.role !== 'ADMIN' && existing.ORGANIZER_USER_ID !== req.user!.id)) {
      return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
    }
    // Check locked status BEFORE validating body per spec
    if (existing.STATUS === 'COMPLETED' || existing.STATUS === 'CANCELLED') {
      return sendError(res, 422, 'EVENT_LOCKED', 'Finished events can no longer be edited.')
    }
  }

  const parsed = EventFormBody.safeParse(req.body ?? null)
  if (!parsed.success) {
    const i = firstZodIssue(parsed.error)
    return sendError(res, 422, 'VALIDATION', i.message, i.field)
  }
  const body = parsed.data
  const ownerId = existing?.ORGANIZER_USER_ID ?? req.user!.id

  // Duplicate title check (same owner, excluding COMPLETED)
  const titleClash = await queryOne<{ EVENT_ID: number }>(
    `SELECT event_id
       FROM events
      WHERE organizer_user_id = :ownerId
        AND status <> 'COMPLETED'
        AND LOWER(TRIM(title)) = LOWER(TRIM(:title))
        AND (:existingId IS NULL OR event_id <> :existingId)`,
    { ownerId, title: body.title, existingId },
  )
  if (titleClash) {
    return sendError(res, 422, 'VALIDATION', 'You already have an event with this title.', 'title')
  }

  const locked = existing !== null && existing.STATUS === 'PUBLISHED'

  if (!locked && body.venue.mode === 'existing') {
    const vRow = await queryOne<{ VENUE_ID: number }>(
      `SELECT venue_id FROM venues WHERE venue_id = :vid`,
      { vid: body.venue.venueId },
    )
    if (!vRow) {
      return sendError(res, 422, 'VALIDATION', 'That venue does not exist.', 'venue.venueId')
    }
  }

  // Pre-validate custom venue & tier pricing before DB transaction
  let customLayout: ReturnType<typeof generateLayout> | null = null
  let customParams: unknown = null
  if (!locked && body.venue.mode === 'custom') {
    customParams = clampParams(body.venue.kind, body.venue.params)
    customLayout = generateLayout(body.venue.kind, customParams as never, {
      id: 'venue-custom',
      name: body.venue.name,
    })
    const stats = layoutStats(customLayout)
    if (stats.capacity < 10 || stats.capacity > 80_000) {
      return sendError(
        res,
        422,
        'VALIDATION',
        `That layout holds ${stats.capacity.toLocaleString()} people; keep it between 10 and 80,000.`,
        'venue',
      )
    }
    const keys = new Set(customLayout.zones.map((z) => z.tier))
    const needed = TIER_ORDER.filter((k) => keys.has(k))
    const unpriced = needed.find((k) => !body.tiers.some((t) => t.tierKey === k))
    if (unpriced) {
      return sendError(
        res,
        422,
        'VALIDATION',
        `Set a price for every tier in this venue (missing ${unpriced}).`,
        'tiers',
      )
    }
  } else if (!locked && body.venue.mode === 'existing') {
    const zoneTiers = await query<{ TIER: TierKey }>(
      `SELECT DISTINCT tier FROM zones WHERE venue_id = :vid`,
      { vid: body.venue.venueId },
    )
    const keys = new Set(zoneTiers.map((z) => z.TIER))
    const needed = TIER_ORDER.filter((k) => keys.has(k))
    const unpriced = needed.find((k) => !body.tiers.some((t) => t.tierKey === k))
    if (unpriced) {
      return sendError(
        res,
        422,
        'VALIDATION',
        `Set a price for every tier in this venue (missing ${unpriced}).`,
        'tiers',
      )
    }
  }

  const savedId = await withTx(async (conn) => {
    let venueId = existing?.VENUE_ID ?? 0
    if (!locked) {
      if (body.venue.mode === 'existing') {
        venueId = body.venue.venueId
      } else if (customLayout) {
        const reuseCustomVenueId = existing && existing.GEN_PARAMS !== null ? existing.VENUE_ID : undefined
        // For existing drafts switching venue, clear EVENT_SEATS first if reusing custom venue
        if (reuseCustomVenueId !== undefined) {
          await conn.execute(`DELETE FROM event_seats WHERE event_id = :eid`, { eid: existing!.EVENT_ID })
        }
        venueId = await persistVenueLayout(conn, {
          venueId: reuseCustomVenueId,
          name: body.venue.name,
          city: body.venue.city,
          layout: customLayout,
          genParams: customParams,
        })
        // The builder owns the venue; its details show on every event held there.
        await conn.execute(
          `UPDATE venues
              SET owner_user_id = :owner, address = :address, facilities = :facilities,
                  gates = :gates, transport = :transport
            WHERE venue_id = :vid`,
          {
            vid: venueId,
            owner: ownerId,
            address: body.venue.info.address || null,
            facilities: JSON.stringify(body.venue.info.facilities),
            gates: body.venue.info.gates || null,
            transport: body.venue.info.transport || null,
          },
        )
      }
    }

    let eventId = existing?.EVENT_ID ?? 0
    const startsAt = new Date(body.startsAt)
    const endsAt = new Date(body.endsAt)
    const saleStart = new Date(body.saleStart)
    const saleEnd = new Date(body.saleEnd)

    if (!existing) {
      const ins = await conn.execute<{ id: number[] }>(
        `INSERT INTO events (
           organizer_user_id, venue_id, title, subtitle, category, description,
           starts_at, ends_at, sale_start, sale_end, max_per_order, status, poster_hue, poster_url
         ) VALUES (
           :ownerId, :venueId, :title, :subtitle, :category, :descr,
           :startsAt, :endsAt, :saleStart, :saleEnd, :maxPerOrder, 'DRAFT', :posterHue, :posterUrl
         ) RETURNING event_id INTO :id`,
        {
          ownerId,
          venueId,
          title: body.title,
          subtitle: body.subtitle,
          category: body.category,
          descr: body.description,
          startsAt,
          endsAt,
          saleStart,
          saleEnd,
          maxPerOrder: body.maxPerOrder,
          posterHue: body.posterHue,
          posterUrl: body.posterUrl,
          id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        },
      )
      eventId = ins.outBinds!.id[0]
    } else {
      eventId = existing.EVENT_ID
      await conn.execute(
        `UPDATE events
            SET venue_id = :venueId,
                title = :title,
                subtitle = :subtitle,
                category = :category,
                description = :descr,
                starts_at = :startsAt,
                ends_at = :endsAt,
                sale_start = :saleStart,
                sale_end = :saleEnd,
                max_per_order = :maxPerOrder,
                poster_hue = :posterHue,
                -- A seed event's stock photo can't be sent back by the form: keep it.
                poster_url = CASE
                  WHEN :posterUrl IS NULL AND DBMS_LOB.SUBSTR(poster_url, 8, 1) = '/images/' THEN poster_url
                  ELSE :posterUrl
                END
          WHERE event_id = :eventId`,
        {
          eventId,
          venueId,
          title: body.title,
          subtitle: body.subtitle,
          category: body.category,
          descr: body.description,
          startsAt,
          endsAt,
          saleStart,
          saleEnd,
          maxPerOrder: body.maxPerOrder,
          posterHue: body.posterHue,
          posterUrl: body.posterUrl,
        },
      )
    }

    if (locked) {
      // Venue & tier list are fixed once PUBLISHED; only update prices
      for (const t of body.tiers) {
        await conn.execute(
          `UPDATE ticket_tiers
              SET price = :price, qty_cap = :cap, perks = :perks, visibility = :vis
            WHERE event_id = :eventId
              AND tier_key = :tierKey`,
          {
            price: t.price,
            cap: t.cap,
            perks: t.perks || null,
            vis: t.visibility,
            eventId,
            tierKey: t.tierKey,
          },
        )
      }
    } else {
      const zRes = await conn.execute<{ TIER: TierKey }>(
        `SELECT DISTINCT tier FROM zones WHERE venue_id = :vid`,
        { vid: venueId },
      )
      const venueKeys = new Set((zRes.rows ?? []).map((r) => r.TIER))
      const finalTiers = TIER_ORDER.filter((k) => venueKeys.has(k))
        .map((k) => body.tiers.find((t) => t.tierKey === k))
        .filter((t): t is NonNullable<typeof t> => t !== undefined)

      if (existing) {
        await conn.execute(`DELETE FROM event_seats WHERE event_id = :eid`, { eid: eventId })
        await conn.execute(`DELETE FROM ticket_tiers WHERE event_id = :eid`, { eid: eventId })
      }
      if (finalTiers.length && finalTiers.every((t) => t.visibility === 'HIDDEN'))
        throw new AppError(422, 'VALIDATION', 'At least one tier must be on public sale.', 'tiers')
      for (const t of finalTiers) {
        await conn.execute(
          `INSERT INTO ticket_tiers (event_id, tier_key, name, price, qty_cap, perks, visibility)
           VALUES (:eventId, :tierKey, :name, :price, :cap, :perks, :vis)`,
          {
            eventId,
            tierKey: t.tierKey,
            name: t.name,
            price: t.price,
            cap: t.cap,
            perks: t.perks || null,
            vis: t.visibility,
          },
        )
      }
      await populateEventSeats(conn, eventId, venueId)
    }

    // A tier can't be capped above the places it has.
    const caps = await conn.execute<{ TIER_KEY: TierKey; NAME: string; QTY_CAP: number; PLACES: number }>(
      `SELECT tt.tier_key, tt.name, tt.qty_cap, NVL(SUM(z.capacity), 0) AS places
         FROM ticket_tiers tt
         JOIN events e ON e.event_id = tt.event_id
         LEFT JOIN zones z ON z.venue_id = e.venue_id AND z.tier = tt.tier_key
        WHERE tt.event_id = :eid AND tt.qty_cap IS NOT NULL
        GROUP BY tt.tier_key, tt.name, tt.qty_cap`,
      { eid: eventId },
    )
    for (const c of caps.rows ?? []) {
      if (c.QTY_CAP > c.PLACES) {
        const i = body.tiers.findIndex((t) => t.tierKey === c.TIER_KEY)
        throw new AppError(
          422,
          'VALIDATION',
          `${c.NAME} has ${c.PLACES.toLocaleString('en-PK')} places; cap it at that or less.`,
          `tiers.${Math.max(0, i)}.cap`,
        )
      }
    }

    await saveEventDetails(conn, eventId, body.details)

    const statusLabel = existing?.STATUS ?? 'DRAFT'
    await conn.execute(
      `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
       VALUES (:aid, :aname, :act, 'EVENT', :eid, NULL, :details)`,
      {
        aid: req.user!.id,
        aname: req.user!.fullName,
        act: existing ? 'EVENT_UPDATED' : 'EVENT_CREATED',
        eid: String(eventId),
        details: `${body.title} (${statusLabel})`,
      },
    )

    return eventId
  })

  const row = await queryOne<EventListingRow>(
    `SELECT * FROM v_event_listing WHERE event_id = :id`,
    { id: savedId },
  )
  const [item] = await loadStudioEvents([row!])
  return res.status(existing ? 200 : 201).json(item)
}

studioRouter.post(
  '/studio/events',
  requireAuth([...STUDIO_ROLES], 'Organizer access required.'),
  async (req, res, next) => {
    try {
      await handleCreateOrUpdateEvent(req, res, null)
    } catch (err) {
      next(err)
    }
  },
)

studioRouter.put(
  '/studio/events/:id',
  requireAuth([...STUDIO_ROLES], 'Organizer access required.'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }
      await handleCreateOrUpdateEvent(req, res, id)
    } catch (err) {
      next(err)
    }
  },
)

studioRouter.post(
  '/studio/events/:id/submit',
  requireAuth([...STUDIO_ROLES], 'Organizer access required.'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }

      const ev = await queryOne<{
        EVENT_ID: number
        ORGANIZER_USER_ID: number
        TITLE: string
        STATUS: string
        STARTS_AT: Date
        SALE_END: Date
      }>(
        `SELECT event_id, organizer_user_id, title, status, starts_at, sale_end
           FROM events
          WHERE event_id = :id`,
        { id },
      )
      if (!ev || (req.user!.role !== 'ADMIN' && ev.ORGANIZER_USER_ID !== req.user!.id)) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }
      if (ev.STATUS !== 'DRAFT') {
        return sendError(
          res,
          409,
          'BAD_STATUS',
          `Only drafts can be submitted (this one is ${ev.STATUS.toLowerCase()}).`,
        )
      }
      if (new Date(ev.STARTS_AT).getTime() <= Date.now()) {
        return sendError(
          res,
          422,
          'VALIDATION',
          'The event date has passed. Edit it before submitting.',
          'startsAt',
        )
      }
      if (new Date(ev.SALE_END).getTime() <= Date.now()) {
        return sendError(
          res,
          422,
          'VALIDATION',
          'Ticket sales would already be closed. Move the sale end date before submitting.',
          'saleEnd',
        )
      }

      await withTx(async (conn) => {
        await conn.execute(
          `UPDATE events SET status = 'PENDING', reject_reason = NULL WHERE event_id = :id`,
          { id },
        )
        await conn.execute(
          `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
           VALUES (:aid, :aname, 'EVENT_SUBMITTED', 'EVENT', :eid, NULL, :details)`,
          { aid: req.user!.id, aname: req.user!.fullName, eid: String(id), details: ev.TITLE },
        )
      })

      const row = await queryOne<EventListingRow>(
        `SELECT * FROM v_event_listing WHERE event_id = :id`,
        { id },
      )
      const [item] = await loadStudioEvents([row!])
      return res.status(200).json(item)
    } catch (err) {
      next(err)
    }
  },
)

studioRouter.get(
  '/studio/events/:id/bookings',
  requireAuth([...STUDIO_ROLES], 'Organizer access required.'),
  async (req, res, next) => {
    try {
      const eventId = Number(req.params.id)
      if (!Number.isInteger(eventId) || eventId <= 0) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }
      const ev = await queryOne<{ EVENT_ID: number; ORGANIZER_USER_ID: number }>(
        `SELECT event_id, organizer_user_id FROM events WHERE event_id = :id`,
        { id: eventId },
      )
      if (!ev || (req.user!.role !== 'ADMIN' && ev.ORGANIZER_USER_ID !== req.user!.id)) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }

      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : ''
      const tier = typeof req.query.tier === 'string' ? req.query.tier.trim() : ''
      const page = Math.max(1, Number(req.query.page ?? 1) || 1)
      const pageSize = Math.min(20_000, Math.max(1, Number(req.query.pageSize ?? 50) || 50))
      const offset = (page - 1) * pageSize

      const where: string[] = [`b.event_id = :eventId`]
      const binds: Record<string, unknown> = { eventId }

      if (q) {
        where.push(`LOWER(b.ref || ' ' || b.attendee_name || ' ' || b.attendee_email) LIKE :q`)
        binds.q = `%${q}%`
      }
      if (status) {
        where.push(`b.status = :status`)
        binds.status = status
      }
      if (tier) {
        where.push(`tt.tier_key = :tier`)
        binds.tier = tier
      }

      const whereSql = where.join(' AND ')

      const baseQuery = `
        SELECT b.booking_id,
               b.ref,
               b.attendee_name AS name,
               b.attendee_email AS email,
               tt.tier_key,
               tt.name AS tier_name,
               SUM(bi.qty) AS qty,
               SUM(ROUND(bi.qty * bi.unit_price * CASE WHEN b.subtotal > 0 THEN b.total / b.subtotal ELSE 1 END)) AS total,
               SUM(ROUND(bi.qty * bi.unit_price * CASE WHEN b.subtotal > 0 THEN b.refunded_amount / b.subtotal ELSE 0 END)) AS refunded,
               b.source,
               b.status,
               NVL(SUM((SELECT COUNT(*) FROM tickets t WHERE t.item_id = bi.item_id AND t.status = 'USED')), 0) AS checked_in,
               b.created_at
          FROM bookings b
          JOIN booking_items bi ON bi.booking_id = b.booking_id
          JOIN ticket_tiers tt ON tt.tier_id = bi.tier_id
         WHERE ${whereSql}
         GROUP BY b.booking_id, b.ref, b.attendee_name, b.attendee_email,
                  tt.tier_key, tt.name, b.status, b.source, b.created_at
      `

      const [summaryRow, rows] = await Promise.all([
        queryOne<{
          TOTAL_ROWS: number
          BOOKINGS: number
          TICKETS: number
          REVENUE: number
          CHECKED_IN: number
        }>(
          `SELECT COUNT(*) AS total_rows,
                  COUNT(DISTINCT CASE WHEN status = 'CONFIRMED' THEN ref END) AS bookings,
                  NVL(SUM(CASE WHEN status = 'CONFIRMED' THEN qty ELSE 0 END), 0) AS tickets,
                  NVL(SUM(CASE WHEN status = 'CONFIRMED' THEN total - refunded ELSE 0 END), 0) AS revenue,
                  NVL(SUM(CASE WHEN status = 'CONFIRMED' THEN checked_in ELSE 0 END), 0) AS checked_in
             FROM (${baseQuery})`,
          binds,
        ),
        query<{
          BOOKING_ID: number
          REFUNDED: number
          SOURCE: 'ONLINE' | 'COMP'
          REF: string
          NAME: string
          EMAIL: string
          TIER_KEY: TierKey
          TIER_NAME: string
          QTY: number
          TOTAL: number
          STATUS: 'CONFIRMED' | 'CANCELLED' | 'REFUNDED'
          CHECKED_IN: number
          CREATED_AT: Date
        }>(
          `${baseQuery}
           ORDER BY created_at DESC, booking_id DESC
           OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
          { ...binds, offset, limit: pageSize },
        ),
      ])

      return res.status(200).json({
        items: rows.map((r) => ({
          id: r.BOOKING_ID,
          refundedAmount: r.REFUNDED,
          source: r.SOURCE,
          ref: r.REF,
          name: r.NAME,
          email: r.EMAIL,
          tierKey: r.TIER_KEY,
          tierName: r.TIER_NAME,
          qty: r.QTY,
          total: r.TOTAL,
          status: r.STATUS,
          checkedIn: r.CHECKED_IN,
          createdAt: requireIsoUtc(r.CREATED_AT),
        })),
        total: summaryRow?.TOTAL_ROWS ?? 0,
        page,
        pageSize,
        summary: {
          bookings: summaryRow?.BOOKINGS ?? 0,
          tickets: summaryRow?.TICKETS ?? 0,
          revenue: summaryRow?.REVENUE ?? 0,
          checkedIn: summaryRow?.CHECKED_IN ?? 0,
        },
      })
    } catch (err) {
      next(err)
    }
  },
)

import { Router } from 'express'
import { query, queryOne, withConnection } from '../db/oracle.js'
import type { SeatStatus } from '../venue/types.js'
import { karachiDayBounds } from '../utils/dates.js'
import { sendError } from '../utils/errors.js'
import { getVenueLayout } from '../utils/layoutCache.js'
import { loadEventExtras, loadTiersByEventIds, serializeEvent, type EventListingRow } from '../utils/serializers.js'

export const eventsRouter = Router()

eventsRouter.get('/events', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : ''
    const city = typeof req.query.city === 'string' ? req.query.city.trim() : ''
    const fromStr = typeof req.query.from === 'string' ? req.query.from.trim() : ''
    const toStr = typeof req.query.to === 'string' ? req.query.to.trim() : ''
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'date'
    const page = Math.max(1, Number(req.query.page ?? 1) || 1)
    const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize ?? 12) || 12))

    const where: string[] = [`status = 'PUBLISHED'`]
    const binds: Record<string, unknown> = {}

    if (q) {
      where.push(`LOWER(title || ' ' || subtitle || ' ' || venue_name || ' ' || city) LIKE :q`)
      binds.q = `%${q}%`
    }
    if (category) {
      where.push(`category = :category`)
      binds.category = category
    }
    if (city) {
      where.push(`city = :city`)
      binds.city = city
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromStr)) {
      where.push(`starts_at >= :fromTs`)
      binds.fromTs = karachiDayBounds(fromStr).start
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(toStr)) {
      where.push(`starts_at <= :toTs`)
      binds.toTs = karachiDayBounds(toStr).end
    }
    if (minPrice !== null && Number.isFinite(minPrice)) {
      where.push(`price_to >= :minPrice`)
      binds.minPrice = minPrice
    }
    if (maxPrice !== null && Number.isFinite(maxPrice)) {
      where.push(`price_from <= :maxPrice`)
      binds.maxPrice = maxPrice
    }

    const orderBy =
      sort === 'price'
        ? 'price_from ASC, starts_at ASC'
        : sort === 'popular'
          ? '(seats_left / GREATEST(capacity, 1)) ASC, starts_at ASC'
          : 'starts_at ASC'

    const whereClause = where.join(' AND ')
    const offset = (page - 1) * pageSize

    const [countRow, rows] = await Promise.all([
      queryOne<{ TOTAL: number }>(
        `SELECT COUNT(*) AS total FROM v_event_listing WHERE ${whereClause}`,
        binds,
      ),
      query<EventListingRow>(
        `SELECT *
           FROM v_event_listing
          WHERE ${whereClause}
          ORDER BY ${orderBy}
          OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
        { ...binds, offset, limit: pageSize },
      ),
    ])

    const tiersMap = await loadTiersByEventIds(rows.map((r) => r.EVENT_ID))
    const items = rows.map((r) => serializeEvent(r, tiersMap.get(r.EVENT_ID) ?? []))

    return res.status(200).json({
      items,
      total: countRow?.TOTAL ?? 0,
      page,
      pageSize,
    })
  } catch (err) {
    next(err)
  }
})

eventsRouter.get('/cities', async (_req, res, next) => {
  try {
    const rows = await query<{ CITY: string }>(
      `SELECT DISTINCT v.city
         FROM events e
         JOIN venues v ON v.venue_id = e.venue_id
        WHERE e.status = 'PUBLISHED'
        ORDER BY v.city ASC`,
    )
    return res.status(200).json({ items: rows.map((r) => r.CITY) })
  } catch (err) {
    next(err)
  }
})

eventsRouter.get('/events/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    if (!Number.isInteger(id) || id <= 0) {
      return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
    }
    const row = await queryOne<EventListingRow>(
      `SELECT *
         FROM v_event_listing
        WHERE event_id = :id
          AND status IN ('PUBLISHED', 'COMPLETED', 'CANCELLED')`,
      { id },
    )
    if (!row) {
      return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
    }
    const [tiersMap, extras, org] = await Promise.all([
      loadTiersByEventIds([row.EVENT_ID]),
      loadEventExtras([row.EVENT_ID]),
      queryOne<{ ORG_NAME: string }>(
        `SELECT NVL(o.org_name, u.full_name) AS org_name
           FROM users u LEFT JOIN organizers o ON o.user_id = u.user_id
          WHERE u.user_id = :id`,
        { id: row.ORGANIZER_USER_ID },
      ),
    ])
    return res.status(200).json({
      ...serializeEvent(row, tiersMap.get(row.EVENT_ID) ?? [], extras.get(row.EVENT_ID)),
      organizerName: org?.ORG_NAME,
    })
  } catch (err) {
    next(err)
  }
})

eventsRouter.get('/events/:id/layout', async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    if (!Number.isInteger(id) || id <= 0) {
      return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
    }
    const ev = await queryOne<{ VENUE_ID: number; STATUS: string }>(
      `SELECT venue_id, status FROM events WHERE event_id = :id AND status IN ('PUBLISHED', 'COMPLETED')`,
      { id },
    )
    if (!ev) {
      return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
    }
    const layout = await getVenueLayout(ev.VENUE_ID)
    if (!layout) {
      return sendError(res, 404, 'NO_LAYOUT', 'This venue has no seat map yet.')
    }
    return res.status(200).json(layout)
  } catch (err) {
    next(err)
  }
})

eventsRouter.get('/events/:id/seat-status', async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    if (!Number.isInteger(id) || id <= 0) {
      return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
    }
    const sinceRaw = typeof req.query.since === 'string' ? req.query.since : null
    const sinceNum = sinceRaw !== null && sinceRaw !== '' ? Number(sinceRaw) : null
    const since = sinceNum !== null && Number.isFinite(sinceNum) ? sinceNum : null

    const result = await withConnection(async (conn) => {
      // Ensure expired holds release immediately on read
      await conn.execute(`BEGIN sp_release_expired_holds(:eid); END;`, { eid: id })

      const evRes = await conn.execute<{ VENUE_ID: number; SEAT_VERSION: number }>(
        `SELECT venue_id, seat_version
           FROM events
          WHERE event_id = :id
            AND status = 'PUBLISHED'`,
        { id },
      )
      const ev = evRes.rows?.[0]
      if (!ev) return { kind: 'not_found' as const }

      const zoneCheck = await conn.execute<{ CNT: number }>(
        `SELECT COUNT(*) AS cnt FROM zones WHERE venue_id = :vid`,
        { vid: ev.VENUE_ID },
      )
      if (!zoneCheck.rows?.[0]?.CNT) return { kind: 'no_layout' as const }

      const currentVersion = ev.SEAT_VERSION
      const minVerRes = await conn.execute<{ MIN_VER: number | null }>(
        `SELECT MIN(version) AS min_ver FROM seat_changes WHERE event_id = :id`,
        { id },
      )
      const oldest = minVerRes.rows?.[0]?.MIN_VER ?? currentVersion
      const sendFull = since === null || since < oldest - 1 || since > currentVersion

      const seats: Record<string, SeatStatus> = {}
      if (sendFull) {
        const sRes = await conn.execute<{ EXT_ID: string; STATUS: SeatStatus }>(
          `SELECT s.ext_id, es.status
             FROM event_seats es
             JOIN seats s ON s.seat_id = es.seat_id
            WHERE es.event_id = :id
              AND es.status <> 'available'`,
          { id },
        )
        for (const r of sRes.rows ?? []) {
          seats[r.EXT_ID] = r.STATUS
        }
      } else if (since < currentVersion) {
        const cRes = await conn.execute<{ SEAT_EXT_ID: string; STATUS: SeatStatus }>(
          `SELECT seat_ext_id, status
             FROM seat_changes
            WHERE event_id = :id
              AND version > :since
            ORDER BY change_id ASC`,
          { id, since },
        )
        for (const r of cRes.rows ?? []) {
          seats[r.SEAT_EXT_ID] = r.STATUS
        }
      }

      // Compute left/capacity for EVERY zone (seated + standing)
      const zRes = await conn.execute<{
        EXT_ID: string
        IS_STANDING: 'Y' | 'N'
        CAPACITY: number
        TAKEN: number
      }>(
        `SELECT z.ext_id,
                z.is_standing,
                z.capacity,
                CASE
                  WHEN z.is_standing = 'N' THEN (
                    SELECT COUNT(*)
                      FROM seats s
                      JOIN event_seats es ON es.seat_id = s.seat_id
                     WHERE s.zone_id = z.zone_id
                       AND es.event_id = :id
                       AND es.status <> 'available'
                  )
                  ELSE (
                    NVL((
                      SELECT SUM(bi.qty)
                        FROM bookings b
                        JOIN booking_items bi ON bi.booking_id = b.booking_id
                       WHERE b.event_id = :id
                         AND b.status = 'CONFIRMED'
                         AND bi.zone_id = z.zone_id
                         AND bi.seat_id IS NULL
                    ), 0)
                    +
                    NVL((
                      SELECT SUM(hi.qty)
                        FROM holds h
                        JOIN hold_items hi ON hi.hold_id = h.hold_id
                       WHERE h.event_id = :id
                         AND h.status = 'ACTIVE'
                         AND h.hold_until > SYSTIMESTAMP
                         AND hi.zone_id = z.zone_id
                         AND hi.seat_id IS NULL
                    ), 0)
                  )
                END AS taken
           FROM zones z
          WHERE z.venue_id = :vid
          ORDER BY z.zone_id`,
        { id, vid: ev.VENUE_ID },
      )

      const zones: Record<string, { left: number; capacity: number }> = {}
      for (const zr of zRes.rows ?? []) {
        zones[zr.EXT_ID] = {
          left: Math.max(0, zr.CAPACITY - zr.TAKEN),
          capacity: zr.CAPACITY,
        }
      }

      return {
        kind: 'ok' as const,
        payload: {
          version: currentVersion,
          full: sendFull,
          seats,
          zones,
        },
      }
    })

    if (result.kind === 'not_found') {
      return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
    }
    if (result.kind === 'no_layout') {
      return sendError(res, 404, 'NO_LAYOUT', 'This venue has no seat map yet.')
    }
    return res.status(200).json(result.payload)
  } catch (err) {
    next(err)
  }
})

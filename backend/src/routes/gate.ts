import { Router } from 'express'
import oracledb from 'oracledb'
import { query, withConnection } from '../db/oracle.js'
import { ScanBody, type Category, type TierKey } from '../schemas/index.js'
import { requireAuth } from '../utils/auth.js'
import { requireIsoUtc, toIsoUtc } from '../utils/dates.js'
import { firstZodIssue, mapOracleError, sendError } from '../utils/errors.js'
import { loadTicketById } from '../utils/serializers.js'

export const gateRouter = Router()

gateRouter.get(
  '/gate/events',
  requireAuth(['STAFF', 'ADMIN'], 'Log in as gate staff.'),
  async (_req, res, next) => {
    try {
      const since = new Date(Date.now() - 12 * 3_600_000)
      const rows = await query<{
        EVENT_ID: number
        TITLE: string
        SUBTITLE: string
        CATEGORY: Category
        STARTS_AT: Date
        VENUE_NAME: string
        CITY: string
        POSTER_HUE: number
        TICKETS: number
        CHECKED_IN: number
      }>(
        `SELECT e.event_id, e.title, e.subtitle, e.category, e.starts_at,
                v.name AS venue_name, v.city, e.poster_hue,
                NVL(SUM(CASE WHEN t.status <> 'CANCELLED' THEN 1 ELSE 0 END), 0) AS tickets,
                NVL(SUM(CASE WHEN t.status = 'USED' THEN 1 ELSE 0 END), 0) AS checked_in
           FROM events e
           JOIN venues v ON v.venue_id = e.venue_id
           LEFT JOIN tickets t ON t.event_id = e.event_id
          WHERE e.status = 'PUBLISHED'
            AND e.starts_at > :since
          GROUP BY e.event_id, e.title, e.subtitle, e.category, e.starts_at,
                   v.name, v.city, e.poster_hue
          ORDER BY e.starts_at ASC`,
        { since },
      )

      return res.status(200).json({
        items: rows.map((r) => ({
          id: r.EVENT_ID,
          title: r.TITLE,
          subtitle: r.SUBTITLE,
          category: r.CATEGORY,
          startsAt: requireIsoUtc(r.STARTS_AT),
          venueName: r.VENUE_NAME,
          city: r.CITY,
          posterHue: r.POSTER_HUE,
          tickets: r.TICKETS,
          checkedIn: r.CHECKED_IN,
        })),
      })
    } catch (err) {
      next(err)
    }
  },
)

gateRouter.get(
  '/gate/scans',
  requireAuth(['STAFF', 'ADMIN'], 'Log in as gate staff.'),
  async (req, res, next) => {
    try {
      const eventId = Number(req.query.eventId)
      if (!Number.isInteger(eventId) || eventId <= 0) {
        return res.status(200).json({ items: [] })
      }
      const rows = await query<{
        CHECKIN_ID: number
        TICKET_CODE: string
        RESULT: 'ACCEPTED' | 'DUPLICATE' | 'REJECTED'
        REASON: string
        HOLDER_NAME: string | null
        SEAT_LABEL: string | null
        ZONE_NAME: string | null
        TIER_KEY: TierKey | null
        STAFF_NAME: string
        SCANNED_AT: Date
        HAS_TICKET: number
      }>(
        `SELECT c.checkin_id, c.ticket_code, c.result, c.reason,
                t.holder_name, s.seat_label, z.name AS zone_name, tt.tier_key,
                u.full_name AS staff_name, c.scanned_at,
                CASE WHEN t.ticket_id IS NOT NULL THEN 1 ELSE 0 END AS has_ticket
           FROM check_ins c
           JOIN users u ON u.user_id = c.staff_id
           LEFT JOIN tickets t ON t.ticket_id = c.ticket_id
           LEFT JOIN seats s ON s.seat_id = t.seat_id
           LEFT JOIN zones z ON z.zone_id = t.zone_id
           LEFT JOIN booking_items bi ON bi.item_id = t.item_id
           LEFT JOIN ticket_tiers tt ON tt.tier_id = bi.tier_id
          WHERE c.event_id = :eventId
          ORDER BY c.scanned_at DESC, c.checkin_id DESC
          FETCH NEXT 20 ROWS ONLY`,
        { eventId },
      )

      return res.status(200).json({
        items: rows.map((r) => ({
          id: r.CHECKIN_ID,
          ticketCode: r.TICKET_CODE,
          result: r.RESULT,
          reason: r.REASON,
          holderName: r.HOLDER_NAME ?? null,
          seat: r.HAS_TICKET
            ? r.SEAT_LABEL
              ? `${r.ZONE_NAME} · ${r.SEAT_LABEL}`
              : `${r.ZONE_NAME} · standing`
            : null,
          tierKey: r.TIER_KEY ?? null,
          staffName: r.STAFF_NAME,
          scannedAt: requireIsoUtc(r.SCANNED_AT),
        })),
      })
    } catch (err) {
      next(err)
    }
  },
)

gateRouter.post(
  '/gate/scan',
  requireAuth(['STAFF', 'ADMIN'], 'Log in as gate staff.'),
  async (req, res, next) => {
    try {
      const parsed = ScanBody.safeParse(req.body ?? null)
      if (!parsed.success) {
        const i = firstZodIssue(parsed.error)
        return sendError(res, 422, 'VALIDATION', i.message, i.field)
      }

      const { eventId, ticketCode } = parsed.data
      const out = await withConnection(async (conn) => {
        const resPlsql = await conn.execute<{
          result: 'ACCEPTED' | 'DUPLICATE' | 'REJECTED'
          reason: string
          ticketId: number | null
          firstScannedAt: Date | null
        }>(
          `BEGIN
             sp_check_in(
               p_ticket_code      => :ticketCode,
               p_event_id         => :eventId,
               p_staff_id         => :staffId,
               o_result           => :result,
               o_reason           => :reason,
               o_ticket_id        => :ticketId,
               o_first_scanned_at => :firstScannedAt
             );
           END;`,
          {
            ticketCode,
            eventId,
            staffId: req.user!.id,
            result: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 32 },
            reason: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 400 },
            ticketId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
            firstScannedAt: { dir: oracledb.BIND_OUT, type: oracledb.DATE },
          },
        )
        return resPlsql.outBinds!
      })

      const ticket = out.ticketId ? await loadTicketById(out.ticketId) : null
      return res.status(200).json({
        result: out.result,
        reason: out.reason,
        ticket: ticket && ticket.event.id === eventId ? ticket : null,
        scannedAt: new Date().toISOString(),
        firstScannedAt: toIsoUtc(out.firstScannedAt),
      })
    } catch (err) {
      const mapped = mapOracleError(err)
      if (mapped) return sendError(res, mapped.status, mapped.code, mapped.message, mapped.field)
      next(err)
    }
  },
)

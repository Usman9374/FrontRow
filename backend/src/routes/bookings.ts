import { Router } from 'express'
import oracledb from 'oracledb'
import { query, queryOne, withConnection, withTx } from '../db/oracle.js'
import { BookingBody } from '../schemas/index.js'
import { requireAuth } from '../utils/auth.js'
import { firstZodIssue, mapOracleError, sendError } from '../utils/errors.js'
import { requestHash } from '../utils/hash.js'
import {
  loadBookingView,
  loadTicketById,
  serializeTicket,
  type TicketDbRow,
} from '../utils/serializers.js'

const TIMEOUT_DELAY_MS = 15_000

export const bookingsRouter = Router()

bookingsRouter.post(
  '/bookings',
  requireAuth(['CUSTOMER', 'ADMIN'], 'Log in to book tickets.'),
  async (req, res, next) => {
    try {
      const parsed = BookingBody.safeParse(req.body ?? null)
      if (!parsed.success) {
        const i = firstZodIssue(parsed.error)
        return sendError(res, 422, 'VALIDATION', i.message, i.field)
      }

      const body = parsed.data
      const idemHeader = req.headers['idempotency-key']
      if (typeof idemHeader === 'string' && idemHeader.trim() && idemHeader.trim() !== body.clientRequestId) {
        return sendError(
          res,
          422,
          'VALIDATION',
          'Idempotency-Key header does not match clientRequestId.',
          'clientRequestId',
        )
      }

      const hash = requestHash(body)
      const crid = body.clientRequestId

      // Simulated bank decline: check idempotency, hold & promo first, then release hold + log BOOKING_FAILED
      if (body.paymentToken === 'tok_decline') {
        const declineOutcome = await withTx(async (conn) => {
          // 1) Check idempotency first
          const seen = await conn.execute<{
            BOOKING_ID: number
            REQUEST_HASH: string
            USER_ID: number
          }>(
            `SELECT booking_id, request_hash, user_id FROM bookings WHERE client_request_id = :crid`,
            { crid },
          )
          if (seen.rows && seen.rows.length > 0) {
            const row = seen.rows[0]
            if (row.REQUEST_HASH === hash && row.USER_ID === req.user!.id) {
              await conn.execute(
                `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
                 VALUES (:actorId, :uname, 'IDEMPOTENT_REPLAY', 'BOOKING', :bid, :crid,
                         'Same id, same body: returned the saved booking, nothing new written')`,
                { actorId: req.user!.id, uname: req.user!.fullName, bid: String(row.BOOKING_ID), crid },
              )
              return { kind: 'replay' as const, bookingId: row.BOOKING_ID }
            }
            await conn.execute(
              `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
               VALUES (:actorId, :uname, 'IDEMPOTENCY_CONFLICT', 'BOOKING', :bid, :crid,
                       'Same id, different body: refused (ORA-20010)')`,
              { actorId: req.user!.id, uname: req.user!.fullName, bid: String(row.BOOKING_ID), crid },
            )
            return { kind: 'conflict' as const }
          }

          // 2) Expire overdue holds, check hold & promo
          await conn.execute(`BEGIN sp_release_expired_holds(:eid); END;`, { eid: body.eventId })

          const hRes = await conn.execute<{
            HOLD_ID: string
            USER_ID: number
            EVENT_ID: number
            STATUS: string
            SUBTOTAL: number
          }>(
            `SELECT hold_id, user_id, event_id, status, subtotal FROM holds WHERE hold_id = :hid FOR UPDATE`,
            { hid: body.holdId },
          )
          const h = hRes.rows?.[0]
          if (!h || h.USER_ID !== req.user!.id) {
            return { kind: 'hold_not_found' as const }
          }
          if (h.EVENT_ID !== body.eventId) {
            return { kind: 'wrong_event' as const }
          }
          if (h.STATUS !== 'ACTIVE') {
            return { kind: 'hold_expired' as const, converted: h.STATUS === 'CONVERTED' }
          }

          if (body.promoCode) {
            await conn.execute(
              `DECLARE v_d NUMBER; BEGIN v_d := fn_apply_promo(:code, :eid, :sub); END;`,
              { code: body.promoCode, eid: body.eventId, sub: h.SUBTOTAL },
            )
          }

          // 3) Decline: release hold, free seats, log BOOKING_FAILED (no booking created)
          await conn.execute(`UPDATE holds SET status = 'RELEASED' WHERE hold_id = :hid`, {
            hid: body.holdId,
          })
          const verRes = await conn.execute<{ ver: number[] }>(
            `UPDATE events SET seat_version = seat_version + 1 WHERE event_id = :eid RETURNING seat_version INTO :ver`,
            { eid: body.eventId, ver: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } },
          )
          const newVer = verRes.outBinds!.ver[0]

          await conn.execute(
            `INSERT INTO seat_changes (event_id, version, seat_ext_id, status)
             SELECT es.event_id, :ver, s.ext_id, 'available'
               FROM event_seats es
               JOIN seats s ON s.seat_id = es.seat_id
              WHERE es.hold_id = :hid
                AND es.status = 'held'`,
            { ver: newVer, hid: body.holdId },
          )
          await conn.execute(
            `UPDATE event_seats
                SET status = 'available', hold_id = NULL, hold_until = NULL, version = :ver
              WHERE hold_id = :hid
                AND status = 'held'`,
            { ver: newVer, hid: body.holdId },
          )
          await conn.execute(
            `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
             VALUES (:actorId, :uname, 'BOOKING_FAILED', 'BOOKING', NULL, :crid,
                     'Payment declined: rolled back, hold released, no booking row')`,
            { actorId: req.user!.id, uname: req.user!.fullName, crid },
          )

          return { kind: 'declined' as const }
        })

        if (declineOutcome.kind === 'replay') {
          const view = await loadBookingView(declineOutcome.bookingId, true)
          return res.status(200).json(view)
        }
        if (declineOutcome.kind === 'conflict') {
          return sendError(
            res,
            409,
            'IDEMPOTENCY_CONFLICT',
            'This request id was already used for a different order. Start checkout again.',
          )
        }
        if (declineOutcome.kind === 'hold_not_found') {
          return sendError(res, 404, 'HOLD_NOT_FOUND', 'Your seat hold was not found. Pick your seats again.')
        }
        if (declineOutcome.kind === 'wrong_event') {
          return sendError(res, 422, 'VALIDATION', 'The hold is for a different event.')
        }
        if (declineOutcome.kind === 'hold_expired') {
          return sendError(
            res,
            409,
            'HOLD_EXPIRED',
            declineOutcome.converted
              ? 'These seats were already booked with another request.'
              : 'Your 10-minute hold ran out and the seats were released.',
          )
        }
        return sendError(
          res,
          402,
          'PAYMENT_DECLINED',
          'Your bank declined the payment. Nothing was charged and your seats were released.',
        )
      }

      // tok_ok or tok_timeout: execute atomic Oracle PL/SQL sp_book_seats
      const result = await withConnection(async (conn) => {
        const resPlsql = await conn.execute<{ bookingId: number; replayed: number }>(
          `BEGIN
             sp_book_seats(
               p_client_request_id => :crid,
               p_request_hash      => :hash,
               p_user_id           => :userId,
               p_event_id          => :eventId,
               p_hold_id           => :holdId,
               p_attendee_name     => :name,
               p_attendee_email    => :email,
               p_attendee_phone    => :phone,
               p_promo_code        => :promoCode,
               o_booking_id        => :bookingId,
               o_replayed          => :replayed
             );
           END;`,
          {
            crid,
            hash,
            userId: req.user!.id,
            eventId: body.eventId,
            holdId: body.holdId,
            name: body.attendee.fullName.trim(),
            email: body.attendee.email.trim().toLowerCase(),
            phone: body.attendee.phone.trim(),
            promoCode: body.promoCode ?? null,
            bookingId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
            replayed: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
          },
        )
        return {
          bookingId: resPlsql.outBinds!.bookingId,
          replayed: resPlsql.outBinds!.replayed === 1,
        }
      })

      const view = await loadBookingView(result.bookingId, result.replayed)
      if (!view) {
        return sendError(res, 500, 'INTERNAL', 'Could not load created booking.')
      }

      // Lost-response simulation: booking is already committed in Oracle, delay response 15s
      if (!result.replayed && body.paymentToken === 'tok_timeout') {
        await new Promise((resolve) => setTimeout(resolve, TIMEOUT_DELAY_MS))
      }

      return res.status(result.replayed ? 200 : 201).json(view)
    } catch (err) {
      const mapped = mapOracleError(err)
      if (mapped) return sendError(res, mapped.status, mapped.code, mapped.message, mapped.field)
      next(err)
    }
  },
)

bookingsRouter.get(
  '/me/bookings',
  requireAuth(['CUSTOMER', 'ADMIN'], 'Log in to view your bookings.'),
  async (req, res, next) => {
    try {
      const rows = await query<{ BOOKING_ID: number }>(
        `SELECT booking_id
           FROM bookings
          WHERE user_id = :userId
            AND status IN ('CONFIRMED', 'CANCELLED')
          ORDER BY created_at DESC, booking_id DESC`,
        { userId: req.user!.id },
      )
      const items = (await Promise.all(rows.map((r) => loadBookingView(r.BOOKING_ID, false)))).filter(
        (x): x is NonNullable<typeof x> => x !== null,
      )
      return res.status(200).json({ items })
    } catch (err) {
      next(err)
    }
  },
)

bookingsRouter.post(
  '/bookings/:id/cancel',
  requireAuth(['CUSTOMER', 'ADMIN'], 'Log in to manage bookings.'),
  async (req, res, next) => {
    try {
      const bookingId = Number(req.params.id)
      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        return sendError(res, 404, 'NOT_FOUND', 'That booking does not exist.')
      }

      await withConnection(async (conn) => {
        await conn.execute(
          `BEGIN sp_cancel_booking(p_booking_id => :bookingId, p_user_id => :userId); END;`,
          { bookingId, userId: req.user!.id },
        )
      })

      const view = await loadBookingView(bookingId, false)
      return res.status(200).json(view)
    } catch (err) {
      const mapped = mapOracleError(err)
      if (mapped) return sendError(res, mapped.status, mapped.code, mapped.message, mapped.field)
      next(err)
    }
  },
)

bookingsRouter.get(
  '/me/tickets',
  requireAuth(['CUSTOMER', 'ADMIN'], 'Log in to view your tickets.'),
  async (req, res, next) => {
    try {
      const rows = await query<TicketDbRow>(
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
          WHERE b.user_id = :userId
          ORDER BY e.starts_at ASC, t.ticket_id ASC`,
        { userId: req.user!.id },
      )
      return res.status(200).json({ items: rows.map(serializeTicket) })
    } catch (err) {
      next(err)
    }
  },
)

bookingsRouter.get(
  '/tickets/:code',
  requireAuth(['CUSTOMER', 'STAFF', 'ADMIN'], 'Log in first.'),
  async (req, res, next) => {
    try {
      const code = String(req.params.code).trim().toUpperCase()
      const row = await queryOne<{ TICKET_ID: number; USER_ID: number }>(
        `SELECT t.ticket_id, b.user_id
           FROM tickets t
           JOIN booking_items bi ON bi.item_id = t.item_id
           JOIN bookings b ON b.booking_id = bi.booking_id
          WHERE t.ticket_code = :code`,
        { code },
      )
      if (!row || (req.user!.role === 'CUSTOMER' && row.USER_ID !== req.user!.id)) {
        return sendError(res, 404, 'NOT_FOUND', 'That ticket does not exist.')
      }
      const ticket = await loadTicketById(row.TICKET_ID)
      return res.status(200).json(ticket)
    } catch (err) {
      next(err)
    }
  },
)

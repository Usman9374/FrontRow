import { Router } from 'express'
import oracledb from 'oracledb'
import { withConnection, withTx } from '../db/oracle.js'
import { HoldBody, PromoValidateBody } from '../schemas/index.js'
import { requireAuth } from '../utils/auth.js'
import { firstZodIssue, mapOracleError, sendError } from '../utils/errors.js'
import { loadHoldView } from '../utils/serializers.js'

export const holdsRouter = Router()

holdsRouter.post(
  '/holds',
  requireAuth(['CUSTOMER', 'ADMIN'], 'Log in to book tickets.'),
  async (req, res, next) => {
    try {
      const parsed = HoldBody.safeParse(req.body ?? null)
      if (!parsed.success) {
        const i = firstZodIssue(parsed.error)
        return sendError(res, 422, 'VALIDATION', i.message, i.field)
      }

      const { eventId, seatIds, standing, requestId } = parsed.data
      const out = await withConnection(async (conn) => {
        const result = await conn.execute<{ holdId: string; replayed: number }>(
          `BEGIN
             sp_hold_seats(
               p_event_id      => :eventId,
               p_user_id       => :userId,
               p_request_id    => :requestId,
               p_seat_ids_json => :seatIdsJson,
               p_standing_json => :standingJson,
               o_hold_id       => :holdId,
               o_replayed      => :replayed
             );
           END;`,
          {
            eventId,
            userId: req.user!.id,
            requestId,
            seatIdsJson: JSON.stringify(seatIds),
            standingJson: JSON.stringify(standing),
            holdId: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 32 },
            replayed: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
          },
        )
        return {
          holdId: result.outBinds!.holdId,
          replayed: result.outBinds!.replayed === 1,
        }
      })

      const view = await loadHoldView(out.holdId)
      if (!view) {
        return sendError(res, 500, 'INTERNAL', 'Could not load created hold.')
      }
      return res.status(out.replayed ? 200 : 201).json(view)
    } catch (err) {
      const mapped = mapOracleError(err)
      if (mapped) return sendError(res, mapped.status, mapped.code, mapped.message, mapped.field)
      next(err)
    }
  },
)

holdsRouter.get(
  '/holds/:id',
  requireAuth(['CUSTOMER', 'ADMIN'], 'Log in to book tickets.'),
  async (req, res, next) => {
    try {
      const holdId = String(req.params.id)
      const ownerId = await withConnection(async (conn) => {
        await conn.execute(`BEGIN sp_release_expired_holds(NULL); END;`)
        const r = await conn.execute<{ USER_ID: number }>(
          `SELECT user_id FROM holds WHERE hold_id = :holdId AND user_id = :userId`,
          { holdId, userId: req.user!.id },
        )
        return r.rows?.[0]?.USER_ID ?? null
      })

      if (!ownerId) {
        return sendError(res, 404, 'HOLD_NOT_FOUND', 'That hold does not exist or has ended.')
      }
      const view = await loadHoldView(holdId)
      if (!view) {
        return sendError(res, 404, 'HOLD_NOT_FOUND', 'That hold does not exist or has ended.')
      }
      return res.status(200).json(view)
    } catch (err) {
      next(err)
    }
  },
)

holdsRouter.delete(
  '/holds/:id',
  requireAuth(['CUSTOMER', 'ADMIN'], 'Log in to book tickets.'),
  async (req, res, next) => {
    try {
      const holdId = String(req.params.id)
      const found = await withTx(async (conn) => {
        const hRes = await conn.execute<{ HOLD_ID: string; EVENT_ID: number; STATUS: string }>(
          `SELECT hold_id, event_id, status
             FROM holds
            WHERE hold_id = :holdId
              AND user_id = :userId
              FOR UPDATE`,
          { holdId, userId: req.user!.id },
        )
        const h = hRes.rows?.[0]
        if (!h) return false

        if (h.STATUS === 'ACTIVE') {
          await conn.execute(`UPDATE holds SET status = 'RELEASED' WHERE hold_id = :holdId`, {
            holdId,
          })

          const verRes = await conn.execute<{ ver: number[] }>(
            `UPDATE events
                SET seat_version = seat_version + 1
              WHERE event_id = :eventId
              RETURNING seat_version INTO :ver`,
            { eventId: h.EVENT_ID, ver: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } },
          )
          const newVer = verRes.outBinds!.ver[0]

          await conn.execute(
            `INSERT INTO seat_changes (event_id, version, seat_ext_id, status)
             SELECT es.event_id, :ver, s.ext_id, 'available'
               FROM event_seats es
               JOIN seats s ON s.seat_id = es.seat_id
              WHERE es.hold_id = :holdId
                AND es.status = 'held'`,
            { ver: newVer, holdId },
          )

          await conn.execute(
            `UPDATE event_seats
                SET status = 'available', hold_id = NULL, hold_until = NULL, version = :ver
              WHERE hold_id = :holdId
                AND status = 'held'`,
            { ver: newVer, holdId },
          )

          await conn.execute(
            `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
             VALUES (:actorId, :uname, 'HOLD_RELEASED', 'HOLD', :holdId, NULL, 'Released early by the customer')`,
            { actorId: req.user!.id, uname: req.user!.fullName, holdId },
          )
        }
        return true
      })

      if (!found) {
        return sendError(res, 404, 'HOLD_NOT_FOUND', 'That hold does not exist.')
      }
      const view = await loadHoldView(holdId)
      return res.status(200).json(view)
    } catch (err) {
      next(err)
    }
  },
)

holdsRouter.post(
  '/promo/validate',
  requireAuth(['CUSTOMER', 'ADMIN'], 'Log in to book tickets.'),
  async (req, res, next) => {
    try {
      const parsed = PromoValidateBody.safeParse(req.body ?? null)
      if (!parsed.success) {
        return sendError(res, 422, 'VALIDATION', 'Enter a promo code.', 'promoCode')
      }
      const code = parsed.data.code.trim().toUpperCase()
      const { eventId, subtotal } = parsed.data

      const result = await withConnection(async (conn) => {
        const discRes = await conn.execute<{ discount: number }>(
          `BEGIN :discount := fn_apply_promo(:code, :eventId, :subtotal); END;`,
          {
            code,
            eventId,
            subtotal,
            discount: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
          },
        )
        const promoRes = await conn.execute<{
          CODE: string
          KIND: 'PERCENT' | 'FIXED'
          AMOUNT: number
        }>(
          `SELECT code, kind, amount FROM promo_codes WHERE UPPER(code) = :code`,
          { code },
        )
        const promo = promoRes.rows![0]
        return {
          code: promo.CODE,
          kind: promo.KIND,
          amount: promo.AMOUNT,
          discount: discRes.outBinds!.discount,
        }
      })

      return res.status(200).json(result)
    } catch (err) {
      const mapped = mapOracleError(err)
      if (mapped) return sendError(res, mapped.status, mapped.code, mapped.message, mapped.field)
      next(err)
    }
  },
)

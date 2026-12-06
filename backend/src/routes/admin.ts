import { Router } from 'express'
import { query, queryOne, withTx } from '../db/oracle.js'
import { AdminUserPatch, RejectBody, type Role } from '../schemas/index.js'
import { requireAuth } from '../utils/auth.js'
import { addKarachiDays, karachiDayBounds, karachiDayKey, requireIsoUtc } from '../utils/dates.js'
import { firstZodIssue, sendError } from '../utils/errors.js'
import {
  loadAdminUser,
  loadStudioEvents,
  type EventListingRow,
} from '../utils/serializers.js'

export const adminRouter = Router()

adminRouter.get(
  '/admin/stats',
  requireAuth(['ADMIN'], 'Admin access required.'),
  async (_req, res, next) => {
    try {
      const todayKey = karachiDayKey()
      const start30Key = addKarachiDays(todayKey, -29)
      const { start: start30 } = karachiDayBounds(start30Key)
      const { start: todayStart } = karachiDayBounds(todayKey)

      const [userCounts, eventCounts, dailyRows, todayBookingsRow, todayCheckInsRow] =
        await Promise.all([
          query<{ ROLE_NAME: Role; STATUS: 'ACTIVE' | 'DISABLED'; CNT: number }>(
            `SELECT r.role_name, u.status, COUNT(*) AS cnt
               FROM users u
               JOIN roles r ON r.role_id = u.role_id
              GROUP BY r.role_name, u.status`,
          ),
          query<{ STATUS: string; CNT: number }>(
            `SELECT status, COUNT(*) AS cnt FROM events GROUP BY status`,
          ),
          query<{ DAY: string; TICKETS: number; REVENUE: number }>(
            `SELECT TO_CHAR(CAST(b.created_at AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD') AS day,
                    NVL(SUM(bi.qty), 0) AS tickets,
                    NVL(SUM(ROUND(bi.qty * bi.unit_price * CASE WHEN b.subtotal > 0 THEN b.total / b.subtotal ELSE 1 END)), 0) AS revenue
               FROM bookings b
               JOIN booking_items bi ON bi.booking_id = b.booking_id
               JOIN events e ON e.event_id = b.event_id
              WHERE b.status = 'CONFIRMED'
                AND e.status IN ('PUBLISHED', 'COMPLETED')
                AND b.created_at >= :start30
              GROUP BY TO_CHAR(CAST(b.created_at AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD')`,
            { start30 },
          ),
          queryOne<{ CNT: number }>(
            `SELECT COUNT(*) AS cnt
               FROM bookings b
               JOIN events e ON e.event_id = b.event_id
              WHERE b.status = 'CONFIRMED'
                AND e.status IN ('PUBLISHED', 'COMPLETED')
                AND b.created_at >= :todayStart`,
            { todayStart },
          ),
          queryOne<{ CNT: number }>(
            `SELECT COUNT(*) AS cnt
               FROM check_ins c
               JOIN events e ON e.event_id = c.event_id
              WHERE c.result = 'ACCEPTED'
                AND e.status IN ('PUBLISHED', 'COMPLETED')
                AND c.scanned_at >= :todayStart`,
            { todayStart },
          ),
        ])

      const usersByRole = { CUSTOMER: 0, ORGANIZER: 0, STAFF: 0, ADMIN: 0 }
      let disabledUsers = 0
      for (const r of userCounts) {
        if (r.STATUS === 'ACTIVE') usersByRole[r.ROLE_NAME] += r.CNT
        else disabledUsers += r.CNT
      }

      const evMap = new Map(eventCounts.map((r) => [r.STATUS, r.CNT]))
      const dayMap = new Map(dailyRows.map((r) => [r.DAY, r]))
      const daily: { day: string; tickets: number; revenue: number }[] = []
      let ticketsSold30d = 0
      let revenue30d = 0
      for (let i = 29; i >= 0; i--) {
        const day = addKarachiDays(todayKey, -i)
        const hit = dayMap.get(day)
        const tickets = hit?.TICKETS ?? 0
        const revenue = hit?.REVENUE ?? 0
        ticketsSold30d += tickets
        revenue30d += revenue
        daily.push({ day, tickets, revenue })
      }

      return res.status(200).json({
        usersByRole,
        disabledUsers,
        events: {
          draft: evMap.get('DRAFT') ?? 0,
          pending: evMap.get('PENDING') ?? 0,
          published: evMap.get('PUBLISHED') ?? 0,
          completed: evMap.get('COMPLETED') ?? 0,
        },
        ticketsSold30d,
        revenue30d,
        bookingsToday: todayBookingsRow?.CNT ?? 0,
        checkInsToday: todayCheckInsRow?.CNT ?? 0,
        daily,
      })
    } catch (err) {
      next(err)
    }
  },
)

adminRouter.get(
  '/admin/users',
  requireAuth(['ADMIN'], 'Admin access required.'),
  async (req, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''
      const role = typeof req.query.role === 'string' ? req.query.role.trim() : ''

      const where: string[] = ['1=1']
      const binds: Record<string, unknown> = {}
      if (q) {
        where.push(`LOWER(u.full_name || ' ' || u.email) LIKE :q`)
        binds.q = `%${q}%`
      }
      if (role) {
        where.push(`r.role_name = :role`)
        binds.role = role
      }

      const rows = await query<{
        USER_ID: number
        FULL_NAME: string
        EMAIL: string
        ROLE_NAME: Role
        STATUS: 'ACTIVE' | 'DISABLED'
        BOOKINGS: number
        EVENTS: number
      }>(
        `SELECT u.user_id, u.full_name, u.email, r.role_name, u.status,
                (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.user_id) AS bookings,
                (SELECT COUNT(*) FROM events e WHERE e.organizer_user_id = u.user_id) AS events
           FROM users u
           JOIN roles r ON r.role_id = u.role_id
          WHERE ${where.join(' AND ')}
          ORDER BY u.user_id ASC`,
        binds,
      )

      return res.status(200).json({
        items: rows.map((r) => ({
          id: r.USER_ID,
          fullName: r.FULL_NAME,
          email: r.EMAIL,
          role: r.ROLE_NAME,
          status: r.STATUS,
          bookings: r.BOOKINGS,
          events: r.EVENTS,
        })),
      })
    } catch (err) {
      next(err)
    }
  },
)

adminRouter.patch(
  '/admin/users/:id',
  requireAuth(['ADMIN'], 'Admin access required.'),
  async (req, res, next) => {
    try {
      const targetId = Number(req.params.id)
      if (!Number.isInteger(targetId) || targetId <= 0) {
        return sendError(res, 404, 'NOT_FOUND', 'That user does not exist.')
      }

      const existing = await queryOne<{
        USER_ID: number
        EMAIL: string
        ROLE_NAME: Role
        STATUS: 'ACTIVE' | 'DISABLED'
      }>(
        `SELECT u.user_id, u.email, r.role_name, u.status
           FROM users u
           JOIN roles r ON r.role_id = u.role_id
          WHERE u.user_id = :id`,
        { id: targetId },
      )
      if (!existing) {
        return sendError(res, 404, 'NOT_FOUND', 'That user does not exist.')
      }

      const parsed = AdminUserPatch.safeParse(req.body ?? null)
      if (!parsed.success) {
        const i = firstZodIssue(parsed.error)
        return sendError(res, 422, 'VALIDATION', i.message, i.field)
      }
      const patch = parsed.data
      if (patch.role === undefined && patch.status === undefined) {
        return sendError(res, 422, 'VALIDATION', 'Change the role or the status.', null)
      }
      if (targetId === req.user!.id) {
        return sendError(
          res,
          422,
          'SELF_CHANGE',
          'You can’t change your own role or status.',
          patch.role ? 'role' : 'status',
        )
      }

      const nextRole = patch.role ?? existing.ROLE_NAME
      const nextStatus = patch.status ?? existing.STATUS
      const bumpVersion = patch.status === 'DISABLED' ? 1 : 0

      await withTx(async (conn) => {
        const roleRow = await conn.execute<{ ROLE_ID: number }>(
          `SELECT role_id FROM roles WHERE role_name = :roleName`,
          { roleName: nextRole },
        )
        const roleId = roleRow.rows![0].ROLE_ID

        await conn.execute(
          `UPDATE users
              SET role_id = :roleId,
                  status = :status,
                  token_version = token_version + :bump
            WHERE user_id = :id`,
          { roleId, status: nextStatus, bump: bumpVersion, id: targetId },
        )

        // Ensure organizer row exists if promoted to ORGANIZER
        if (nextRole === 'ORGANIZER') {
          await conn.execute(
            `MERGE INTO organizers o
             USING (SELECT :targetUserId AS user_id FROM dual) s
                ON (o.user_id = s.user_id)
              WHEN NOT MATCHED THEN
                INSERT (user_id, org_name, approved)
                VALUES (:targetUserId, (SELECT full_name FROM users WHERE user_id = :targetUserId), 'Y')`,
            { targetUserId: targetId },
          )
        }

        const before = `${existing.ROLE_NAME}/${existing.STATUS}`
        const after = `${nextRole}/${nextStatus}`
        await conn.execute(
          `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
           VALUES (:aid, :aname, 'USER_UPDATED', 'USER', :eid, NULL, :details)`,
          {
            aid: req.user!.id,
            aname: req.user!.fullName,
            eid: String(targetId),
            details: `${existing.EMAIL}: ${before} → ${after}`,
          },
        )
      })

      const updated = await loadAdminUser(targetId)
      return res.status(200).json(updated)
    } catch (err) {
      next(err)
    }
  },
)

adminRouter.get(
  '/admin/events',
  requireAuth(['ADMIN'], 'Admin access required.'),
  async (req, res, next) => {
    try {
      const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : 'PENDING'
      const rows = await query<EventListingRow>(
        `SELECT * FROM v_event_listing WHERE status = :status ORDER BY starts_at ASC`,
        { status },
      )
      const items = await loadStudioEvents(rows)
      return res.status(200).json({ items })
    } catch (err) {
      next(err)
    }
  },
)

adminRouter.post(
  '/admin/events/:id/approve',
  requireAuth(['ADMIN'], 'Admin access required.'),
  async (req, res, next) => {
    try {
      const eventId = Number(req.params.id)
      if (!Number.isInteger(eventId) || eventId <= 0) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }

      const ev = await queryOne<{ EVENT_ID: number; TITLE: string; STATUS: string; SALE_END: Date }>(
        `SELECT event_id, title, status, sale_end FROM events WHERE event_id = :id`,
        { id: eventId },
      )
      if (!ev) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }
      if (ev.STATUS !== 'PENDING') {
        return sendError(
          res,
          409,
          'BAD_STATUS',
          `Only pending events can be reviewed (this one is ${ev.STATUS.toLowerCase()}).`,
        )
      }
      if (new Date(ev.SALE_END).getTime() <= Date.now()) {
        return sendError(
          res,
          422,
          'SALE_CLOSED',
          'The sale window has already closed. Ask the organizer to change the dates.',
        )
      }

      await withTx(async (conn) => {
        await conn.execute(
          `UPDATE events SET status = 'PUBLISHED', reject_reason = NULL WHERE event_id = :id`,
          { id: eventId },
        )
        await conn.execute(
          `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
           VALUES (:aid, :aname, 'EVENT_APPROVED', 'EVENT', :eid, NULL, :details)`,
          {
            aid: req.user!.id,
            aname: req.user!.fullName,
            eid: String(eventId),
            details: ev.TITLE,
          },
        )
      })

      const row = await queryOne<EventListingRow>(
        `SELECT * FROM v_event_listing WHERE event_id = :id`,
        { id: eventId },
      )
      const [item] = await loadStudioEvents([row!])
      return res.status(200).json(item)
    } catch (err) {
      next(err)
    }
  },
)

adminRouter.post(
  '/admin/events/:id/reject',
  requireAuth(['ADMIN'], 'Admin access required.'),
  async (req, res, next) => {
    try {
      const eventId = Number(req.params.id)
      if (!Number.isInteger(eventId) || eventId <= 0) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }

      const ev = await queryOne<{ EVENT_ID: number; TITLE: string; STATUS: string }>(
        `SELECT event_id, title, status FROM events WHERE event_id = :id`,
        { id: eventId },
      )
      if (!ev) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }
      // BAD_STATUS checked BEFORE body validation per spec
      if (ev.STATUS !== 'PENDING') {
        return sendError(
          res,
          409,
          'BAD_STATUS',
          `Only pending events can be reviewed (this one is ${ev.STATUS.toLowerCase()}).`,
        )
      }

      const parsed = RejectBody.safeParse(req.body ?? null)
      if (!parsed.success) {
        const i = firstZodIssue(parsed.error)
        return sendError(res, 422, 'VALIDATION', i.message, i.field)
      }
      const reason = parsed.data.reason

      await withTx(async (conn) => {
        await conn.execute(
          `UPDATE events SET status = 'DRAFT', reject_reason = :reason WHERE event_id = :id`,
          { id: eventId, reason },
        )
        await conn.execute(
          `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
           VALUES (:aid, :aname, 'EVENT_REJECTED', 'EVENT', :eid, NULL, :details)`,
          {
            aid: req.user!.id,
            aname: req.user!.fullName,
            eid: String(eventId),
            details: `${ev.TITLE}: ${reason}`,
          },
        )
      })

      const row = await queryOne<EventListingRow>(
        `SELECT * FROM v_event_listing WHERE event_id = :id`,
        { id: eventId },
      )
      const [item] = await loadStudioEvents([row!])
      return res.status(200).json(item)
    } catch (err) {
      next(err)
    }
  },
)

adminRouter.get(
  '/admin/audit',
  requireAuth(['ADMIN'], 'Admin access required.'),
  async (req, res, next) => {
    try {
      const crid =
        typeof req.query.clientRequestId === 'string' ? req.query.clientRequestId.trim() : ''
      const action = typeof req.query.action === 'string' ? req.query.action.trim() : ''
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''
      const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50) || 50))

      const where: string[] = ['1=1']
      const binds: Record<string, unknown> = { limit }

      if (crid) {
        where.push(`client_request_id LIKE :crid || '%'`)
        binds.crid = crid
      }
      if (action) {
        where.push(`action LIKE :action || '%'`)
        binds.action = action
      }
      if (q) {
        where.push(`LOWER(actor_name || ' ' || details || ' ' || NVL(entity_id, '')) LIKE :q`)
        binds.q = `%${q}%`
      }

      const rows = await query<{
        AUDIT_ID: number
        ACTOR_ID: number | null
        ACTOR_NAME: string
        ACTION: string
        ENTITY: string
        ENTITY_ID: string | null
        CLIENT_REQUEST_ID: string | null
        DETAILS: string
        CREATED_AT: Date
      }>(
        `SELECT audit_id, actor_id, actor_name, action, entity, entity_id,
                client_request_id, details, created_at
           FROM audit_log
          WHERE ${where.join(' AND ')}
          ORDER BY audit_id DESC
          FETCH NEXT :limit ROWS ONLY`,
        binds,
      )

      return res.status(200).json({
        items: rows.map((r) => ({
          id: r.AUDIT_ID,
          actorId: r.ACTOR_ID ?? null,
          actorName: r.ACTOR_NAME,
          action: r.ACTION,
          entity: r.ENTITY,
          entityId: r.ENTITY_ID ?? null,
          clientRequestId: r.CLIENT_REQUEST_ID ?? null,
          details: r.DETAILS,
          createdAt: requireIsoUtc(r.CREATED_AT),
        })),
      })
    } catch (err) {
      next(err)
    }
  },
)

import { Router } from 'express'
import { query, queryOne, withTx } from '../db/oracle.js'
import { requireAuth } from '../utils/auth.js'
import { sendError } from '../utils/errors.js'
import { loadTiersByEventIds, serializeEvent, type EventListingRow } from '../utils/serializers.js'

export const favouritesRouter = Router()

async function loadFavourites(userId: number) {
  const rows = await query<EventListingRow>(
    `SELECT v.*
       FROM favourites f
       JOIN v_event_listing v ON v.event_id = f.event_id
      WHERE f.user_id = :userId
        AND v.status = 'PUBLISHED'
      ORDER BY v.starts_at ASC`,
    { userId },
  )
  const tiersMap = await loadTiersByEventIds(rows.map((r) => r.EVENT_ID))
  const items = rows.map((r) => serializeEvent(r, tiersMap.get(r.EVENT_ID) ?? []))
  return { ids: items.map((e) => e.id), items }
}

favouritesRouter.get(
  '/me/favourites',
  requireAuth(['CUSTOMER'], 'Log in to save events.'),
  async (req, res, next) => {
    try {
      const data = await loadFavourites(req.user!.id)
      return res.status(200).json(data)
    } catch (err) {
      next(err)
    }
  },
)

favouritesRouter.put(
  '/me/favourites/:eventId',
  requireAuth(['CUSTOMER'], 'Log in to save events.'),
  async (req, res, next) => {
    try {
      const eventId = Number(req.params.eventId)
      if (!Number.isInteger(eventId) || eventId <= 0) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }
      const exists = await queryOne<{ EVENT_ID: number }>(
        `SELECT event_id FROM events WHERE event_id = :eventId AND status = 'PUBLISHED'`,
        { eventId },
      )
      if (!exists) {
        return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
      }

      await withTx(async (conn) => {
        await conn.execute(
          `MERGE INTO favourites f
           USING (SELECT :userId AS user_id, :eventId AS event_id FROM dual) src
              ON (f.user_id = src.user_id AND f.event_id = src.event_id)
            WHEN NOT MATCHED THEN
              INSERT (user_id, event_id) VALUES (src.user_id, src.event_id)`,
          { userId: req.user!.id, eventId },
        )
      })

      const data = await loadFavourites(req.user!.id)
      return res.status(200).json(data)
    } catch (err) {
      next(err)
    }
  },
)

favouritesRouter.delete(
  '/me/favourites/:eventId',
  requireAuth(['CUSTOMER'], 'Log in to save events.'),
  async (req, res, next) => {
    try {
      const eventId = Number(req.params.eventId)
      if (Number.isInteger(eventId) && eventId > 0) {
        await withTx(async (conn) => {
          await conn.execute(
            `DELETE FROM favourites WHERE user_id = :userId AND event_id = :eventId`,
            { userId: req.user!.id, eventId },
          )
        })
      }
      const data = await loadFavourites(req.user!.id)
      return res.status(200).json(data)
    } catch (err) {
      next(err)
    }
  },
)

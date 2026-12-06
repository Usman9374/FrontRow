import { Router } from 'express'
import { reviewsCollection } from '../db/mongo.js'
import { queryOne } from '../db/oracle.js'
import { ReviewBody } from '../schemas/index.js'
import type { AuthUser } from '../utils/auth.js'
import { toIsoUtc } from '../utils/dates.js'
import { firstZodIssue, sendError } from '../utils/errors.js'
import { shortName } from '../utils/hash.js'

export const reviewsRouter = Router()

async function findPublicEvent(eventId: number) {
  return queryOne<{ EVENT_ID: number; STARTS_AT: Date }>(
    `SELECT event_id, starts_at
       FROM events
      WHERE event_id = :eventId
        AND status IN ('PUBLISHED', 'COMPLETED')`,
    { eventId },
  )
}

async function findAttendedTicket(userId: number, eventId: number, startsAt: Date) {
  const started = new Date(startsAt).getTime() <= Date.now()
  return queryOne<{ TICKET_CODE: string }>(
    `SELECT t.ticket_code
       FROM tickets t
       JOIN booking_items bi ON bi.item_id = t.item_id
       JOIN bookings b ON b.booking_id = bi.booking_id
      WHERE b.user_id = :userId
        AND t.event_id = :eventId
        AND (
          t.status = 'USED'
          OR (:started = 1 AND t.status = 'VALID')
        )
        AND ROWNUM = 1`,
    { userId, eventId, started: started ? 1 : 0 },
  )
}

async function reviewEligibility(
  user: AuthUser | null | undefined,
  eventId: number,
  startsAt: Date,
): Promise<{ reason: string | null; ticketCode?: string }> {
  if (!user) return { reason: 'Log in to write a review.' }
  if (user.role !== 'CUSTOMER') return { reason: 'Only customers who attended can write reviews.' }

  const col = await reviewsCollection()
  const existing = await col.findOne({ eventId, userId: user.id }, { projection: { _id: 1 } })
  if (existing) return { reason: 'You have already reviewed this event.' }

  const ticket = await findAttendedTicket(user.id, eventId, startsAt)
  if (!ticket) return { reason: 'Reviews open to ticket holders once the event has started.' }

  return { reason: null, ticketCode: ticket.TICKET_CODE }
}

reviewsRouter.get('/events/:id/reviews', async (req, res, next) => {
  try {
    const eventId = Number(req.params.id)
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
    }
    const event = await findPublicEvent(eventId)
    if (!event) {
      return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
    }

    const col = await reviewsCollection()
    const [docs, aggRows, elig] = await Promise.all([
      col
        .find({ eventId }, { projection: { ticketCode: 0 } })
        .sort({ createdAt: -1 })
        .toArray(),
      col
        .aggregate<{ _id: number; count: number; sum: number }>([
          { $match: { eventId } },
          {
            $group: {
              _id: '$rating',
              count: { $sum: 1 },
              sum: { $sum: '$rating' },
            },
          },
        ])
        .toArray(),
      reviewEligibility(req.user, eventId, event.STARTS_AT),
    ])

    const breakdown = [0, 0, 0, 0, 0]
    let totalCount = 0
    let totalSum = 0
    for (const row of aggRows) {
      if (row._id >= 1 && row._id <= 5) {
        breakdown[row._id - 1] = row.count
      }
      totalCount += row.count
      totalSum += row.sum
    }
    const average = totalCount > 0 ? Math.round((totalSum / totalCount) * 10) / 10 : 0

    return res.status(200).json({
      items: docs.map((d) => ({
        _id: String(d._id),
        eventId: d.eventId,
        userId: d.userId,
        userName: d.userName,
        rating: d.rating,
        title: d.title,
        body: d.body,
        tags: d.tags ?? [],
        createdAt: toIsoUtc(d.createdAt) ?? new Date().toISOString(),
      })),
      count: totalCount,
      average,
      breakdown,
      canReview: elig.reason === null,
      reason: elig.reason,
    })
  } catch (err) {
    next(err)
  }
})

reviewsRouter.post('/events/:id/reviews', async (req, res, next) => {
  try {
    const eventId = Number(req.params.id)
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
    }
    const event = await findPublicEvent(eventId)
    if (!event) {
      return sendError(res, 404, 'NOT_FOUND', 'That event does not exist.')
    }
    if (!req.user) {
      return sendError(res, 401, 'UNAUTHENTICATED', 'Log in to write a review.')
    }

    // Permission checked before body validation per spec
    const elig = await reviewEligibility(req.user, eventId, event.STARTS_AT)
    if (elig.reason !== null || !elig.ticketCode) {
      return sendError(
        res,
        req.user.role === 'CUSTOMER' ? 409 : 403,
        'REVIEW_NOT_ALLOWED',
        elig.reason ?? 'Not allowed to review.',
      )
    }

    const parsed = ReviewBody.safeParse(req.body ?? null)
    if (!parsed.success) {
      const i = firstZodIssue(parsed.error)
      return sendError(res, 422, 'VALIDATION', i.message, i.field)
    }

    const col = await reviewsCollection()
    const now = new Date()
    const doc = {
      eventId,
      userId: req.user.id,
      userName: shortName(req.user.fullName),
      ticketCode: elig.ticketCode,
      rating: parsed.data.rating,
      title: parsed.data.title,
      body: parsed.data.body,
      tags: parsed.data.tags,
      createdAt: now,
    }

    try {
      const ins = await col.insertOne(doc)
      return res.status(201).json({
        _id: String(ins.insertedId),
        eventId: doc.eventId,
        userId: doc.userId,
        userName: doc.userName,
        rating: doc.rating,
        title: doc.title,
        body: doc.body,
        tags: doc.tags,
        createdAt: now.toISOString(),
      })
    } catch (mongoErr: unknown) {
      if ((mongoErr as { code?: number })?.code === 11000) {
        return sendError(res, 409, 'REVIEW_NOT_ALLOWED', 'You have already reviewed this event.')
      }
      throw mongoErr
    }
  } catch (err) {
    next(err)
  }
})

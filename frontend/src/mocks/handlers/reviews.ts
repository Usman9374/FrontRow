// Reviews: the MongoDB-backed feature (collection `reviews`, docs/ORACLE_HANDOFF.md).
// Everyone can read them. Customers who went to the event (a USED ticket, or a valid
// ticket for an event that has already started) can write one review each.

import { http, HttpResponse } from 'msw'
import { ReviewBody } from '@/api/schemas'
import { db } from '../db'
import { apiError, latency, userFromRequest } from '../http'
import { ledger, saveLedger, type ReviewDoc } from '../ledger'
import type { DbUser } from '../seed'

const findEvent = (id: unknown) =>
  db.events.find(
    (e) => e.id === Number(id) && (e.status === 'PUBLISHED' || e.status === 'COMPLETED'),
  )

/** Why this user can't review yet, or null when they can. */
function reviewBlock(user: DbUser | null, eventId: number): string | null {
  if (!user) return 'Log in to write a review.'
  if (user.role !== 'CUSTOMER') return 'Only customers who attended can write reviews.'
  if (ledger.reviews.some((r) => r.eventId === eventId && r.userId === user.id))
    return 'You have already reviewed this event.'
  if (!attendedTicket(user.id, eventId))
    return 'Reviews open to ticket holders once the event has started.'
  return null
}

function attendedTicket(userId: number, eventId: number) {
  const event = db.events.find((e) => e.id === eventId)!
  const started = new Date(event.startsAt).getTime() <= Date.now()
  return ledger.tickets.find(
    (t) =>
      t.userId === userId &&
      t.eventId === eventId &&
      (t.status === 'USED' || (t.status === 'VALID' && started)),
  )
}

const publicReview = ({ ticketCode: _t, ...r }: ReviewDoc) => r

export const reviewHandlers = [
  // db.reviews.find({ eventId }).sort({ createdAt: -1 })
  http.get('/api/events/:id/reviews', async ({ params, request }) => {
    await latency()
    const event = findEvent(params.id)
    if (!event) return apiError(404, 'NOT_FOUND', 'That event does not exist.')
    const user = userFromRequest(request)
    const docs = ledger.reviews
      .filter((r) => r.eventId === event.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    const breakdown = [1, 2, 3, 4, 5].map((n) => docs.filter((r) => r.rating === n).length)
    const average = docs.length ? docs.reduce((n, r) => n + r.rating, 0) / docs.length : 0
    const block = reviewBlock(user, event.id)
    return HttpResponse.json({
      items: docs.map(publicReview),
      count: docs.length,
      average: Math.round(average * 10) / 10,
      breakdown,
      canReview: block === null,
      reason: block,
    })
  }),

  // db.reviews.insertOne({...})
  http.post('/api/events/:id/reviews', async ({ params, request }) => {
    await latency()
    const event = findEvent(params.id)
    if (!event) return apiError(404, 'NOT_FOUND', 'That event does not exist.')
    const user = userFromRequest(request)
    if (!user) return apiError(401, 'UNAUTHENTICATED', 'Log in to write a review.')
    const block = reviewBlock(user, event.id)
    if (block) return apiError(user.role === 'CUSTOMER' ? 409 : 403, 'REVIEW_NOT_ALLOWED', block)
    const parsed = ReviewBody.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return apiError(422, 'VALIDATION', issue.message, String(issue.path[0] ?? ''))
    }
    const ticket = attendedTicket(user.id, event.id)!
    const doc: ReviewDoc = {
      _id: crypto.randomUUID().replace(/-/g, '').slice(0, 24),
      eventId: event.id,
      userId: user.id,
      userName: shortName(user.fullName),
      ticketCode: ticket.code,
      ...parsed.data,
      createdAt: new Date().toISOString(),
    }
    ledger.reviews.push(doc)
    saveLedger()
    return HttpResponse.json(publicReview(doc), { status: 201 })
  }),
]

/** "Ayesha Khan" → "Ayesha K." */
function shortName(full: string) {
  const [first, ...rest] = full.trim().split(/\s+/)
  return rest.length ? `${first} ${rest.at(-1)![0]}.` : first
}

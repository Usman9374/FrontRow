// Admin: platform stats, users and roles, the event approval queue and the audit log.

import { brandOf } from '../organizers'
import { http, HttpResponse } from 'msw'
import { AdminUserPatch, RejectBody } from '@/api/schemas'
import { checkInsFor, dailySeries, eventBookings } from '../analytics'
import { db, persist } from '../db'
import { apiError, iso, latency, signedIn } from '../http'
import { audit, ledger, saveLedger } from '../ledger'
import type { DbUser } from '../seed'
import { upsertEvent } from '../studio'
import { studioEventView } from './studio'

const firstIssue = (issues: { message: string; path: PropertyKey[] }[]) => ({
  message: issues[0].message,
  field: issues[0].path.map(String).join('.') || null,
})

function adminUser(u: DbUser) {
  return {
    id: u.id,
    fullName: u.fullName,
    email: u.email,
    role: u.role,
    orgName: u.role === 'ORGANIZER' ? brandOf(u.id) : null,
    status: u.status,
    bookings: ledger.bookings.filter((b) => b.userId === u.id).length,
    events: db.events.filter((e) => e.organizerId === u.id).length,
  }
}

const startOfToday = () => {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export const adminHandlers = [
  http.get('/api/admin/stats', async ({ request }) => {
    await latency()
    const g = signedIn(request, ['ADMIN'])
    if (g.error) return g.error
    const usersByRole = { CUSTOMER: 0, ORGANIZER: 0, STAFF: 0, ADMIN: 0 }
    for (const u of db.users) if (u.status === 'ACTIVE') usersByRole[u.role]++
    const listed = db.events.filter((e) => e.status === 'PUBLISHED' || e.status === 'COMPLETED')
    const daily = dailySeries(listed, 30)
    const today = startOfToday()
    const bookingsToday = listed.reduce(
      (n, e) =>
        n +
        new Set(
          eventBookings(e)
            .filter((b) => b.createdAt >= today && b.status === 'CONFIRMED')
            .map((b) => b.ref),
        ).size,
      0,
    )
    const count = (s: string) => db.events.filter((e) => e.status === s).length
    return HttpResponse.json({
      usersByRole,
      disabledUsers: db.users.filter((u) => u.status === 'DISABLED').length,
      events: {
        draft: count('DRAFT'),
        pending: count('PENDING'),
        published: count('PUBLISHED'),
        completed: count('COMPLETED'),
      },
      ticketsSold30d: daily.reduce((n, d) => n + d.tickets, 0),
      revenue30d: daily.reduce((n, d) => n + d.revenue, 0),
      bookingsToday,
      checkInsToday: checkInsFor(listed, today, Date.now() + 1),
      daily,
    })
  }),

  http.get('/api/admin/users', async ({ request }) => {
    await latency()
    const g = signedIn(request, ['ADMIN'])
    if (g.error) return g.error
    const p = new URL(request.url).searchParams
    const q = p.get('q')?.toLowerCase().trim()
    const role = p.get('role')
    let items = db.users
    if (q) items = items.filter((u) => `${u.fullName} ${u.email}`.toLowerCase().includes(q))
    if (role) items = items.filter((u) => u.role === role)
    return HttpResponse.json({ items: items.map(adminUser) })
  }),

  http.patch('/api/admin/users/:id', async ({ request, params }) => {
    await latency()
    const g = signedIn(request, ['ADMIN'])
    if (g.error) return g.error
    const u = db.users.find((x) => x.id === Number(params.id))
    if (!u) return apiError(404, 'NOT_FOUND', 'That user does not exist.')
    const parsed = AdminUserPatch.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      const i = firstIssue(parsed.error.issues)
      return apiError(422, 'VALIDATION', i.message, i.field)
    }
    const patch = parsed.data
    if (patch.role === undefined && patch.status === undefined)
      return apiError(422, 'VALIDATION', 'Change the role or the status.', null)
    if (u.id === g.user.id && (patch.role !== undefined || patch.status !== undefined))
      return apiError(
        422,
        'SELF_CHANGE',
        'You can’t change your own role or status.',
        patch.role ? 'role' : 'status',
      )
    const before = `${u.role}/${u.status}`
    if (patch.role) u.role = patch.role
    if (patch.status) u.status = patch.status
    // Deactivating signs the user out everywhere.
    if (patch.status === 'DISABLED')
      for (const [t, id] of db.sessions) if (id === u.id) db.sessions.delete(t)
    persist()
    audit({
      actorId: g.user.id,
      actorName: g.user.fullName,
      action: 'USER_UPDATED',
      entity: 'USER',
      entityId: String(u.id),
      clientRequestId: null,
      details: `${u.email}: ${before} → ${u.role}/${u.status}`,
    })
    saveLedger()
    return HttpResponse.json(adminUser(u))
  }),

  http.get('/api/admin/events', async ({ request }) => {
    await latency()
    const g = signedIn(request, ['ADMIN'])
    if (g.error) return g.error
    const status = new URL(request.url).searchParams.get('status') ?? 'PENDING'
    const items = db.events
      .filter((e) => e.status === status)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .map(studioEventView)
    return HttpResponse.json({ items })
  }),

  // PENDING → PUBLISHED (it appears in Discover) or back to DRAFT with a reason.
  ...(['approve', 'reject'] as const).map((verb) =>
    http.post(`/api/admin/events/:id/${verb}`, async ({ request, params }) => {
      await latency()
      const g = signedIn(request, ['ADMIN'])
      if (g.error) return g.error
      const e = db.events.find((x) => x.id === Number(params.id))
      if (!e) return apiError(404, 'NOT_FOUND', 'That event does not exist.')
      if (e.status !== 'PENDING')
        return apiError(
          409,
          'BAD_STATUS',
          `Only pending events can be reviewed (this one is ${e.status.toLowerCase()}).`,
        )
      let reason: string | null = null
      if (verb === 'reject') {
        const parsed = RejectBody.safeParse(await request.json().catch(() => null))
        if (!parsed.success) {
          const i = firstIssue(parsed.error.issues)
          return apiError(422, 'VALIDATION', i.message, i.field)
        }
        reason = parsed.data.reason
      } else if (new Date(e.saleEnd).getTime() <= Date.now())
        return apiError(
          422,
          'SALE_CLOSED',
          'The sale window has already closed. Ask the organizer to change the dates.',
        )
      const row = {
        ...e,
        status: verb === 'approve' ? ('PUBLISHED' as const) : ('DRAFT' as const),
        rejectReason: reason,
      }
      upsertEvent(row)
      audit({
        actorId: g.user.id,
        actorName: g.user.fullName,
        action: verb === 'approve' ? 'EVENT_APPROVED' : 'EVENT_REJECTED',
        entity: 'EVENT',
        entityId: String(e.id),
        clientRequestId: null,
        details: reason ? `${e.title}: ${reason}` : e.title,
      })
      saveLedger()
      return HttpResponse.json(studioEventView(row))
    }),
  ),

  http.get('/api/admin/audit', async ({ request }) => {
    await latency()
    const g = signedIn(request, ['ADMIN'])
    if (g.error) return g.error
    const p = new URL(request.url).searchParams
    const crid = p.get('clientRequestId')?.trim()
    const action = p.get('action')
    const q = p.get('q')?.toLowerCase().trim()
    const limit = Math.min(200, Number(p.get('limit') ?? 50))
    const rows = ledger.audit
      // A prefix is enough: the table shows the first 8 characters of each id.
      .filter((a) => !crid || (a.clientRequestId ?? '').startsWith(crid))
      .filter((a) => !action || a.action.startsWith(action))
      .filter(
        (a) => !q || `${a.actorName} ${a.details} ${a.entityId ?? ''}`.toLowerCase().includes(q),
      )
      .slice(-limit)
      .reverse()
      .map((a) => ({ ...a, createdAt: iso(a.createdAt)! }))
    return HttpResponse.json({ items: rows })
  }),
]

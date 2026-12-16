import { http, HttpResponse } from 'msw'
import { LoginBody, RegisterBody } from '@/api/schemas'
import { db, newToken, persist } from '../db'
import { saveOrganizer, userView as publicUser } from '../organizers'
import { audit, saveLedger } from '../ledger'
import { apiError, latency, userFromRequest } from '../http'

/** Typing this as the password simulates a 500, so the "server error → toast" path is demoable. */
export const SIMULATE_500_PASSWORD = 'servererror'

export const authHandlers = [
  http.post('/api/auth/login', async ({ request }) => {
    await latency()
    const body = LoginBody.safeParse(await request.json().catch(() => null))
    if (!body.success) {
      const issue = body.error.issues[0]
      return apiError(422, 'VALIDATION', issue.message, String(issue.path[0] ?? ''))
    }
    const { email, password } = body.data
    if (password === SIMULATE_500_PASSWORD) {
      return apiError(500, 'INTERNAL', 'The server hit an unexpected error. Please try again.')
    }
    const user = db.users.find((u) => u.email.toLowerCase() === email.toLowerCase())
    if (!user || user.password !== password) {
      return apiError(
        401,
        'INVALID_CREDENTIALS',
        'That email and password do not match.',
        'password',
      )
    }
    if (user.status === 'DISABLED') {
      return apiError(
        403,
        'ACCOUNT_DISABLED',
        'This account has been disabled by an admin.',
        'email',
      )
    }
    const token = newToken()
    db.sessions.set(token, user.id)
    persist()
    return HttpResponse.json({ user: publicUser(user), token })
  }),

  http.post('/api/auth/register', async ({ request }) => {
    await latency()
    // Server-side validation mirrors the client, as the real backend must.
    const body = RegisterBody.safeParse(await request.json().catch(() => null))
    if (!body.success) {
      const issue = body.error.issues[0]
      return apiError(422, 'VALIDATION', issue.message, issue.path.join('.'))
    }
    const { fullName, email, password, accountType, organizer } = body.data
    const host = accountType === 'ORGANIZER'
    if (db.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
      return apiError(409, 'EMAIL_TAKEN', 'An account with this email already exists.', 'email')
    }
    const user = {
      id: db.nextUserId++,
      fullName,
      email,
      password,
      role: host ? ('ORGANIZER' as const) : ('CUSTOMER' as const),
      status: 'ACTIVE' as const,
    }
    db.users.push(user)
    // Real backend: INSERT INTO users and organizers in one transaction.
    if (host && organizer) {
      saveOrganizer({
        userId: user.id,
        orgName: organizer.orgName.trim(),
        orgType: organizer.orgType as 'PROMOTER',
        phone: organizer.phone.trim(),
        city: organizer.city.trim(),
        website: organizer.website.trim(),
        bio: organizer.bio.trim(),
        ownsVenue: organizer.ownsVenue,
        logoUrl: null,
        payout: null,
        createdAt: Date.now(),
      })
      audit({
        actorId: user.id,
        actorName: fullName,
        action: 'ORGANIZER_REGISTERED',
        entity: 'USER',
        entityId: String(user.id),
        clientRequestId: null,
        details: organizer.orgName,
      })
      saveLedger()
    }
    const token = newToken()
    db.sessions.set(token, user.id)
    persist()
    return HttpResponse.json({ user: publicUser(user), token }, { status: 201 })
  }),

  http.get('/api/auth/me', async ({ request }) => {
    await latency()
    const user = userFromRequest(request)
    if (!user) return apiError(401, 'UNAUTHENTICATED', 'Please sign in.')
    return HttpResponse.json({ user: publicUser(user) })
  }),

  http.post('/api/auth/logout', ({ request }) => {
    const token = request.headers.get('Authorization')?.slice(7)
    if (token) db.sessions.delete(token)
    persist()
    return HttpResponse.json({ ok: true })
  }),
]

import { delay, HttpResponse } from 'msw'
import { db } from './db'
import type { DbUser } from './seed'

/** The one error shape the whole API uses: { error: { code, message, field? } }. */
export function apiError(
  status: number,
  code: string,
  message: string,
  field: string | null = null,
) {
  return HttpResponse.json({ error: { code, message, field } }, { status })
}

/** A little latency so loading states are visible, like a real network. */
export const latency = () => delay(250 + Math.random() * 350)

export function userFromRequest(request: Request) {
  const auth = request.headers.get('Authorization')
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null
  if (!token) return null
  const id = db.sessions.get(token)
  return db.users.find((u) => u.id === id) ?? null
}

export type Guard = { user: DbUser; error?: undefined } | { user?: undefined; error: Response }

/** 401 when signed out, 403 when the caller's role is not in `roles`. */
export function signedIn(request: Request, roles: DbUser['role'][]): Guard {
  const user = userFromRequest(request)
  if (!user) return { error: apiError(401, 'UNAUTHENTICATED', 'Log in first.') }
  if (!roles.includes(user.role))
    return { error: apiError(403, 'FORBIDDEN', 'Your role cannot do this.') }
  return { user }
}

export const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())

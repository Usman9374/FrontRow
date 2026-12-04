import { delay, HttpResponse } from 'msw'
import { db } from './db'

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

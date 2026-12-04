import type { z } from 'zod'
import { ApiErrorBody } from './schemas'

const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'
/** Under mocks, MSW answers same-origin /api. Otherwise the teammate's backend. */
export const API_BASE = USE_MOCKS ? '/api' : (import.meta.env.VITE_API_URL ?? '/api')

export class ApiError extends Error {
  status: number
  code: string
  field?: string | null
  constructor(status: number, code: string, message: string, field?: string | null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.field = field
  }
}

let getToken: () => string | null = () => null
/** The session store registers itself here, so the client stays framework-free. */
export function setTokenGetter(fn: () => string | null) {
  getToken = fn
}

let onUnauthorized: () => void = () => {}
/** Called when an authenticated request gets a 401 (the session has ended on the server). */
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export async function apiFetch<S extends z.ZodType>(
  path: string,
  schema: S,
  opts: {
    method?: Method
    body?: unknown
    signal?: AbortSignal
    headers?: Record<string, string>
  } = {},
): Promise<z.infer<S>> {
  const token = getToken()
  let res: Response
  try {
    res = await fetch(API_BASE + path, {
      method: opts.method ?? 'GET',
      signal: opts.signal,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...opts.headers,
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check your connection.')
  }

  const text = await res.text()
  const json: unknown = text ? safeJson(text) : null

  if (!res.ok) {
    const parsed = ApiErrorBody.safeParse(json)
    // Only for calls that carried credentials: a wrong password at login is a 401 too.
    if (res.status === 401 && token && !path.startsWith('/auth/')) onUnauthorized()
    if (parsed.success) {
      const e = parsed.data.error
      throw new ApiError(res.status, e.code, e.message, e.field)
    }
    throw new ApiError(res.status, 'HTTP_' + res.status, `The server returned ${res.status}.`)
  }

  const out = schema.safeParse(json)
  if (!out.success) {
    // Contract mismatch: loud in dev, generic for users.
    if (import.meta.env.DEV)
      console.error(`[api] ${path} response does not match contract`, out.error.issues, json)
    throw new ApiError(res.status, 'CONTRACT', 'The server sent something unexpected.')
  }
  return out.data
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

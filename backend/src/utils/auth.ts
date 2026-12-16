import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { queryOne } from '../db/oracle.js'
import type { Role } from '../schemas/index.js'
import { sendError } from './errors.js'

export interface AuthUser {
  id: number
  fullName: string
  email: string
  role: Role
  status: 'ACTIVE' | 'DISABLED'
  tokenVersion: number
  /** Organizers: the brand they trade as. */
  orgName?: string | null
}

interface JwtPayload {
  sub: number
  role: Role
  tv: number
}

export function signToken(user: { id: number; role: Role; tokenVersion: number }): string {
  return jwt.sign(
    { sub: user.id, role: user.role, tv: user.tokenVersion } satisfies JwtPayload,
    env.jwtSecret,
    { expiresIn: '7d' },
  )
}

export function publicUser(u: AuthUser) {
  return {
    id: u.id,
    fullName: u.fullName,
    email: u.email,
    role: u.role,
    orgName: u.role === 'ORGANIZER' ? (u.orgName ?? null) : null,
  }
}

export async function resolveUserFromRequest(req: Request): Promise<AuthUser | null> {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) return null
  const token = header.slice(7).trim()
  if (!token) return null

  let payload: JwtPayload
  try {
    const decoded = jwt.verify(token, env.jwtSecret) as unknown as JwtPayload
    if (!decoded || typeof decoded.sub !== 'number') return null
    payload = decoded
  } catch {
    return null
  }

  const row = await queryOne<{
    USER_ID: number
    FULL_NAME: string
    EMAIL: string
    ROLE_NAME: Role
    STATUS: 'ACTIVE' | 'DISABLED'
    TOKEN_VERSION: number
    ORG_NAME: string | null
  }>(
    `SELECT u.user_id, u.full_name, u.email, r.role_name, u.status, u.token_version, o.org_name
       FROM users u
       JOIN roles r ON r.role_id = u.role_id
       LEFT JOIN organizers o ON o.user_id = u.user_id
      WHERE u.user_id = :id`,
    { id: payload.sub },
  )

  if (!row) return null
  // Deactivating a user bumps token_version and sets status='DISABLED' -> next request gets 401
  if (row.STATUS !== 'ACTIVE' || row.TOKEN_VERSION !== payload.tv) return null

  return {
    id: row.USER_ID,
    fullName: row.FULL_NAME,
    email: row.EMAIL,
    role: row.ROLE_NAME,
    status: row.STATUS,
    tokenVersion: row.TOKEN_VERSION,
    orgName: row.ORG_NAME ?? null,
  }
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser | null
    }
  }
}

export async function attachOptionalUser(req: Request, _res: Response, next: NextFunction) {
  try {
    req.user = await resolveUserFromRequest(req)
    next()
  } catch (err) {
    next(err)
  }
}

export function requireAuth(roles?: Role[], unauthMessage = 'Log in first.') {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user !== undefined ? req.user : await resolveUserFromRequest(req)
      if (!user) {
        return sendError(res, 401, 'UNAUTHENTICATED', unauthMessage)
      }
      req.user = user
      if (roles && !roles.includes(user.role)) {
        return sendError(res, 403, 'FORBIDDEN', 'Your role cannot do this.')
      }
      next()
    } catch (err) {
      next(err)
    }
  }
}

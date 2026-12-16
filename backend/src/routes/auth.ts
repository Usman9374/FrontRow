import bcrypt from 'bcryptjs'
import { Router } from 'express'
import oracledb from 'oracledb'
import { queryOne, withTx } from '../db/oracle.js'
import { LoginBody, RegisterBody, type Role } from '../schemas/index.js'
import { publicUser, requireAuth, signToken } from '../utils/auth.js'
import { firstZodIssue, sendError } from '../utils/errors.js'

const SIMULATE_500_PASSWORD = 'servererror'

export const authRouter = Router()

authRouter.post('/auth/login', async (req, res, next) => {
  try {
    const parsed = LoginBody.safeParse(req.body ?? null)
    if (!parsed.success) {
      const i = firstZodIssue(parsed.error)
      return sendError(res, 422, 'VALIDATION', i.message, i.field)
    }

    const { email, password } = parsed.data
    if (password === SIMULATE_500_PASSWORD) {
      return sendError(res, 500, 'INTERNAL', 'The server hit an unexpected error. Please try again.')
    }

    const row = await queryOne<{
      USER_ID: number
      FULL_NAME: string
      EMAIL: string
      PASSWORD_HASH: string
      ROLE_NAME: Role
      STATUS: 'ACTIVE' | 'DISABLED'
      TOKEN_VERSION: number
      ORG_NAME: string | null
    }>(
      `SELECT u.user_id, u.full_name, u.email, u.password_hash, r.role_name, u.status, u.token_version,
              o.org_name
         FROM users u
         JOIN roles r ON r.role_id = u.role_id
         LEFT JOIN organizers o ON o.user_id = u.user_id
        WHERE u.email = LOWER(:email)`,
      { email: email.trim().toLowerCase() },
    )

    if (!row || !(await bcrypt.compare(password, row.PASSWORD_HASH))) {
      return sendError(
        res,
        401,
        'INVALID_CREDENTIALS',
        'That email and password do not match.',
        'password',
      )
    }

    if (row.STATUS === 'DISABLED') {
      return sendError(
        res,
        403,
        'ACCOUNT_DISABLED',
        'This account has been disabled by an admin.',
        'email',
      )
    }

    const user = {
      id: row.USER_ID,
      fullName: row.FULL_NAME,
      email: row.EMAIL,
      role: row.ROLE_NAME,
      status: row.STATUS,
      tokenVersion: row.TOKEN_VERSION,
      orgName: row.ORG_NAME,
    }
    const token = signToken(user)
    return res.status(200).json({ user: publicUser(user), token })
  } catch (err) {
    next(err)
  }
})

authRouter.post('/auth/register', async (req, res, next) => {
  try {
    const parsed = RegisterBody.safeParse(req.body ?? null)
    if (!parsed.success) {
      const i = firstZodIssue(parsed.error)
      return sendError(res, 422, 'VALIDATION', i.message, i.field)
    }

    const host = parsed.data.accountType === 'ORGANIZER'
    const org = parsed.data.organizer
    const role: Role = host ? 'ORGANIZER' : 'CUSTOMER'
    const fullName = parsed.data.fullName.trim()
    const email = parsed.data.email.trim().toLowerCase()
    const passwordHash = await bcrypt.hash(parsed.data.password, 10)

    const existing = await queryOne<{ USER_ID: number }>(
      `SELECT user_id FROM users WHERE email = :email`,
      { email },
    )
    if (existing) {
      return sendError(res, 409, 'EMAIL_TAKEN', 'An account with this email already exists.', 'email')
    }

    const userId = await withTx(async (conn) => {
      const roleRow = await conn.execute<{ ROLE_ID: number }>(
        `SELECT role_id FROM roles WHERE role_name = :role`,
        { role },
      )
      const roleId = roleRow.rows?.[0]?.ROLE_ID
      if (!roleId) throw new Error(`${role} role missing in ROLES table`)

      const ins = await conn.execute<{ id: number[] }>(
        `INSERT INTO users (role_id, full_name, email, password_hash, status, token_version)
         VALUES (:roleId, :fullName, :email, :hash, 'ACTIVE', 0)
         RETURNING user_id INTO :id`,
        {
          roleId,
          fullName,
          email,
          hash: passwordHash,
          id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        },
      )
      const id = ins.outBinds!.id[0]
      // A host's organizer profile goes in with the account, or neither does.
      if (host && org) {
        await conn.execute(
          `INSERT INTO organizers (user_id, org_name, org_type, phone, city, website, bio, owns_venue)
           VALUES (:id, :orgName, :orgType, :phone, :city, :website, :bio, :owns)`,
          {
            id,
            orgName: org.orgName.trim(),
            orgType: org.orgType,
            phone: org.phone.trim(),
            city: org.city.trim(),
            website: org.website.trim() || null,
            bio: org.bio.trim() || null,
            owns: org.ownsVenue ? 'Y' : 'N',
          },
        )
        await conn.execute(
          `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, details)
           VALUES (:id, :fullName, 'ORGANIZER_REGISTERED', 'USER', TO_CHAR(:id), :orgName)`,
          { id, fullName, orgName: org.orgName.trim() },
        )
      }
      return id
    })

    const user = {
      id: userId,
      fullName,
      email,
      role,
      status: 'ACTIVE' as const,
      tokenVersion: 0,
      orgName: host ? (org?.orgName.trim() ?? null) : null,
    }
    const token = signToken(user)
    return res.status(201).json({ user: publicUser(user), token })
  } catch (err) {
    next(err)
  }
})

authRouter.get('/auth/me', requireAuth(undefined, 'Please sign in.'), (req, res) => {
  return res.status(200).json({ user: publicUser(req.user!) })
})

authRouter.post('/auth/logout', (_req, res) => {
  return res.status(200).json({ ok: true })
})

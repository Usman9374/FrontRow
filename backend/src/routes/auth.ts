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
    }>(
      `SELECT u.user_id, u.full_name, u.email, u.password_hash, r.role_name, u.status, u.token_version
         FROM users u
         JOIN roles r ON r.role_id = u.role_id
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
        `SELECT role_id FROM roles WHERE role_name = 'CUSTOMER'`,
      )
      const roleId = roleRow.rows?.[0]?.ROLE_ID
      if (!roleId) throw new Error('CUSTOMER role missing in ROLES table')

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
      return ins.outBinds!.id[0]
    })

    const user = {
      id: userId,
      fullName,
      email,
      role: 'CUSTOMER' as const,
      status: 'ACTIVE' as const,
      tokenVersion: 0,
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

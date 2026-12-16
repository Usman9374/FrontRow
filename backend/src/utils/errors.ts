import type { Response } from 'express'
import type { ZodError } from 'zod'

export class AppError extends Error {
  status: number
  code: string
  field: string | null

  constructor(status: number, code: string, message: string, field: string | null = null) {
    super(message)
    this.status = status
    this.code = code
    this.field = field
  }
}

export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  field: string | null = null,
) {
  return res.status(status).json({ error: { code, message, field } })
}

export function firstZodIssue(err: ZodError): { message: string; field: string | null } {
  const issue = err.issues[0]
  if (!issue) return { message: 'Invalid request.', field: null }
  const field = issue.path.map(String).join('.')
  return { message: issue.message, field: field || null }
}

/**
 * Extract the clean message from an Oracle ORA-20xxx error:
 * e.g. "ORA-20001: Seat B-14 was just taken by someone else.\nORA-06512: ..." ->
 *      "Seat B-14 was just taken by someone else."
 */
function stripOraMessage(errMsg: string): string {
  const firstLine = errMsg.split('\n')[0] ?? errMsg
  return firstLine.replace(/^ORA-\d+:\s*/i, '').trim()
}

/**
 * Centralized Oracle PL/SQL custom error (-20xxx) and constraint error mapper.
 * Guarantees raw ORA-xxxxx errors never leak to the frontend.
 */
export function mapOracleError(err: unknown): AppError | null {
  if (!err || typeof err !== 'object') return null
  const e = err as { errorNum?: number; message?: string }
  const code = e.errorNum
  const msg = e.message ? stripOraMessage(e.message) : ''

  switch (code) {
    case 54: // ORA-00054: resource busy and acquire with NOWAIT specified
    case 20001:
      return new AppError(409, 'SEAT_TAKEN', msg || 'One or more seats were just taken.')
    case 20002:
      return new AppError(404, 'HOLD_NOT_FOUND', msg || 'Your seat hold was not found. Pick your seats again.')
    case 20003:
      return new AppError(409, 'HOLD_EXPIRED', msg || 'Your 10-minute hold ran out and the seats were released.')
    case 20005:
      return new AppError(422, 'VALIDATION', msg || 'The hold is for a different event.')
    case 20006:
      return new AppError(409, 'HOLD_EXPIRED', msg || 'These seats were already booked with another request.')
    case 20007:
      return new AppError(404, 'NOT_FOUND', msg || 'That booking does not exist.')
    case 20008:
      return new AppError(409, 'CANCEL_NOT_ALLOWED', msg || 'This booking is already cancelled.')
    case 20009:
    case 20011:
      return new AppError(422, 'CANCEL_NOT_ALLOWED', msg)
    case 20010:
      return new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'This request id was already used for a different order. Start checkout again.',
      )
    case 20014:
      return new AppError(404, 'NOT_FOUND', msg || 'That event is not on sale.')
    case 20015:
      return new AppError(422, 'SALE_NOT_OPEN', msg || 'Tickets for this event are not on sale yet.')
    case 20016:
      return new AppError(422, 'SALE_CLOSED', msg || 'Sales for this event have closed.')
    case 20017:
      return new AppError(404, 'NO_LAYOUT', msg || 'This venue has no seat map yet.')
    case 20018:
    case 20021:
    case 20022:
    case 20023:
      return new AppError(422, 'VALIDATION', msg)
    case 20019:
      return new AppError(422, 'MAX_PER_ORDER', msg)
    case 20020:
      return new AppError(422, 'PROMO_INVALID', msg || 'That promo code is invalid.', 'promoCode')
    case 20030:
    case 20031:
    case 20032:
      return new AppError(422, 'SALE_CLOSED', msg)
    case 20040:
      return new AppError(422, 'SALES_PAUSED', msg)
    case 20041:
      return new AppError(409, 'TIER_SOLD_OUT', msg)
    case 20042:
      return new AppError(422, 'TIER_HIDDEN', msg)
    case 20043:
      return new AppError(422, 'VALIDATION', msg, 'amount')
    case 20044:
      return new AppError(422, 'TICKET_USED', msg)
    case 20045:
      return new AppError(409, 'BAD_STATUS', msg)
    case 20046:
      return new AppError(409, 'SEAT_TAKEN', msg, 'qty')
    case 1: // ORA-00001: unique constraint violated
      if (e.message?.toUpperCase().includes('UQ_USERS_EMAIL')) {
        return new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.', 'email')
      }
      if (e.message?.toUpperCase().includes('UX_TICKETS_LIVE_SEAT')) {
        return new AppError(409, 'SEAT_TAKEN', 'One or more seats were already sold.')
      }
      return new AppError(409, 'CONFLICT', 'A duplicate record prevented this action.')
    default:
      return null
  }
}

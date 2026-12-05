import crypto from 'node:crypto'

/**
 * Deterministic request_hash matching the frontend mock.
 * Payment token is intentionally omitted so retries with another card still match.
 */
export function requestHash(b: {
  eventId: number
  holdId: string
  attendee: { fullName: string; email: string; phone: string }
  promoCode?: string | null
}): string {
  const canonical = JSON.stringify([
    b.eventId,
    b.holdId,
    b.attendee.fullName.trim(),
    b.attendee.email.trim().toLowerCase(),
    b.attendee.phone.trim(),
    b.promoCode ? b.promoCode.trim().toUpperCase() : null,
  ])
  let h = 0x811c9dc5
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function genTicketCode(rand: () => number = () => crypto.randomInt(0, 1_000_000) / 1_000_000): string {
  let part = ''
  for (let i = 0; i < 4; i++) {
    part += ALPHABET[Math.floor(rand() * ALPHABET.length)]
  }
  const num = Math.floor(rand() * 90 + 10)
  return `FR-${part}-${num}`
}

export function bookingRef(id: number): string {
  return `BK-${String(id).padStart(6, '0')}`
}

/** "Ayesha Khan" -> "Ayesha K." */
export function shortName(full: string): string {
  const parts = full.trim().split(/\s+/)
  if (parts.length <= 1) return parts[0] ?? 'User'
  const first = parts[0]
  const last = parts[parts.length - 1]
  return `${first} ${last[0]}.`
}

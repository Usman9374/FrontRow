// client_request_id (ROADMAP §7 phase 4, brief T09–T11):
//   - a UUID made when checkout starts, kept in sessionStorage
//   - every submit and retry of that checkout reuses it
//   - a changed basket (a new hold) gets a new one
// The server uses it to recognise a retry: same id + same body → the saved booking.

const KEY = 'frontrow.clientRequestId'

interface Stored {
  holdId: string
  id: string
}

function read(): Stored | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Stored) : null
  } catch {
    return null
  }
}

/** The request id for this hold's checkout, made once and then reused. */
export function requestIdFor(holdId: string): string {
  const s = read()
  if (s?.holdId === holdId) return s.id
  const id = crypto.randomUUID()
  sessionStorage.setItem(KEY, JSON.stringify({ holdId, id } satisfies Stored))
  return id
}

/** Forget it once the order is done, so the next checkout starts fresh. */
export function forgetRequestId(holdId: string) {
  if (read()?.holdId === holdId) sessionStorage.removeItem(KEY)
}

// The booking side of the mock database: holds, bookings, tickets, promo codes, the audit
// log and the reviews collection. It stands in for Oracle's HOLDS/EVENT_SEATS,
// BOOKINGS → BOOKING_ITEMS → TICKETS, PROMO_CODES and AUDIT_LOG tables, plus the MongoDB
// `reviews` collection (docs/ORACLE_HANDOFF.md).
//
// Unlike events (rebuilt on every reload), the ledger is kept in localStorage so a refresh
// keeps your tickets, and the seat map re-applies holds and sales when it is rebuilt.
// Clear it with `localStorage.removeItem('frontrow.mockdb.ledger')`.

import type { TierKey } from '@/components/tiers'
import { db } from './db'
import { venueLayouts } from './seed'

export interface HoldItem {
  /** null for standing tickets. */
  seatId: string | null
  seatLabel: string | null
  row: string | null
  zoneId: string
  zoneName: string
  tierKey: TierKey
  tierName: string
  qty: number
  /** Paisa. */
  unitPrice: number
}

export interface HoldRow {
  id: string
  requestId: string
  userId: number
  eventId: number
  items: HoldItem[]
  /** Epoch ms. */
  holdUntil: number
  createdAt: number
  status: 'ACTIVE' | 'RELEASED' | 'EXPIRED' | 'CONVERTED'
}

export interface Attendee {
  fullName: string
  email: string
  phone: string
}

export interface BookingRow {
  id: number
  ref: string
  clientRequestId: string
  requestHash: string
  userId: number
  eventId: number
  holdId: string
  status: 'CONFIRMED' | 'CANCELLED'
  attendee: Attendee
  items: HoldItem[]
  subtotal: number
  discount: number
  total: number
  promoCode: string | null
  createdAt: number
  cancelledAt: number | null
}

export interface TicketRow {
  id: number
  code: string
  bookingId: number
  eventId: number
  userId: number
  item: HoldItem
  status: 'VALID' | 'USED' | 'CANCELLED'
  holderName: string
  issuedAt: number
  usedAt: number | null
}

export interface PromoRow {
  id: number
  code: string
  /** null = every event. */
  eventId: number | null
  kind: 'PERCENT' | 'FIXED'
  /** Percent (1–100) or paisa. */
  amount: number
  usageLimit: number
  usedCount: number
  validFrom: number
  validTo: number
}

export interface AuditRow {
  id: number
  actorId: number | null
  actorName: string
  action: string
  entity: string
  entityId: string | null
  clientRequestId: string | null
  details: string
  createdAt: number
}

/** A MongoDB document in the `reviews` collection. */
export interface ReviewDoc {
  _id: string
  eventId: number
  userId: number
  userName: string
  ticketCode: string
  rating: number
  title: string
  body: string
  tags: string[]
  createdAt: string
}

interface Ledger {
  v: number
  holds: HoldRow[]
  bookings: BookingRow[]
  tickets: TicketRow[]
  promos: PromoRow[]
  audit: AuditRow[]
  reviews: ReviewDoc[]
  seq: { booking: number; ticket: number; audit: number }
}

const KEY = 'frontrow.mockdb.ledger'
const VERSION = 2
const DAY = 86_400_000

// ── Seed ────────────────────────────────────────────────────────────────────────────

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function ticketCode(rand: () => number = Math.random) {
  const pick = (n: number) =>
    Array.from({ length: n }, () => ALPHABET[Math.floor(rand() * ALPHABET.length)]).join('')
  return `FR-${pick(4)}-${Math.floor(rand() * 90 + 10)}`
}

export function bookingRef(id: number) {
  return `BK-${String(id).padStart(6, '0')}`
}

function seedPromos(): PromoRow[] {
  const now = Date.now()
  return [
    {
      id: 1,
      code: 'FRONTROW10',
      eventId: null,
      kind: 'PERCENT',
      amount: 10,
      usageLimit: 1000,
      usedCount: 112,
      validFrom: now - 30 * DAY,
      validTo: now + 90 * DAY,
    },
    {
      id: 2,
      code: 'WELCOME500',
      eventId: null,
      kind: 'FIXED',
      amount: 500_00,
      usageLimit: 500,
      usedCount: 41,
      validFrom: now - 30 * DAY,
      validTo: now + 90 * DAY,
    },
    {
      id: 3,
      code: 'QALANDARS25',
      eventId: 101,
      kind: 'PERCENT',
      amount: 25,
      usageLimit: 200,
      usedCount: 180,
      validFrom: now - 10 * DAY,
      validTo: now + 10 * DAY,
    },
    {
      id: 4,
      code: 'SUMMER20',
      eventId: null,
      kind: 'PERCENT',
      amount: 20,
      usageLimit: 300,
      usedCount: 77,
      validFrom: now - 200 * DAY,
      validTo: now - 100 * DAY,
    },
    {
      id: 5,
      code: 'EARLYBIRD',
      eventId: null,
      kind: 'FIXED',
      amount: 1000_00,
      usageLimit: 50,
      usedCount: 50,
      validFrom: now - 60 * DAY,
      validTo: now + 60 * DAY,
    },
  ]
}

const REVIEWERS = [
  'Zain R.',
  'Mahnoor S.',
  'Usman K.',
  'Hira A.',
  'Fahad M.',
  'Iqra N.',
  'Omar F.',
  'Sara J.',
  'Ali H.',
  'Noor B.',
  'Kamran D.',
  'Amna Q.',
]

const REVIEW_TEXT: Record<number, [number, string, string, string[]][]> = {
  // Past cricket match at the stadium.
  91: [
    [
      5,
      'Electric atmosphere',
      'The last over had the whole stand on its feet. Entry was quick and the stewards were friendly.',
      ['atmosphere', 'entry'],
    ],
    [
      4,
      'Great view from the enclosure',
      'Clear sightline to the pitch, a bit of glare in the first innings. Food queues were long.',
      ['view', 'food'],
    ],
    [
      5,
      'Worth every rupee',
      'Pavilion box seats were spotless and the service was quick. Will book again.',
      ['vip', 'service'],
    ],
    [
      3,
      'Good match, slow exit',
      'Loved the game but leaving the ground took almost an hour. More exit gates please.',
      ['exit'],
    ],
    [
      4,
      'Floodlights looked amazing',
      'Upper tier is far from the action but the light show at the break made up for it.',
      ['view', 'lights'],
    ],
    [
      5,
      'Took my kids',
      'Family enclosure felt safe and the QR ticket scanned first time.',
      ['family', 'entry'],
    ],
    [
      2,
      'Seats were dusty',
      'The match was fun, but our row clearly had not been cleaned. Bring tissues.',
      ['cleanliness'],
    ],
    [
      4,
      'Smooth booking',
      'Picked seats together on the map in a minute, no surprises at the gate.',
      ['booking'],
    ],
    [
      5,
      'Best night of the season',
      'Crowd, noise, fireworks. Exactly what you hope for from a PSL night.',
      ['atmosphere'],
    ],
    [
      4,
      'Decent value',
      'Standard stand is fine for the price. Shade would be nice for day games.',
      ['value'],
    ],
    [3, 'Long security line', 'Arrive early. The bag check took ages at gate 3.', ['entry']],
  ],
  // Past jazz night at the theatre.
  92: [
    [
      5,
      'Beautiful acoustics',
      'Every note carried to the balcony. The hall suits small ensembles perfectly.',
      ['sound'],
    ],
    [
      4,
      'Lovely evening',
      'Great band, slightly cramped legroom in the mezzanine.',
      ['sound', 'comfort'],
    ],
    [
      5,
      'Orchestra seats are the move',
      'Close enough to see the fingerwork on the double bass. Magic.',
      ['view'],
    ],
    [4, 'Started late', 'Twenty minutes late but the second set made up for it.', ['timing']],
    [
      5,
      'A proper night out',
      'Dressed up, had tea in the lobby, heard great music. Will be back.',
      ['atmosphere'],
    ],
    [
      3,
      'Balcony is steep',
      'Sound was good but the balcony stairs are not easy. Ask for an aisle seat.',
      ['access'],
    ],
    [
      4,
      'Friendly staff',
      'Ushers helped us find our row in the dark after the interval.',
      ['service'],
    ],
    [
      5,
      'Unforgettable encore',
      'The improvised encore with the sitar was the highlight of my year.',
      ['sound'],
    ],
    [4, 'Good value', 'Balcony tickets were cheap and the view was still fine.', ['value']],
    [
      5,
      'Perfect date night',
      'Booked two seats together on the map, scanned in seconds.',
      ['booking'],
    ],
    [4, 'More of these please', 'Lahore needs more jazz evenings like this.', ['atmosphere']],
  ],
}

/** A seeded RNG so the demo data is the same on every machine. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function seed(): Ledger {
  const rand = rng(4242)
  const l: Ledger = {
    v: VERSION,
    holds: [],
    bookings: [],
    tickets: [],
    promos: seedPromos(),
    audit: [],
    reviews: [],
    seq: { booking: 1, ticket: 1, audit: 1 },
  }

  /** One confirmed (or cancelled) booking of `count` seats side by side, with its tickets. */
  const book = (
    userId: number,
    eventId: number,
    count: number,
    rowIndex: number,
    opts: { cancelled?: boolean; daysBefore?: number; promo?: string } = {},
  ) => {
    const event = db.events.find((e) => e.id === eventId)
    const u = db.users.find((x) => x.id === userId)
    if (!event || !u) return
    const layout = venueLayouts[event.venueId]
    const seatedAll = layout.zones.filter((z) => !z.standing && z.rows.length > 0)
    if (!seatedAll.length) return
    const deep = seatedAll.filter((z) => z.rows.length > rowIndex)
    const seated = deep.length ? deep : seatedAll
    const zone = seated[(userId + rowIndex) % seated.length]
    const row = zone.rows[Math.min(rowIndex, zone.rows.length - 1)]
    const offset = (userId * 3) % Math.max(1, row.seats.length - count)
    const seats = row.seats.slice(offset, offset + count)
    const tier = event.tiers.find((t) => t.tierKey === zone.tier) ?? event.tiers[0]
    const items: HoldItem[] = seats.map((s) => ({
      seatId: s.id,
      seatLabel: s.label,
      row: row.label,
      zoneId: zone.id,
      zoneName: zone.name,
      tierKey: zone.tier,
      tierName: tier.name,
      qty: 1,
      unitPrice: tier.price,
    }))
    const start = new Date(event.startsAt).getTime()
    const past = start < Date.now()
    const createdAt = Math.min(Date.now() - DAY, start - (opts.daysBefore ?? 14) * DAY)
    const subtotal = items.reduce((n, i) => n + i.unitPrice, 0)
    const discount = opts.promo ? Math.round(subtotal * 0.1) : 0
    const id = l.seq.booking++
    l.bookings.push({
      id,
      ref: bookingRef(id),
      clientRequestId: crypto.randomUUID(),
      requestHash: 'seed',
      userId,
      eventId,
      holdId: 'seed',
      status: opts.cancelled ? 'CANCELLED' : 'CONFIRMED',
      attendee: { fullName: u.fullName, email: u.email, phone: '0300' + (1234567 + userId * 1111) },
      items,
      subtotal,
      discount,
      total: subtotal - discount,
      promoCode: opts.promo ?? null,
      createdAt,
      cancelledAt: opts.cancelled ? createdAt + 2 * DAY : null,
    })
    for (const item of items)
      l.tickets.push({
        id: l.seq.ticket++,
        code: ticketCode(rand),
        bookingId: id,
        eventId,
        userId,
        item,
        status: opts.cancelled ? 'CANCELLED' : past ? 'USED' : 'VALID',
        holderName: u.fullName,
        issuedAt: createdAt,
        usedAt: past && !opts.cancelled ? start - 40 * 60_000 : null,
      })
    l.audit.push({
      id: l.seq.audit++,
      actorId: userId,
      actorName: u.fullName,
      action: opts.cancelled ? 'BOOKING_CANCELLED' : 'BOOKING_CONFIRMED',
      entity: 'BOOKING',
      entityId: bookingRef(id),
      clientRequestId: null,
      details: `${items.length} × ${tier.name} for ${event.title}`,
      createdAt,
    })
  }

  // The demo customers went to both past events: their tickets are USED, so they can review.
  book(1, 91, 2, 2)
  book(1, 92, 2, 2)
  book(1, 116, 2, 3, { daysBefore: 5 })
  // Muhammad Usman (usman@gmail.com): a full wallet, history and one cancellation.
  book(6, 101, 2, 4, { daysBefore: 9, promo: 'FRONTROW10' })
  book(6, 110, 2, 3, { daysBefore: 20 })
  book(6, 130, 2, 1, { daysBefore: 6 })
  book(6, 141, 1, 5, { daysBefore: 3 })
  book(6, 147, 1, 0, { daysBefore: 2 })
  book(6, 113, 2, 6, { daysBefore: 25, cancelled: true })
  book(6, 91, 3, 5, { daysBefore: 18 })
  book(6, 92, 1, 4, { daysBefore: 30 })
  // Other customers, so attendee lists and the admin audit log have real names.
  const others: [number, number[]][] = [
    [10, [101, 120, 130, 144]],
    [11, [101, 108, 116, 135]],
    [12, [110, 114, 133, 127]],
    [13, [102, 123, 141, 142]],
    [14, [111, 120, 129, 147]],
  ]
  others.forEach(([uid, events]) =>
    events.forEach((eid, i) => book(uid, eid, 1 + ((uid + i) % 3), 6 + i, { daysBefore: 4 + i * 6 })),
  )

  for (const eventId of [91, 92]) {
    const event = db.events.find((e) => e.id === eventId)!
    REVIEW_TEXT[eventId].forEach(([rating, title, body, tags], i) => {
      l.reviews.push({
        _id: `seed-${eventId}-${i}`,
        eventId,
        userId: 200 + i,
        userName: REVIEWERS[i % REVIEWERS.length],
        ticketCode: ticketCode(rand),
        rating,
        title,
        body,
        tags,
        createdAt: new Date(
          new Date(event.startsAt).getTime() + (i + 1) * 5 * 3_600_000,
        ).toISOString(),
      })
    })
  }
  l.audit.sort((a, b) => a.createdAt - b.createdAt)
  return l
}

function load(): Ledger {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Ledger
      if (parsed.v === VERSION) return parsed
    }
  } catch {
    /* corrupt storage: reseed */
  }
  return seed()
}

export const ledger: Ledger = load()

export function saveLedger() {
  try {
    localStorage.setItem(KEY, JSON.stringify(ledger))
  } catch {
    /* storage full or unavailable: the mock keeps working in memory */
  }
}
saveLedger()

// Another tab (say, the admin in a second window) changed the ledger: take its copy, so this
// tab doesn't write its stale one back over it on its next save.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return
    try {
      const fresh = JSON.parse(e.newValue) as Ledger
      if (fresh.v === VERSION) Object.assign(ledger, fresh)
    } catch {
      /* ignore a half-written value */
    }
  })

export function audit(row: Omit<AuditRow, 'id' | 'createdAt'>) {
  ledger.audit.push({ ...row, id: ledger.seq.audit++, createdAt: Date.now() })
  if (ledger.audit.length > 500) ledger.audit.splice(0, ledger.audit.length - 500)
}

/** Seats and standing places this event's map must show as taken by real customers. */
export function ledgerClaims(eventId: number) {
  const held: string[] = []
  const sold: string[] = []
  const standing = new Map<string, number>()
  const now = Date.now()
  for (const h of ledger.holds) {
    if (h.eventId !== eventId || h.status !== 'ACTIVE' || h.holdUntil <= now) continue
    for (const it of h.items) {
      if (it.seatId) held.push(it.seatId)
      else standing.set(it.zoneId, (standing.get(it.zoneId) ?? 0) + it.qty)
    }
  }
  for (const b of ledger.bookings) {
    if (b.eventId !== eventId || b.status !== 'CONFIRMED') continue
    for (const it of b.items) {
      if (it.seatId) sold.push(it.seatId)
      else standing.set(it.zoneId, (standing.get(it.zoneId) ?? 0) + it.qty)
    }
  }
  return { held, sold, standing }
}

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
const VERSION = 1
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
  'Usman T.',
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

  // The demo customer went to both past events: their tickets are USED, so they can review.
  for (const eventId of [91, 92]) {
    const event = db.events.find((e) => e.id === eventId)!
    const layout = venueLayouts[event.venueId]
    const zone = layout.zones.find((z) => !z.standing && z.rows.length > 3)!
    const row = zone.rows[2]
    const seats = row.seats.slice(4, 6)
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
    const createdAt = new Date(event.startsAt).getTime() - 14 * DAY
    const subtotal = items.reduce((n, i) => n + i.unitPrice, 0)
    const id = l.seq.booking++
    l.bookings.push({
      id,
      ref: bookingRef(id),
      clientRequestId: crypto.randomUUID(),
      requestHash: 'seed',
      userId: 1,
      eventId,
      holdId: 'seed',
      status: 'CONFIRMED',
      attendee: { fullName: 'Ayesha Khan', email: 'customer@frontrow.test', phone: '03001234567' },
      items,
      subtotal,
      discount: 0,
      total: subtotal,
      promoCode: null,
      createdAt,
      cancelledAt: null,
    })
    for (const item of items)
      l.tickets.push({
        id: l.seq.ticket++,
        code: ticketCode(rand),
        bookingId: id,
        eventId,
        userId: 1,
        item,
        status: 'USED',
        holderName: 'Ayesha Khan',
        issuedAt: createdAt,
        usedAt: new Date(event.startsAt).getTime() - 40 * 60_000,
      })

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

// Sales history for the organizer dashboard and the four course reports.
//
// The seat maps are filled from each event's `soldPct`, so there is no real booking
// history behind those sales. This file makes one up, deterministically: every sold
// ticket becomes part of a synthetic booking on some day of the sale window. Real
// bookings from the ledger are added on top, so a booking made during the demo shows up.
//
// The report functions return rows shaped like the Oracle window-function queries in
// docs/ORACLE_HANDOFF.md, so the frontend does not change when the real backend lands.

import type { TierKey } from '@/components/tiers'
import { db } from './db'
import { ledger } from './ledger'
import { venueLayouts, type DbEvent } from './seed'
import { studio } from './studio'

const DAY = 86_400_000

export interface SalesBooking {
  ref: string
  eventId: number
  /** null for synthetic customers. */
  userId: number | null
  name: string
  email: string
  tierKey: TierKey
  tierName: string
  qty: number
  total: number
  status: 'CONFIRMED' | 'CANCELLED' | 'REFUNDED'
  checkedIn: number
  /** The ledger booking behind a real row; synthetic rows have none. */
  bookingId?: number
  /** Paisa refunded on this line (partial refunds keep the booking confirmed). */
  refunded: number
  source: 'ONLINE' | 'COMP'
  createdAt: number
  /** yyyy-mm-dd, local. */
  day: string
  synthetic: boolean
}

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

export function dayKey(ms: number) {
  const d = new Date(ms)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${dd}`
}

const startOfDay = (ms: number) => {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Midnight `n` calendar days after `ms` (calendar days, so a 23- or 25-hour DST day is fine). */
const addDays = (ms: number, n: number) => {
  const d = new Date(ms)
  d.setDate(d.getDate() + n)
  return d.getTime()
}

const FIRST = [
  'Ali',
  'Ayesha',
  'Bilal',
  'Fatima',
  'Hamza',
  'Hira',
  'Usman',
  'Zainab',
  'Omar',
  'Sana',
  'Fahad',
  'Iqra',
  'Kamran',
  'Mahnoor',
  'Saad',
  'Noor',
  'Asad',
  'Amna',
  'Danish',
  'Rida',
]
const LAST = [
  'Khan',
  'Ahmed',
  'Malik',
  'Raza',
  'Hussain',
  'Sheikh',
  'Butt',
  'Qureshi',
  'Siddiqui',
  'Chaudhry',
  'Mirza',
  'Javed',
  'Iqbal',
  'Farooq',
  'Anwar',
]

const tierDemand: Record<TierKey, number> = {
  vip: 1.08,
  premium: 1.05,
  enclosure: 1,
  standard: 0.97,
  general: 0.9,
  ga: 1,
}

const cache = new Map<string, SalesBooking[]>()

/** Synthetic bookings for one event: as many tickets as its seat map shows sold. */
function syntheticBookings(e: DbEvent): SalesBooking[] {
  const key = `${e.id}:${e.soldPct}:${e.status}:${dayKey(Date.now())}`
  const hit = cache.get(key)
  if (hit) return hit
  const layout = venueLayouts[e.venueId]
  if (!layout || e.soldPct <= 0) return []
  const rand = rng(e.id * 104729)

  // Tickets per tier, from the zones' capacity and the same demand curve the map uses.
  const perTier = new Map<TierKey, number>()
  for (const z of layout.zones) {
    const sold = Math.round(z.capacity * Math.min(0.97, e.soldPct * tierDemand[z.tier]))
    perTier.set(z.tier, (perTier.get(z.tier) ?? 0) + sold)
  }

  const start = new Date(e.startsAt).getTime()
  const from = startOfDay(new Date(e.saleStart).getTime())
  const to = Math.min(Date.now(), start)
  const days = Math.max(1, Math.floor((startOfDay(to) - from) / DAY) + 1)
  // Sales ramp toward the event, with a launch spike and weekly rhythm.
  const weights = Array.from({ length: days }, (_, i) => {
    const t = days === 1 ? 1 : i / (days - 1)
    const ramp = 0.35 + 2.4 * t * t
    const launch = i < 2 ? 1.6 : 1
    const weekend = [0, 5, 6].includes(new Date(addDays(from, i)).getDay()) ? 1.25 : 1
    return ramp * launch * weekend * (0.7 + rand() * 0.6)
  })
  const cum: number[] = []
  weights.reduce((n, w, i) => (cum[i] = n + w), 0)
  const total = cum[cum.length - 1]
  const pickDay = () => {
    const r = rand() * total
    let lo = 0
    let hi = cum.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (cum[mid] < r) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  const past = start < Date.now()
  const out: SalesBooking[] = []
  let n = 0
  for (const tier of e.tiers) {
    let left = perTier.get(tier.tierKey) ?? 0
    while (left > 0) {
      const qty = Math.min(left, 1 + Math.floor(rand() * rand() * 4))
      left -= qty
      const d = pickDay()
      const createdAt = Math.min(to - 60_000, from + d * DAY + Math.floor(rand() * DAY))
      const first = FIRST[Math.floor(rand() * FIRST.length)]
      const last = LAST[Math.floor(rand() * LAST.length)]
      const cancelled = rand() < 0.025
      const eventCancelled = e.status === 'CANCELLED'
      n++
      out.push({
        ref: `BK-S${e.id}-${String(n).padStart(5, '0')}`,
        eventId: e.id,
        userId: null,
        name: `${first} ${last}`,
        email: `${first}.${last}${n % 97}@example.com`.toLowerCase(),
        tierKey: tier.tierKey,
        tierName: tier.name,
        qty,
        total: qty * tier.price,
        status: eventCancelled ? 'REFUNDED' : cancelled ? 'CANCELLED' : 'CONFIRMED',
        checkedIn: !cancelled && !eventCancelled && past ? (rand() < 0.93 ? qty : 0) : 0,
        createdAt,
        day: dayKey(createdAt),
        synthetic: true,
        refunded: eventCancelled ? qty * tier.price : 0,
        source: 'ONLINE',
      })
    }
  }
  out.sort((a, b) => a.createdAt - b.createdAt)
  cache.set(key, out)
  return out
}

/** Every booking for an event: synthetic history plus real ledger bookings. */
export function eventBookings(e: DbEvent): SalesBooking[] {
  const real: SalesBooking[] = ledger.bookings
    .filter((b) => b.eventId === e.id)
    .flatMap((b) => {
      // One line per tier, like the synthetic rows.
      const byTier = new Map<TierKey, { name: string; qty: number; total: number }>()
      for (const it of b.items) {
        const t = byTier.get(it.tierKey) ?? { name: it.tierName, qty: 0, total: 0 }
        t.qty += it.qty
        t.total += it.qty * it.unitPrice
        byTier.set(it.tierKey, t)
      }
      const tickets = ledger.tickets.filter((t) => t.bookingId === b.id)
      const ratio = b.subtotal > 0 ? b.total / b.subtotal : 1
      const refundShare = b.total > 0 ? (b.refundedAmount ?? 0) / b.total : 0
      return [...byTier].map(([tierKey, t]) => ({
        ref: b.ref,
        eventId: b.eventId,
        userId: b.userId,
        name: b.attendee.fullName,
        email: b.attendee.email,
        tierKey,
        tierName: t.name,
        qty: t.qty,
        total: Math.round(t.total * ratio),
        refunded: Math.round(t.total * ratio * refundShare),
        bookingId: b.id,
        source: b.source ?? 'ONLINE',
        status: b.status,
        checkedIn: tickets.filter((x) => x.item.tierKey === tierKey && x.status === 'USED').length,
        createdAt: b.createdAt,
        day: dayKey(b.createdAt),
        synthetic: false,
      }))
    })
  return [...real, ...syntheticBookings(e)]
}

/** Events an organizer (or, for admins, everyone) can report on. Drafts have no sales. */
export function scopedEvents(user: { id: number; role: string }) {
  return db.events.filter(
    (e) =>
      (user.role === 'ADMIN' || e.organizerId === user.id) &&
      (e.status === 'PUBLISHED' || e.status === 'COMPLETED'),
  )
}

const confirmed = (b: SalesBooking) => b.status === 'CONFIRMED'

/** Daily totals across events: [{ day, tickets, revenue }] for the last `days` days. */
export function dailySeries(events: DbEvent[], days: number, endMs = Date.now()) {
  const end = startOfDay(endMs)
  const map = new Map<string, { tickets: number; revenue: number }>()
  for (let i = days - 1; i >= 0; i--) map.set(dayKey(addDays(end, -i)), { tickets: 0, revenue: 0 })
  for (const e of events)
    for (const b of eventBookings(e)) {
      if (!confirmed(b)) continue
      const row = map.get(b.day)
      if (row) {
        row.tickets += b.qty
        row.revenue += b.total - b.refunded
      }
    }
  return [...map].map(([day, v]) => ({ day, ...v }))
}

/** Per-event daily rows for one event over its whole sale window. */
function eventDaily(e: DbEvent) {
  const map = new Map<string, { tickets: number; revenue: number }>()
  const from = startOfDay(new Date(e.saleStart).getTime())
  const to = startOfDay(Math.min(Date.now(), new Date(e.startsAt).getTime()))
  for (let t = from; t <= to; t = addDays(t, 1)) map.set(dayKey(t), { tickets: 0, revenue: 0 })
  for (const b of eventBookings(e)) {
    if (!confirmed(b)) continue
    const row = map.get(b.day) ?? { tickets: 0, revenue: 0 }
    row.tickets += b.qty
    row.revenue += b.total - b.refunded
    map.set(b.day, row)
  }
  return [...map].sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, ...v }))
}

export function checkInsFor(events: DbEvent[], fromMs = 0, toMs = Infinity) {
  const ids = new Set(events.map((e) => e.id))
  let n = 0
  // Real scans at the gate.
  for (const c of studio.checkIns)
    if (
      ids.has(c.eventId) &&
      c.result === 'ACCEPTED' &&
      c.scannedAt >= fromMs &&
      c.scannedAt < toMs
    )
      n++
  // Seeded USED tickets and synthetic attendees of past events count on the event day.
  for (const e of events) {
    const at = new Date(e.startsAt).getTime()
    if (at < fromMs || at >= toMs || at > Date.now()) continue
    for (const b of syntheticBookings(e)) n += b.checkedIn
  }
  for (const t of ledger.tickets)
    if (
      ids.has(t.eventId) &&
      t.status === 'USED' &&
      t.usedAt !== null &&
      t.usedAt >= fromMs &&
      t.usedAt < toMs &&
      !studio.checkIns.some((c) => c.ticketId === t.id && c.result === 'ACCEPTED')
    )
      n++
  return n
}

export function eventTotals(e: DbEvent) {
  let tickets = 0
  let revenue = 0
  let checkedIn = 0
  for (const b of eventBookings(e)) {
    if (!confirmed(b)) continue
    tickets += b.qty
    revenue += b.total - b.refunded
    checkedIn += b.checkedIn
  }
  return { tickets, revenue, checkedIn }
}

// ── The four reports ─────────────────────────────────────────────────────────────────

export const REPORT_SQL = {
  'running-total': `SELECT event_id, booking_day, SUM(total) AS revenue,
       SUM(SUM(total)) OVER (PARTITION BY event_id ORDER BY booking_day) AS running_revenue
  FROM v_daily_sales GROUP BY event_id, booking_day;`,
  'moving-avg': `SELECT day, tickets,
       AVG(tickets) OVER (ORDER BY day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS moving_avg_7
  FROM v_daily_tickets;`,
  'tier-rank': `SELECT event_id, tier_key, SUM(qty * unit_price) AS tier_revenue,
       RANK() OVER (PARTITION BY event_id ORDER BY SUM(qty * unit_price) DESC) AS rnk
  FROM booking_items JOIN ticket_tiers USING (tier_id) GROUP BY event_id, tier_key;`,
  trend: `SELECT event_id, day, tickets,
       LAG(tickets) OVER (PARTITION BY event_id ORDER BY day) AS prev_tickets,
       tickets - LAG(tickets) OVER (PARTITION BY event_id ORDER BY day) AS delta
  FROM v_daily_tickets_by_event;`,
} as const

export type ReportType = keyof typeof REPORT_SQL

export function runningTotal(events: DbEvent[]) {
  return events.flatMap((e) => {
    let run = 0
    return eventDaily(e).map((d) => {
      run += d.revenue
      return {
        eventId: e.id,
        eventTitle: e.title,
        day: d.day,
        revenue: d.revenue,
        runningRevenue: run,
      }
    })
  })
}

export function movingAvg(events: DbEvent[], days: number) {
  const series = dailySeries(events, days + 6)
  return series
    .map((d, i) => {
      const win = series.slice(Math.max(0, i - 6), i + 1)
      const avg = win.reduce((n, x) => n + x.tickets, 0) / win.length
      return { day: d.day, tickets: d.tickets, movingAvg7: Math.round(avg * 10) / 10 }
    })
    .slice(6)
}

export function tierRank(events: DbEvent[]) {
  return events.flatMap((e) => {
    const map = new Map<TierKey, { tierName: string; revenue: number; tickets: number }>()
    for (const t of e.tiers) map.set(t.tierKey, { tierName: t.name, revenue: 0, tickets: 0 })
    for (const b of eventBookings(e)) {
      if (!confirmed(b)) continue
      const row = map.get(b.tierKey)
      if (row) {
        row.revenue += b.total - b.refunded
        row.tickets += b.qty
      }
    }
    const rows = [...map].map(([tierKey, v]) => ({
      eventId: e.id,
      eventTitle: e.title,
      tierKey,
      ...v,
    }))
    rows.sort((a, b) => b.revenue - a.revenue)
    // RANK(): ties share a rank and leave a gap after them.
    return rows.map((r, i) => ({
      ...r,
      rnk:
        i > 0 && rows[i - 1].revenue === r.revenue
          ? rows.findIndex((x) => x.revenue === r.revenue) + 1
          : i + 1,
    }))
  })
}

export function trend(events: DbEvent[], days: number) {
  return events.flatMap((e) => {
    const daily = eventDaily(e).slice(-(days + 1))
    return daily.slice(1).map((d, i) => {
      const prev = daily[i].tickets
      const delta = d.tickets - prev
      return {
        eventId: e.id,
        eventTitle: e.title,
        day: d.day,
        tickets: d.tickets,
        prevTickets: prev,
        delta,
        direction: delta > 0 ? ('UP' as const) : delta < 0 ? ('DOWN' as const) : ('FLAT' as const),
      }
    })
  })
}

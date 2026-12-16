// Per-event seat state for the mock, standing in for Oracle's EVENT_SEATS table.
// Each event's map is filled the first time someone opens it, then a ticker plays
// "other customers" holding and buying seats every few seconds (ROADMAP §3 live updates).

import type { SeatStatus, VenueLayout, Zone } from '@/features/venue/types'
import { db } from './db'
import { ledgerClaims } from './ledger'
import { venueLayouts } from './seed'

export interface EventSeatState {
  eventId: number
  layout: VenueLayout
  version: number
  /** Only non-available seats are stored (EVENT_SEATS rows that aren't AVAILABLE). */
  status: Map<string, Exclude<SeatStatus, 'available'>>
  held: Set<string>
  /** Held by a real customer's hold (POST /holds): the ticker never touches these. */
  reserved: Set<string>
  standingSold: Map<string, number>
  /** Change log for delta polling: [version, seatId, status]. */
  changes: [number, string, SeatStatus][]
  lastSeen: number
}

const states = new Map<number, EventSeatState>()
const MAX_CHANGES = 4000

/** Small seeded RNG so every reload shows the same starting map for an event. */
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

const tierDemand: Record<Zone['tier'], number> = {
  vip: 1.08,
  premium: 1.05,
  enclosure: 1,
  standard: 0.97,
  general: 0.9,
  ga: 1,
}

function init(eventId: number): EventSeatState | null {
  const event = db.events.find((e) => e.id === eventId)
  if (!event) return null
  const layout = venueLayouts[event.venueId]
  if (!layout) return null
  const rand = rng(eventId * 7919)
  const st: EventSeatState = {
    eventId,
    layout,
    version: 1,
    status: new Map(),
    held: new Set(),
    reserved: new Set(),
    standingSold: new Map(),
    changes: [],
    lastSeen: Date.now(),
  }

  layout.zones.forEach((z, zi) => {
    const target = Math.min(0.97, event.soldPct * tierDemand[z.tier])
    if (z.standing) {
      st.standingSold.set(z.id, Math.round(z.capacity * target))
      return
    }
    // A two-state Markov chain per row, so sales come in clumps (groups buy together)
    // while the long-run share sold still matches the target.
    const stay = 0.82
    const enter = Math.min(0.97, (target * (1 - stay)) / Math.max(0.03, 1 - target))
    for (const row of z.rows) {
      let sold = rand() < target
      for (const s of row.seats) {
        sold = rand() < (sold ? stay : enter)
        if (sold) st.status.set(s.id, 'sold')
        else if (rand() < 0.012) {
          st.status.set(s.id, 'held')
          st.held.add(s.id)
        }
      }
    }
    // A few blocked seats (camera and production positions) in every third zone.
    if (zi % 3 === 1 && z.rows.length > 2) {
      for (const s of z.rows[0].seats.slice(0, 3)) {
        st.status.set(s.id, 'blocked')
        st.held.delete(s.id)
      }
    }
  })

  // Re-apply real holds and bookings kept in the ledger (they survive a reload).
  const claims = ledgerClaims(eventId)
  for (const id of claims.sold) {
    st.status.set(id, 'sold')
    st.held.delete(id)
  }
  for (const id of claims.held) {
    st.status.set(id, 'held')
    st.held.add(id)
    st.reserved.add(id)
  }
  for (const id of claims.blocked) {
    st.status.set(id, 'blocked')
    st.held.delete(id)
  }
  for (const [zoneId, qty] of claims.standing) {
    const z = layout.zones.find((x) => x.id === zoneId)
    if (z)
      st.standingSold.set(zoneId, Math.min(z.capacity, (st.standingSold.get(zoneId) ?? 0) + qty))
  }

  states.set(eventId, st)
  syncEvent(st)
  return st
}

export function seatState(eventId: number) {
  const st = states.get(eventId) ?? init(eventId)
  if (st) st.lastSeen = Date.now()
  return st
}

export function zoneCounts(st: EventSeatState) {
  const taken = new Map<string, number>()
  for (const z of st.layout.zones) {
    if (z.standing) taken.set(z.id, st.standingSold.get(z.id) ?? 0)
    else {
      let n = 0
      for (const r of z.rows) for (const s of r.seats) if (st.status.has(s.id)) n++
      taken.set(z.id, n)
    }
  }
  const out: Record<string, { left: number; capacity: number }> = {}
  for (const z of st.layout.zones)
    out[z.id] = { left: Math.max(0, z.capacity - (taken.get(z.id) ?? 0)), capacity: z.capacity }
  return out
}

/** Keep the listing's "seats left" in step with the seat map. */
export function syncEvent(st: EventSeatState) {
  const event = db.events.find((e) => e.id === st.eventId)
  if (!event) return
  const counts = zoneCounts(st)
  event.seatsLeft = Object.values(counts).reduce((n, c) => n + c.left, 0)
}

export function setSeat(st: EventSeatState, seatId: string, status: SeatStatus) {
  if (status === 'available') st.status.delete(seatId)
  else st.status.set(seatId, status)
  if (status === 'held') st.held.add(seatId)
  else st.held.delete(seatId)
  st.changes.push([st.version, seatId, status])
  if (st.changes.length > MAX_CHANGES) st.changes.splice(0, st.changes.length - MAX_CHANGES)
}

/** Snapshot (no `since`, or too old) or the changes after `since`. */
export function statusSince(st: EventSeatState, since: number | null) {
  const oldest = st.changes.length ? st.changes[0][0] : st.version
  if (since === null || since < oldest - 1 || since > st.version) {
    return {
      version: st.version,
      full: true,
      seats: Object.fromEntries(st.status),
      zones: zoneCounts(st),
    }
  }
  const seats: Record<string, SeatStatus> = {}
  for (const [v, id, s] of st.changes) if (v > since) seats[id] = s
  return { version: st.version, full: false, seats, zones: zoneCounts(st) }
}

// ── The ticker: other customers holding, buying and letting go of seats ──────────

function randomAvailable(st: EventSeatState, rand: () => number) {
  const seated = st.layout.zones.filter((z) => !z.standing && z.rows.length)
  if (!seated.length) return null // an all-standing venue (open ground)
  for (let tries = 0; tries < 12; tries++) {
    const z = seated[Math.floor(rand() * seated.length)]
    const r = z.rows[Math.floor(rand() * z.rows.length)]
    if (!r.seats.length) continue
    const s = r.seats[Math.floor(rand() * r.seats.length)]
    if (!st.status.has(s.id)) return s.id
  }
  return null
}

function tick() {
  const now = Date.now()
  for (const st of states.values()) {
    if (now - st.lastSeen > 60_000) continue // nobody is watching this map
    st.version++
    const rand = Math.random
    const n = 1 + Math.floor(rand() * 4)
    for (let i = 0; i < n; i++) {
      const roll = rand()
      const heldIds = [...st.held].filter((id) => !st.reserved.has(id))
      if (roll < 0.55 || !heldIds.length) {
        const id = randomAvailable(st, rand)
        if (id) setSeat(st, id, 'held')
      } else {
        const id = heldIds[Math.floor(rand() * heldIds.length)]
        setSeat(st, id, roll < 0.8 ? 'sold' : 'available')
      }
    }
    // Standing zones: a few tickets go now and then.
    const standing = st.layout.zones.filter((z) => z.standing)
    if (standing.length && rand() < 0.5) {
      const z = standing[Math.floor(rand() * standing.length)]
      const sold = st.standingSold.get(z.id) ?? 0
      st.standingSold.set(z.id, Math.min(z.capacity, sold + 1 + Math.floor(rand() * 4)))
    }
    syncEvent(st)
  }
}

setInterval(tick, 3000)

// Dev-only hook for demos and tests: take a seat "from someone else" on demand.
declare global {
  interface Window {
    __frontrow?: {
      takeSeat: (eventId: number, seatId: string, status?: 'held' | 'sold') => boolean
      /** Make every active hold run out in `seconds` (to demo the amber countdown and expiry). */
      shortenHolds?: (seconds: number) => number
    }
  }
}

window.__frontrow = {
  ...window.__frontrow,
  takeSeat(eventId, seatId, status = 'sold') {
    const st = seatState(eventId)
    if (!st) return false
    st.version++
    setSeat(st, seatId, status)
    syncEvent(st)
    return true
  },
}

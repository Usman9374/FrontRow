// The organizer/staff/admin side of the mock database: events made or edited in the
// studio, the custom venues they were built on, and gate check-ins (Oracle EVENTS,
// VENUES → ZONES → SEATS and CHECK_INS).
//
// Seed events are rebuilt on every reload, so changes to them are kept here as
// overrides and merged back in at load. Kept in localStorage under its own key so the
// booking ledger (tickets, reviews) is not reseeded when this shape changes.
// Clear it with `localStorage.removeItem('frontrow.mockdb.studio')`.

import type { OrganizerType, VenueInfo } from '@/api/schemas'
import type { VenueKind } from '@/features/venue/types'
import { generateLayout, layoutStats, type ParamsByKind } from '@/features/venue/generators'
import { db } from './db'
import { venueLayouts, type DbEvent, type DbVenue } from './seed'

export interface CustomVenue {
  id: number
  name: string
  city: string
  kind: VenueKind
  params: ParamsByKind[VenueKind]
  info?: VenueInfo
  ownerId?: number
}

/** An organizer's profile (Oracle ORGANIZERS). Seed hosts start from SEED_ORGANIZERS. */
export interface OrganizerRow {
  userId: number
  orgName: string
  orgType: OrganizerType
  phone: string
  city: string
  website: string
  bio: string
  ownsVenue: boolean
  logoUrl: string | null
  payout: { bank: string; accountTitle: string; last4: string } | null
  createdAt: number
}

export interface CheckInRow {
  id: number
  ticketId: number | null
  ticketCode: string
  eventId: number
  staffId: number
  staffName: string
  result: 'ACCEPTED' | 'DUPLICATE' | 'REJECTED'
  reason: string
  scannedAt: number
}

interface StudioStore {
  v: number
  /** Whole event rows: new ones (id ≥ 1000) and edited seed events (override by id). */
  events: DbEvent[]
  venues: CustomVenue[]
  checkIns: CheckInRow[]
  /** New and edited organizer profiles. */
  organizers: OrganizerRow[]
  seq: { event: number; venue: number; checkIn: number }
}

const KEY = 'frontrow.mockdb.studio'
const VERSION = 2

function load(): StudioStore {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as StudioStore
      if (parsed.v === VERSION) return parsed
    }
  } catch {
    /* corrupt storage: start clean */
  }
  return {
    v: VERSION,
    events: [],
    venues: [],
    checkIns: [],
    organizers: [],
    seq: { event: 1000, venue: 100, checkIn: 1 },
  }
}

export const studio: StudioStore = load()

export function saveStudio() {
  try {
    localStorage.setItem(KEY, JSON.stringify(studio))
  } catch {
    /* storage full (large poster uploads): keep working in memory */
  }
}

/** Generates the layout for a custom venue and registers it like a seed venue. */
export function registerVenue(v: CustomVenue): DbVenue {
  const layout = generateLayout(v.kind, v.params, { id: `venue-${v.id}`, name: v.name })
  venueLayouts[v.id] = layout
  const row: DbVenue = {
    id: v.id,
    name: v.name,
    kind: v.kind,
    city: v.city,
    capacity: layoutStats(layout).capacity,
    info: v.info,
    ownerId: v.ownerId,
  }
  const i = db.venues.findIndex((x) => x.id === v.id)
  if (i >= 0) db.venues[i] = row
  else db.venues.push(row)
  return row
}

/** Insert or replace an event row in both the live db and the saved store. */
export function upsertEvent(e: DbEvent) {
  const i = db.events.findIndex((x) => x.id === e.id)
  if (i >= 0) db.events[i] = e
  else db.events.push(e)
  const j = studio.events.findIndex((x) => x.id === e.id)
  if (j >= 0) studio.events[j] = e
  else studio.events.push(e)
  saveStudio()
}

/** Merge the saved venues and events into the live db. */
function applyStudio() {
  for (const v of studio.venues) registerVenue(v)
  for (const e of studio.events) {
    const i = db.events.findIndex((x) => x.id === e.id)
    if (i >= 0) db.events[i] = e
    else db.events.push(e)
  }
}

// Apply saved venues and events on load, before any handler builds a seat map.
applyStudio()

// Another tab saved (an organizer submitted, an admin approved): pick its changes up here,
// so the roles can be demoed side by side in separate tabs.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return
    try {
      const fresh = JSON.parse(e.newValue) as StudioStore
      if (fresh.v !== VERSION) return
      Object.assign(studio, fresh)
      applyStudio()
    } catch {
      /* ignore a half-written value */
    }
  })

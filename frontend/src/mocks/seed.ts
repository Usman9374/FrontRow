// Seed data for the in-memory mock. Demo accounts only: these are not real people.
// All demo accounts share DEMO_PASSWORD so they can be typed in a viva.

import type { Category, Event, Role, Tier } from '@/api/schemas'
import { DEFAULT_PARAMS, generateLayout, layoutStats } from '@/features/venue/generators'
import type { VenueLayout } from '@/features/venue/types'

import { DEMO_PASSWORD } from './demo'
export { DEMO_PASSWORD }

export interface DbUser {
  id: number
  fullName: string
  email: string
  password: string // mock only: the real backend stores a bcrypt/argon2 hash
  role: Role
  status: 'ACTIVE' | 'DISABLED'
}

export const seedUsers: DbUser[] = [
  {
    id: 1,
    fullName: 'Ayesha Khan',
    email: 'customer@frontrow.test',
    password: DEMO_PASSWORD,
    role: 'CUSTOMER',
    status: 'ACTIVE',
  },
  {
    id: 2,
    fullName: 'Bilal Ahmed',
    email: 'organizer@frontrow.test',
    password: DEMO_PASSWORD,
    role: 'ORGANIZER',
    status: 'ACTIVE',
  },
  {
    id: 3,
    fullName: 'Sana Malik',
    email: 'staff@frontrow.test',
    password: DEMO_PASSWORD,
    role: 'STAFF',
    status: 'ACTIVE',
  },
  {
    id: 4,
    fullName: 'Hamza Raza',
    email: 'admin@frontrow.test',
    password: DEMO_PASSWORD,
    role: 'ADMIN',
    status: 'ACTIVE',
  },
  {
    id: 5,
    fullName: 'Disabled Demo',
    email: 'disabled@frontrow.test',
    password: DEMO_PASSWORD,
    role: 'CUSTOMER',
    status: 'DISABLED',
  },
]

export interface DbVenue {
  id: number
  name: string
  kind: Event['venueKind']
  city: string
  capacity: number
}

const venueDefs: Omit<DbVenue, 'capacity'>[] = [
  { id: 1, name: 'Gaddafi Stadium', kind: 'stadium', city: 'Lahore' },
  { id: 2, name: 'Expo Arena', kind: 'arena', city: 'Karachi' },
  { id: 3, name: 'Alhamra Hall I', kind: 'theatre', city: 'Lahore' },
  { id: 4, name: 'Lake View Grounds', kind: 'ground', city: 'Islamabad' },
  { id: 5, name: 'Main Auditorium, University Campus', kind: 'hall', city: 'Rawalpindi' },
]

/** One generated layout per venue (the cricket stadium is ~26k seats, 8 stands, 2 tiers). */
export const venueLayouts: Record<number, VenueLayout> = Object.fromEntries(
  venueDefs.map((v) => [
    v.id,
    generateLayout(v.kind, DEFAULT_PARAMS[v.kind], { id: `venue-${v.id}`, name: v.name }),
  ]),
)

/** Capacity comes from the generated layout, so every number in the app agrees. */
export const seedVenues: DbVenue[] = venueDefs.map((v) => ({
  ...v,
  capacity: layoutStats(venueLayouts[v.id]).capacity,
}))

const rs = (rupees: number) => rupees * 100

export const tierSets: Record<DbVenue['kind'], Tier[]> = {
  stadium: [
    { tierKey: 'vip', name: 'Pavilion Box', price: rs(15000) },
    { tierKey: 'premium', name: 'Premium Stand', price: rs(6000) },
    { tierKey: 'enclosure', name: 'Named Enclosure', price: rs(3500) },
    { tierKey: 'standard', name: 'Standard Stand', price: rs(1500) },
    { tierKey: 'general', name: 'Upper Tier', price: rs(700) },
  ],
  arena: [
    { tierKey: 'vip', name: 'Front Row', price: rs(25000) },
    { tierKey: 'ga', name: 'Floor Pit', price: rs(9000) },
    { tierKey: 'premium', name: 'Lower Bowl', price: rs(7000) },
    { tierKey: 'general', name: 'Upper Bowl', price: rs(3500) },
  ],
  theatre: [
    { tierKey: 'vip', name: 'Orchestra', price: rs(6000) },
    { tierKey: 'premium', name: 'Mezzanine', price: rs(4000) },
    { tierKey: 'standard', name: 'Balcony', price: rs(2000) },
  ],
  ground: [
    { tierKey: 'vip', name: 'VIP Lawn', price: rs(12000) },
    { tierKey: 'ga', name: 'General Admission', price: rs(3000) },
  ],
  hall: [
    { tierKey: 'premium', name: 'Front Rows', price: rs(1500) },
    { tierKey: 'standard', name: 'Standard', price: rs(800) },
    { tierKey: 'ga', name: 'Standing (back)', price: rs(300) },
  ],
}

type EventSeed = [
  title: string,
  subtitle: string,
  category: Category,
  venueId: number,
  daysAhead: number,
  hour: number,
  soldPct: number,
]

const eventSeeds: EventSeed[] = [
  ['Lahore Qalandars vs Karachi Kings', 'PSL Eliminator under lights', 'cricket', 1, 6, 19, 0.82],
  ['Pakistan vs England, 2nd ODI', 'Day-night international', 'cricket', 1, 17, 14, 0.64],
  ['Islamabad United vs Peshawar Zalmi', 'PSL league match', 'cricket', 1, 28, 19, 0.41],
  ['National T20 Cup Final', 'Domestic championship decider', 'cricket', 1, 45, 18, 0.22],
  [
    'Lahore Derby: Wapda vs Sui Southern',
    'Pakistan Premier League football',
    'football',
    1,
    38,
    20,
    0.15,
  ],
  ['Atif Aslam Live', 'The Homecoming Tour', 'concert', 2, 9, 20, 0.91],
  ['Coke Studio Live', 'Season showcase with the house band', 'concert', 2, 23, 20, 0.58],
  ['Hasan Raheem & Friends', 'An evening of new Pakistani pop', 'concert', 2, 33, 21, 0.37],
  ['Strings: The Farewell Show', 'Thirty years in one night', 'concert', 2, 52, 20, 0.12],
  ['Mughal-e-Azam: The Musical', 'Broadway-style revival', 'theatre', 3, 4, 19, 0.88],
  ['Rafi Peer Puppet Theatre', 'A family matinee', 'theatre', 3, 12, 15, 0.47],
  ['Tamasha: A New Urdu Play', 'Premiere season', 'theatre', 3, 26, 20, 0.29],
  ['Lahore Music Meet', 'Two stages, one weekend', 'festival', 4, 14, 16, 0.52],
  [
    'Margalla Food & Music Festival',
    'Street food, live sets, fireworks',
    'festival',
    4,
    20,
    15,
    0.35,
  ],
  ['Sufi Night at the Lake', 'Qawwali under the stars', 'festival', 4, 40, 20, 0.18],
  ['Stand-up Saturday', 'Six comics, one mic', 'comedy', 5, 3, 21, 0.73],
  ['The Funny Side of Exams', 'Campus comedy special', 'comedy', 5, 19, 19, 0.44],
  ['Databases at Scale', 'Guest lecture: Oracle RAC in production', 'talk', 5, 8, 11, 0.6],
  ['Founders Fireside', 'Building a startup in Pakistan', 'talk', 5, 30, 17, 0.25],
  ['AI for Everyone', 'A beginner-friendly evening talk', 'talk', 5, 48, 18, 0.1],
]

function startsAt(daysAhead: number, hour: number) {
  const d = new Date()
  d.setDate(d.getDate() + daysAhead)
  d.setHours(hour, 0, 0, 0)
  return d.toISOString()
}

export type DbEvent = Event & {
  organizerId: number
  /** Target share sold, used to fill the seat map when the event is first opened. */
  soldPct: number
  description: string
  endsAt: string
  saleStart: string
  saleEnd: string
  maxPerOrder: number
  posterUrl: string | null
  /** Set when an admin sends the event back; the event returns to DRAFT. */
  rejectReason: string | null
  createdAt: string
}

const DAY_MS = 86_400_000

/** Sale window, end time and copy for seed events (organizer-made events set these in the form). */
function seedDetails(title: string, subtitle: string, start: string) {
  const s = new Date(start).getTime()
  const now = Date.now()
  // Sales opened 90 days before the event, and at least 75 days ago, so every event has
  // enough history for the dashboard's "vs previous period" comparisons.
  const saleStart = Math.min(s - 90 * DAY_MS, now - 75 * DAY_MS)
  return {
    description: `${subtitle}. ${title} — doors open an hour before the start. Bring your QR ticket; it is scanned at the gate.`,
    endsAt: new Date(s + 3 * 3_600_000).toISOString(),
    saleStart: new Date(saleStart).toISOString(),
    saleEnd: new Date(s - 30 * 60_000).toISOString(),
    maxPerOrder: 6,
    posterUrl: null,
    rejectReason: null,
    createdAt: new Date(saleStart - 3 * DAY_MS).toISOString(),
  }
}

/** Events that already happened: not listed, but their pages, tickets and reviews stay. */
const pastSeeds: EventSeed[] = [
  ['Multan Sultans vs Quetta Gladiators', 'PSL league match', 'cricket', 1, -9, 19, 0.93],
  ['Winter Jazz at Alhamra', 'A night of standards and new sounds', 'concert', 3, -20, 20, 0.97],
]

export function buildSeedEvents(): DbEvent[] {
  const upcoming = eventSeeds.map(
    ([title, subtitle, category, venueId, days, hour, soldPct], i) => {
      const venue = seedVenues.find((v) => v.id === venueId)!
      const tiers = tierSets[venue.kind]
      const prices = tiers.map((t) => t.price)
      return {
        id: 101 + i,
        organizerId: 2,
        title,
        subtitle,
        category,
        city: venue.city,
        venueId,
        venueName: venue.name,
        venueKind: venue.kind,
        startsAt: startsAt(days, hour),
        status: 'PUBLISHED',
        posterHue: (i * 47 + 12) % 360,
        tiers,
        priceFrom: Math.min(...prices),
        priceTo: Math.max(...prices),
        capacity: venue.capacity,
        seatsLeft: Math.round(venue.capacity * (1 - soldPct)),
        soldPct,
        ...seedDetails(title, subtitle, startsAt(days, hour)),
      } satisfies DbEvent
    },
  )
  const past = pastSeeds.map(([title, subtitle, category, venueId, days, hour, soldPct], i) => {
    const venue = seedVenues.find((v) => v.id === venueId)!
    const prices = tierSets[venue.kind].map((t) => t.price)
    return {
      id: 91 + i,
      organizerId: 2,
      title,
      subtitle,
      category,
      city: venue.city,
      venueId,
      venueName: venue.name,
      venueKind: venue.kind,
      startsAt: startsAt(days, hour),
      status: 'COMPLETED',
      posterHue: (i * 83 + 200) % 360,
      tiers: tierSets[venue.kind],
      priceFrom: Math.min(...prices),
      priceTo: Math.max(...prices),
      capacity: venue.capacity,
      seatsLeft: Math.round(venue.capacity * (1 - soldPct)),
      soldPct,
      ...seedDetails(title, subtitle, startsAt(days, hour)),
    } satisfies DbEvent
  })
  return [...upcoming, ...past]
}

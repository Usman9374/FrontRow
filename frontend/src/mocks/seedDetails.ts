// The organizer-side seed: host profiles, venue details, and the lineup, policies and FAQs
// every seed event carries. All names here are made up for the demo.

import {
  emptyDetails,
  type AgeLimit,
  type Category,
  type EventDetails,
  type EventType,
  type OrganizerType,
  type RefundPolicy,
  type TierExtras,
  type VenueInfo,
} from '@/api/schemas'
import type { TierKey } from '@/components/tiers'
import type { VenueLayout } from '@/features/venue/types'

const H = 3_600_000

// ── Who runs which seed event (others keep the organizer in the event list) ────────

export const EVENT_OWNER: Record<number, number> = {
  108: 15,
  112: 15,
  103: 16,
  104: 16,
  106: 16,
  107: 16,
  109: 16,
  131: 17,
  132: 17,
  133: 17,
  134: 17,
  150: 18,
  151: 18,
  152: 18,
  135: 19,
  136: 19,
  137: 19,
  138: 20,
  139: 20,
  140: 20,
  141: 20,
  142: 20,
}

// ── Organizer profiles ───────────────────────────────────────────────────────────────

export interface SeedOrganizer {
  userId: number
  orgName: string
  orgType: OrganizerType
  phone: string
  city: string
  website: string
  bio: string
  ownsVenue: boolean
  payout: { bank: string; accountTitle: string; last4: string } | null
  /** Days before today the account was made. */
  since: number
}

export const SEED_ORGANIZERS: SeedOrganizer[] = [
  {
    userId: 2,
    orgName: 'FrontRow Live',
    orgType: 'PROMOTER',
    phone: '03001112233',
    city: 'Lahore',
    website: 'frontrowlive.pk',
    bio: 'Big nights at big venues: cricket under lights, arena concerts and New Year by the sea.',
    ownsVenue: false,
    payout: { bank: 'Meezan Bank', accountTitle: 'FrontRow Live (Pvt) Ltd', last4: '4471' },
    since: 420,
  },
  {
    userId: 7,
    orgName: 'Zara Hussain Productions',
    orgType: 'PROMOTER',
    phone: '03214445566',
    city: 'Islamabad',
    website: '@zhproductions',
    bio: 'Festivals, food weekends, theatre and workshops across the twin cities and Karachi.',
    ownsVenue: false,
    payout: { bank: 'HBL', accountTitle: 'Zara Hussain Productions', last4: '0932' },
    since: 380,
  },
  {
    userId: 15,
    orgName: 'Liberty Arena Group',
    orgType: 'VENUE_OWNER',
    phone: '03335557788',
    city: 'Lahore',
    website: 'libertyarena.pk',
    bio: 'We run Liberty Arena in Lahore and Expo Arena in Karachi, and host our own shows in both.',
    ownsVenue: true,
    payout: { bank: 'Bank Alfalah', accountTitle: 'Liberty Arena Group', last4: '2210' },
    since: 300,
  },
  {
    userId: 16,
    orgName: 'Two Rivers Sports League',
    orgType: 'SPORTS',
    phone: '03017778899',
    city: 'Lahore',
    website: 'tworiversleague.pk',
    bio: 'Club cricket, football derbies and the city marathon. Family enclosures at every match.',
    ownsVenue: false,
    payout: { bank: 'UBL', accountTitle: 'Two Rivers Sports League', last4: '6618' },
    since: 260,
  },
  {
    userId: 17,
    orgName: 'Curtain Call Theatre Co.',
    orgType: 'COMPANY',
    phone: '03122223344',
    city: 'Karachi',
    website: '@curtaincallpk',
    bio: 'A repertory company staging classics, puppetry and new Urdu plays.',
    ownsVenue: false,
    payout: { bank: 'MCB', accountTitle: 'Curtain Call Theatre', last4: '7754' },
    since: 210,
  },
  {
    userId: 18,
    orgName: 'Campus Collective',
    orgType: 'SOCIETY',
    phone: '03456667788',
    city: 'Rawalpindi',
    website: '',
    bio: 'The student events society: spring fest, the debate final and the convocation concert.',
    ownsVenue: false,
    payout: null,
    since: 90,
  },
  {
    userId: 19,
    orgName: 'Laugh Lane Comedy',
    orgType: 'ARTIST',
    phone: '03089990011',
    city: 'Lahore',
    website: '@laughlane',
    bio: 'Stand-up and improv nights with new comics every month.',
    ownsVenue: false,
    payout: { bank: 'JazzCash Business', accountTitle: 'Rabia Khalid', last4: '3305' },
    since: 150,
  },
  {
    userId: 20,
    orgName: 'DevSummit PK',
    orgType: 'COMPANY',
    phone: '03311234567',
    city: 'Islamabad',
    website: 'devsummit.pk',
    bio: 'Talks, hackathons and meetups for developers and founders.',
    ownsVenue: false,
    payout: { bank: 'Standard Chartered', accountTitle: 'DevSummit PK', last4: '8890' },
    since: 180,
  },
]

// ── Venue details ────────────────────────────────────────────────────────────────────

export const VENUE_INFO: Record<number, VenueInfo> = {
  1: {
    address: 'Ferozepur Road, Gulberg III, Lahore',
    facilities: ['PARKING', 'WHEELCHAIR', 'PRAYER', 'FOOD', 'ATM', 'FIRST_AID', 'FAMILY'],
    gates: 'Gates 1–4 (north stands), 5–8 (south stands), VIP entry from the Pavilion side.',
    transport: 'Metro Bus: Kalma Chowk (10 min walk). Shuttles from Liberty Market.',
  },
  2: {
    address: 'Expo Centre, University Road, Karachi',
    facilities: ['PARKING', 'WHEELCHAIR', 'FOOD', 'ATM', 'FIRST_AID', 'CLOAKROOM', 'AC'],
    gates: 'Hall entrance A for floor and lower bowl, B for the upper bowl.',
    transport: 'Green Line: Expo Centre is a 5 minute walk. Ride-hail drop-off at Gate 2.',
  },
  3: {
    address: 'The Mall, Lahore',
    facilities: ['PARKING', 'WHEELCHAIR', 'CLOAKROOM', 'AC', 'FIRST_AID'],
    gates: 'Main foyer; balcony via the side stairs.',
    transport: 'Parking at Charing Cross; Orange Line GPO station nearby.',
  },
  4: {
    address: 'Lake View Park, Murree Road, Islamabad',
    facilities: ['PARKING', 'FOOD', 'PRAYER', 'FIRST_AID', 'SMOKING', 'FAMILY'],
    gates: 'Main gate from Murree Road; VIP lawn entry from the lake side.',
    transport: 'Free parking inside the park. Shuttles from Faizabad.',
  },
  5: {
    address: 'University Campus, Rawalpindi',
    facilities: ['WHEELCHAIR', 'PRAYER', 'WIFI', 'AC'],
    gates: 'Enter from the main campus gate; bring a CNIC or student card.',
    transport: 'Metro: 6th Road station (15 min walk).',
  },
  6: {
    address: 'M.R. Kayani Road, Karachi',
    facilities: ['PARKING', 'WHEELCHAIR', 'CLOAKROOM', 'AC', 'FOOD'],
    gates: 'Auditorium doors open 30 minutes before.',
    transport: 'Parking in the Arts Council compound.',
  },
  7: {
    address: 'Native Jetty Bridge, Karachi',
    facilities: ['PARKING', 'FOOD', 'ATM', 'FIRST_AID', 'SMOKING'],
    gates: 'Main gate on the bridge side; VIP from the harbour deck.',
    transport: 'Valet and paid parking; heavy traffic after 7 pm.',
  },
  8: {
    address: 'Ferozepur Road, Lahore',
    facilities: ['WHEELCHAIR', 'WIFI', 'AC', 'FOOD'],
    gates: 'Ground floor lobby, lifts to the hall.',
    transport: 'Metro Bus: Kalma Chowk (5 min walk).',
  },
  9: {
    address: 'Garden Avenue, Shakarparian, Islamabad',
    facilities: ['PARKING', 'WHEELCHAIR', 'PRAYER', 'WIFI', 'AC', 'CLOAKROOM'],
    gates: 'Main entrance; registration desk in the foyer.',
    transport: 'Large car park on site.',
  },
  10: {
    address: 'Liberty Market, Gulberg, Lahore',
    facilities: ['PARKING', 'WHEELCHAIR', 'FOOD', 'ATM', 'AC', 'CLOAKROOM'],
    gates: 'North doors for the floor, south doors for seating.',
    transport: 'Paid basement parking; ride-hail pick-up on Main Boulevard.',
  },
}

// ── Event details ────────────────────────────────────────────────────────────────────

const TYPE: Record<Category, EventType> = {
  cricket: 'MATCH',
  football: 'MATCH',
  sports: 'MATCH',
  concert: 'CONCERT',
  theatre: 'PLAY',
  festival: 'FESTIVAL',
  food: 'FESTIVAL',
  comedy: 'STANDUP',
  talk: 'CONFERENCE',
  tech: 'CONFERENCE',
  nightlife: 'PARTY',
  art: 'EXHIBITION',
  workshop: 'WORKSHOP',
  campus: 'FESTIVAL',
}

const AGE: Partial<Record<Category, AgeLimit>> = {
  nightlife: '18',
  comedy: '16',
  theatre: '12',
}

const POLICY: Record<Category, RefundPolicy> = {
  cricket: '48H',
  football: '48H',
  sports: '7D',
  concert: '7D',
  theatre: '48H',
  festival: '7D',
  food: 'ALWAYS',
  comedy: 'NONE',
  talk: 'ALWAYS',
  tech: 'ALWAYS',
  nightlife: 'NONE',
  art: 'ALWAYS',
  workshop: '7D',
  campus: '48H',
}

/** Hours before the start the gates open. */
const DOORS: Partial<Record<Category, number>> = {
  cricket: 2,
  football: 1.5,
  sports: 1,
  concert: 1,
  festival: 1,
  nightlife: 0.5,
}

const LINEUP: Partial<Record<Category, EventDetails['lineup']>> = {
  concert: [
    { name: 'The Rooftop Ensemble', role: 'Support act', headliner: false },
    { name: 'DJ Noor', role: 'Opening set', headliner: false },
  ],
  nightlife: [
    { name: 'Kaif & Static', role: 'Headline DJs', headliner: true },
    { name: 'Selector Mahi', role: 'Warm-up', headliner: false },
    { name: 'Lights by Prism Collective', role: 'Visuals', headliner: false },
  ],
  festival: [
    { name: 'Saieen Qawwal Party', role: 'Qawwali', headliner: true },
    { name: 'Dhol Brothers', role: 'Live dhol', headliner: false },
    { name: 'Rang Folk Troupe', role: 'Folk dance', headliner: false },
  ],
  comedy: [
    { name: 'Faraz Haider', role: 'Host', headliner: true },
    { name: 'Mehreen Ali', role: 'Comic', headliner: false },
    { name: 'Taimur Q.', role: 'Comic', headliner: false },
  ],
  talk: [
    { name: 'Dr. Ayla Shah', role: 'Keynote', headliner: true },
    { name: 'Kashif Rana', role: 'Panel', headliner: false },
  ],
  tech: [
    { name: 'Dr. Ayla Shah', role: 'Keynote', headliner: true },
    { name: 'Nadia Rehman', role: 'Workshop lead', headliner: false },
    { name: 'Omer Siddiq', role: 'Panel host', headliner: false },
  ],
  theatre: [
    { name: 'Curtain Call ensemble', role: 'Cast of 24', headliner: true },
    { name: 'Live orchestra', role: 'Score', headliner: false },
  ],
  workshop: [{ name: 'Sana Iqbal', role: 'Instructor', headliner: true }],
  art: [{ name: 'Guest curators', role: 'Curators', headliner: true }],
  food: [
    { name: '60+ food stalls', role: 'Vendors', headliner: true },
    { name: 'Acoustic stage', role: 'Live music', headliner: false },
  ],
  campus: [
    { name: 'University band', role: 'Live', headliner: true },
    { name: 'Alumni performers', role: 'Guest sets', headliner: false },
  ],
}

const FAQ: Partial<Record<Category, EventDetails['faqs']>> = {
  cricket: [
    {
      q: 'Can I bring food or water?',
      a: 'Sealed water bottles up to 500 ml are allowed. Food is sold inside the stadium.',
    },
    {
      q: 'Do children need a ticket?',
      a: 'Children under 3 sit on a lap for free. Everyone else needs a ticket.',
    },
    {
      q: 'What if it rains?',
      a: 'If no ball is bowled, tickets are refunded in full within 7 days.',
    },
  ],
  concert: [
    { q: 'Is there an age limit?', a: 'All ages. Under 14s must come with an adult.' },
    { q: 'Can I re-enter?', a: 'No re-entry once your ticket is scanned.' },
  ],
  theatre: [
    {
      q: 'Can latecomers go in?',
      a: 'Latecomers are seated at the interval so the performance is not disturbed.',
    },
    { q: 'How long is the show?', a: 'About 2 hours 20 minutes with one interval.' },
  ],
  festival: [
    { q: 'Is it family friendly?', a: 'Yes, with a family area and prayer space on site.' },
    { q: 'Is there parking?', a: 'Free parking on site; arrive early, it fills by 8 pm.' },
  ],
  tech: [
    { q: 'Do I need a laptop?', a: 'For the workshops, yes. Talks need nothing.' },
    { q: 'Is there Wi-Fi?', a: 'Yes, details are printed on your badge.' },
  ],
  comedy: [{ q: 'Is the show in Urdu or English?', a: 'Mostly Urdu with some English.' }],
  nightlife: [{ q: 'Is ID checked?', a: 'Yes. Bring your CNIC; entry is 18+ only.' }],
}

const DRESS: Partial<Record<Category, string>> = {
  theatre: 'Smart casual',
  nightlife: 'Party wear; no shorts or slippers',
  campus: 'Student card required',
}

const SPONSORS: Partial<Record<Category, string[]>> = {
  cricket: ['Rapid Cola', 'Indus Telecom', 'Crescent Bank'],
  football: ['Rapid Cola', 'Sportify'],
  concert: ['Indus Telecom', 'Sonic Audio'],
  festival: ['Chai Wala Co.', 'Crescent Bank'],
  tech: ['CloudNest', 'Indus Telecom', 'CodeCamp PK'],
  food: ['Chai Wala Co.', 'Fresh Mart'],
}

const SAME_CATEGORY: Partial<Record<Category, string[]>> = {
  cricket: ['qalandars-kings', 'pak-eng-odi', 'united-zalmi', 'womens-t20', 't20-final'],
  football: ['lahore-derby', 'karachi-cup'],
  concert: ['atif-aslam', 'coke-studio', 'hasan-raheem', 'strings-farewell', 'jazz-lawn'],
  festival: ['music-meet', 'sufi-night', 'basant', 'nye-port-grand', 'mehndi-mela'],
  food: ['margalla-food', 'karachi-eat', 'coffee-festival', 'burns-road'],
  theatre: ['mughal-e-azam', 'puppet-theatre', 'tamasha', 'swan-lake', 'anarkali'],
  tech: ['devfest', 'hackathon', 'founders-mixer'],
  art: ['biennale', 'photo-week', 'truck-art'],
  nightlife: ['neon-bazaar', 'sunset-sessions', 'bass-week', 'warehouse-47'],
}

/** Event pages, tags and policies for a seed event. Dates are ISO strings. */
export function seedEventDetails(
  e: { id: number; slug: string; title: string; category: Category },
  startsAt: string,
  endsAt: string,
  saleStart: string,
  saleEnd: string,
): EventDetails {
  const c = e.category
  const start = new Date(startsAt).getTime()
  const end = new Date(endsAt).getTime()
  const hours = (end - start) / H
  let lineup = LINEUP[c] ?? []
  if (c === 'cricket' || c === 'football') {
    const teams = e.title.split(/ vs /i)
    lineup =
      teams.length === 2
        ? teams.map((t) => ({ name: t.split(',')[0].trim(), role: 'Team', headliner: true }))
        : []
  } else if (c === 'concert')
    lineup = [{ name: e.title, role: 'Headline set', headliner: true }, ...lineup]

  // Multi-day events: one pass, one entry per day.
  const sessions: EventDetails['sessions'] = []
  if (hours >= 24) {
    const n = Math.ceil(hours / 24)
    const len = (hours - 24 * (n - 1)) * H
    for (let i = 0; i < n; i++)
      sessions.push({
        label: `Day ${i + 1}`,
        startsAt: new Date(start + i * 24 * H).toISOString(),
        endsAt: new Date(start + i * 24 * H + len).toISOString(),
      })
  }

  const doors = DOORS[c] ?? 0.5
  const saleA = new Date(saleStart).getTime()
  const saleB = new Date(saleEnd).getTime()
  const early =
    e.id % 4 === 0 && saleB > Date.now() + 5 * 86_400_000
      ? {
          endsAt: new Date(Math.max(saleA + 86_400_000, Date.now() + 4 * 86_400_000)).toISOString(),
          pct: 15,
        }
      : null
  const others = (SAME_CATEGORY[c] ?? []).filter((s) => s !== e.slug).slice(0, 3)

  return {
    ...emptyDetails(),
    eventType: TYPE[c],
    ageLimit: AGE[c] ?? 'ALL',
    languages: c === 'tech' || c === 'talk' ? ['English'] : ['Urdu', 'English'],
    tags: [c, ...(e.title.match(/PSL|Final|Live|Night|Festival|Weekend/gi) ?? [])]
      .map((t) => t.toLowerCase())
      .filter((t, i, a) => a.indexOf(t) === i)
      .slice(0, 5),
    doorsAt: new Date(start - doors * H).toISOString(),
    lineup,
    sessions,
    refundPolicy: POLICY[c],
    feeMode: e.id % 3 === 0 ? 'ABSORB' : 'PASS',
    earlyBird: early,
    faqs: FAQ[c] ?? [
      { q: 'Is there parking?', a: 'Yes, limited parking at the venue.' },
      { q: 'Can I get a refund?', a: 'See the refund policy above.' },
    ],
    dressCode: DRESS[c] ?? '',
    allowed:
      c === 'cricket' || c === 'football'
        ? 'Flags, sealed water (500 ml), small bags, phones and power banks.'
        : 'Phones, small bags, sealed water.',
    prohibited:
      c === 'cricket' || c === 'football'
        ? 'Fireworks, glass bottles, selfie sticks, large umbrellas, outside food.'
        : 'Professional cameras, outside food, glass bottles.',
    parking: 'On-site parking opens with the gates. Ride-hail drop-off at the main gate.',
    accessibility:
      'Wheelchair spaces and companion seats are available; pick seats marked ♿ on the map or contact us.',
    contactEmail: `hello+${e.id}@frontrow.test`,
    contactPhone: '03001234567',
    sponsors: (SPONSORS[c] ?? []).map((name) => ({ name })),
    gallery: others.map((s) => `/images/events/${s}.jpg`),
    videoUrl: '',
    onlineUrl: c === 'talk' || c === 'tech' ? 'https://live.frontrow.test/' + e.slug : '',
    terms:
      'Tickets are for personal use and may not be resold above face value. The organizer may refuse entry for unsafe behaviour.',
  }
}

const PERKS: Partial<Record<TierKey, string>> = {
  vip: 'Lounge access, free parking, welcome drink',
  premium: 'Padded seats, close to the action',
  ga: 'Standing, closest to the stage',
}

/** Tier extras: perks, and a cap on VIP for every third event (80% of the VIP zones). */
export function tierExtras(eventId: number, tierKey: TierKey, layout: VenueLayout): TierExtras {
  const capacity = layout.zones
    .filter((z) => z.tier === tierKey)
    .reduce((n, z) => n + z.capacity, 0)
  return {
    cap:
      tierKey === 'vip' && eventId % 3 === 0 && capacity > 20 ? Math.round(capacity * 0.8) : null,
    perks: PERKS[tierKey] ?? '',
    visibility: 'PUBLIC',
  }
}

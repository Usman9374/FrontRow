// Seed data for the in-memory mock. Demo accounts only: these are not real people.
// The original @frontrow.test accounts share DEMO_PASSWORD (the backend verify script uses
// them); the @gmail.com accounts use EASY_PASSWORD so they are quick to type in a demo.

import type { Category, Event, Role, Tier, VenueInfo } from '@/api/schemas'
import { DEFAULT_PARAMS, generateLayout, layoutStats } from '@/features/venue/generators'
import type { VenueLayout } from '@/features/venue/types'

import { DEMO_PASSWORD, EASY_PASSWORD } from './demo'
import { EVENT_OWNER, seedEventDetails, tierExtras, VENUE_INFO } from './seedDetails'
export { DEMO_PASSWORD, EASY_PASSWORD }

export interface DbUser {
  id: number
  fullName: string
  email: string
  password: string // mock only: the real backend stores a bcrypt/argon2 hash
  role: Role
  status: 'ACTIVE' | 'DISABLED'
}

const user = (
  id: number,
  fullName: string,
  email: string,
  role: Role,
  password = EASY_PASSWORD,
  status: DbUser['status'] = 'ACTIVE',
): DbUser => ({ id, fullName, email, password, role, status })

export const seedUsers: DbUser[] = [
  user(1, 'Ayesha Khan', 'customer@frontrow.test', 'CUSTOMER', DEMO_PASSWORD),
  user(2, 'Bilal Ahmed', 'organizer@frontrow.test', 'ORGANIZER', DEMO_PASSWORD),
  user(3, 'Sana Malik', 'staff@frontrow.test', 'STAFF', DEMO_PASSWORD),
  user(4, 'Hamza Raza', 'admin@frontrow.test', 'ADMIN', DEMO_PASSWORD),
  user(5, 'Disabled Demo', 'disabled@frontrow.test', 'CUSTOMER', DEMO_PASSWORD, 'DISABLED'),
  user(6, 'Muhammad Usman', 'usman@gmail.com', 'CUSTOMER'),
  user(7, 'Zara Hussain', 'organizer@gmail.com', 'ORGANIZER'),
  user(8, 'Ahmed Siddiqui', 'staff@gmail.com', 'STAFF'),
  user(9, 'Fatima Noor', 'admin@gmail.com', 'ADMIN'),
  user(10, 'Hira Aslam', 'hira@gmail.com', 'CUSTOMER'),
  user(11, 'Ali Raza', 'ali@gmail.com', 'CUSTOMER'),
  user(12, 'Mahnoor Sheikh', 'mahnoor@gmail.com', 'CUSTOMER'),
  user(13, 'Zain Qureshi', 'zain@gmail.com', 'CUSTOMER'),
  user(14, 'Sara Javed', 'sara@gmail.com', 'CUSTOMER'),
  // More hosts, one of each kind, so the studio and the public organizer pages have variety.
  user(15, 'Danish Mirza', 'venue@gmail.com', 'ORGANIZER'),
  user(16, 'Saad Anwar', 'sports@gmail.com', 'ORGANIZER'),
  user(17, 'Maham Zaidi', 'theatre@gmail.com', 'ORGANIZER'),
  user(18, 'Hassan Tariq', 'campus@gmail.com', 'ORGANIZER'),
  user(19, 'Rabia Khalid', 'comedy@gmail.com', 'ORGANIZER'),
  user(20, 'Owais Farooq', 'tech@gmail.com', 'ORGANIZER'),
]

/** What each organizer account trades as. Shown on event pages. */
export const ORGANIZER_BRAND: Record<number, string> = {
  2: 'FrontRow Live',
  7: 'Zara Hussain Productions',
  15: 'Liberty Arena Group',
  16: 'Two Rivers Sports League',
  17: 'Curtain Call Theatre Co.',
  18: 'Campus Collective',
  19: 'Laugh Lane Comedy',
  20: 'DevSummit PK',
}

export interface DbVenue {
  id: number
  name: string
  kind: Event['venueKind']
  city: string
  capacity: number
  info?: VenueInfo
  /** The organizer who built and runs it (custom venues); seed venues may have one too. */
  ownerId?: number
}

const venueDefs: Omit<DbVenue, 'capacity'>[] = [
  { id: 1, name: 'Gaddafi Stadium', kind: 'stadium', city: 'Lahore' },
  { id: 2, name: 'Expo Arena', kind: 'arena', city: 'Karachi' },
  { id: 3, name: 'Alhamra Hall I', kind: 'theatre', city: 'Lahore' },
  { id: 4, name: 'Lake View Grounds', kind: 'ground', city: 'Islamabad' },
  { id: 5, name: 'Main Auditorium, University Campus', kind: 'hall', city: 'Rawalpindi' },
  { id: 6, name: 'Arts Council Auditorium', kind: 'theatre', city: 'Karachi' },
  { id: 7, name: 'Port Grand Waterfront', kind: 'ground', city: 'Karachi' },
  { id: 8, name: 'Arfa Tower Hall', kind: 'hall', city: 'Lahore' },
  { id: 9, name: 'Jinnah Convention Centre', kind: 'hall', city: 'Islamabad' },
  { id: 10, name: 'Liberty Arena', kind: 'arena', city: 'Lahore' },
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
  info: VENUE_INFO[v.id],
  ownerId: v.id === 2 || v.id === 10 ? 15 : undefined,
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

/** Scale a venue's tier prices (cheap workshops, pricey galas). 0 makes the event free. */
const priced = (kind: DbVenue['kind'], factor: number): Tier[] =>
  tierSets[kind].map((t) => ({
    ...t,
    name: factor === 0 ? `${t.name} · Free` : t.name,
    price: Math.round((t.price * factor) / 10000) * 10000,
  }))

interface EventSeed {
  /** Photo file in /public/images/events (and /thumbs). Unique per event. */
  slug: string
  title: string
  subtitle: string
  category: Category
  venueId: number
  daysAhead: number
  hour: number
  soldPct: number
  organizerId: number
  description: string
  /** Multiplies the venue's standard tier prices; 0 = free entry. */
  price?: number
  featured?: boolean
  /** Hours the event runs. */
  hours?: number
}

const L = 2 // FrontRow Live (organizer@frontrow.test)
const Z = 7 // Zara Hussain Productions (organizer@gmail.com)

const eventSeeds: EventSeed[] = [
  // ── Cricket ──
  {
    slug: 'qalandars-kings',
    title: 'Lahore Qalandars vs Karachi Kings',
    subtitle: 'PSL Eliminator under lights',
    category: 'cricket',
    venueId: 1,
    daysAhead: 6,
    hour: 19,
    soldPct: 0.82,
    organizerId: L,
    featured: true,
    description:
      'The oldest rivalry in the league, now with a final spot on the line. Gates open at 5 pm, the toss is at 6:30, and the floodlight show runs at the innings break.',
  },
  {
    slug: 'pak-eng-odi',
    title: 'Pakistan vs England, 2nd ODI',
    subtitle: 'Day-night international',
    category: 'cricket',
    venueId: 1,
    daysAhead: 17,
    hour: 14,
    soldPct: 0.64,
    organizerId: L,
    description:
      'Fifty overs a side with the series level. The first innings starts in afternoon sun and the chase finishes under lights. Family enclosures sit on the shaded side.',
  },
  {
    slug: 'united-zalmi',
    title: 'Islamabad United vs Peshawar Zalmi',
    subtitle: 'PSL league match',
    category: 'cricket',
    venueId: 1,
    daysAhead: 28,
    hour: 19,
    soldPct: 0.41,
    organizerId: L,
    description:
      'Two of the most successful sides in PSL history meet in a must-win league game. Expect a loud Zalmi section in the east stand.',
  },
  {
    slug: 'womens-t20',
    title: 'Pakistan Women vs South Africa Women',
    subtitle: 'T20I series opener',
    category: 'cricket',
    venueId: 1,
    daysAhead: 3,
    hour: 15,
    soldPct: 0.33,
    organizerId: L,
    price: 0.4,
    description:
      'The first of three T20Is. Tickets are priced low to fill the stands, and every ticket holder under 16 gets a free team cap at gate 2.',
  },
  {
    slug: 't20-final',
    title: 'National T20 Cup Final',
    subtitle: 'Domestic championship decider',
    category: 'cricket',
    venueId: 1,
    daysAhead: 45,
    hour: 18,
    soldPct: 0.22,
    organizerId: L,
    description:
      'The best regional sides of the season play for the trophy. Many of next year’s PSL picks are made off the back of this match.',
  },
  // ── Football and other sports ──
  {
    slug: 'lahore-derby',
    title: 'Lahore Derby: Wapda vs Sui Southern',
    subtitle: 'Pakistan Premier League football',
    category: 'football',
    venueId: 1,
    daysAhead: 38,
    hour: 20,
    soldPct: 0.15,
    organizerId: L,
    price: 0.5,
    description:
      'Top of the table meets second. Ninety minutes, a packed home end and a half-time penalty challenge for fans.',
  },
  {
    slug: 'karachi-cup',
    title: 'Lahore Football Cup Final',
    subtitle: 'Club knockout decider',
    category: 'football',
    venueId: 1,
    daysAhead: 12,
    hour: 20,
    soldPct: 0.48,
    organizerId: L,
    price: 0.4,
    description:
      'Eight weeks of knockout football come down to one night. Extra time and penalties if needed, and the trophy is lifted on the pitch.',
  },
  {
    slug: 'basketball-finals',
    title: 'Pakistan Basketball League Finals',
    subtitle: 'Game 1 of the best-of-three',
    category: 'sports',
    venueId: 10,
    daysAhead: 9,
    hour: 19,
    soldPct: 0.56,
    organizerId: L,
    price: 0.3,
    description:
      'Lahore Lions host Karachi Tigers in game one. Courtside seats put you two metres from the bench, and the half-time dunk contest is open to fans.',
  },
  {
    slug: 'lahore-marathon',
    title: 'Margalla Run 2027',
    subtitle: '5K, 10K and half marathon',
    category: 'sports',
    venueId: 4,
    daysAhead: 21,
    hour: 6,
    soldPct: 0.61,
    organizerId: Z,
    price: 0.2,
    hours: 5,
    description:
      'A sunrise run along the foot of the Margalla Hills. Every entry includes a timing chip, a finisher medal and breakfast at the lake.',
  },
  // ── Concerts ──
  {
    slug: 'atif-aslam',
    title: 'Atif Aslam Live',
    subtitle: 'The Homecoming Tour',
    category: 'concert',
    venueId: 2,
    daysAhead: 9,
    hour: 20,
    soldPct: 0.91,
    organizerId: L,
    featured: true,
    description:
      'Two hours of the hits, from the early albums to the latest soundtracks, with a full live band. The floor pit opens at 6 pm; seated tiers open at 7.',
  },
  {
    slug: 'coke-studio',
    title: 'Coke Studio Live',
    subtitle: 'Season showcase with the house band',
    category: 'concert',
    venueId: 2,
    daysAhead: 23,
    hour: 20,
    soldPct: 0.58,
    organizerId: L,
    featured: true,
    description:
      'This season’s collaborations performed live for the first time, with the full house band, string section and guest vocalists.',
  },
  {
    slug: 'hasan-raheem',
    title: 'Hasan Raheem & Friends',
    subtitle: 'An evening of new Pakistani pop',
    category: 'concert',
    venueId: 10,
    daysAhead: 33,
    hour: 21,
    soldPct: 0.37,
    organizerId: L,
    description:
      'Laid-back pop with a few surprise guests from the indie scene. Floor tickets are standing; the bowl is seated.',
  },
  {
    slug: 'strings-farewell',
    title: 'Strings: The Farewell Show',
    subtitle: 'Thirty years in one night',
    category: 'concert',
    venueId: 2,
    daysAhead: 52,
    hour: 20,
    soldPct: 0.12,
    organizerId: L,
    description:
      'The band that soundtracked a generation plays one last arena show, covering every album in a three-hour set.',
  },
  {
    slug: 'film-scores',
    title: 'Karachi Symphony: Film Scores Live',
    subtitle: 'A 60-piece orchestra plays the movies',
    category: 'concert',
    venueId: 6,
    daysAhead: 15,
    hour: 19,
    soldPct: 0.69,
    organizerId: Z,
    description:
      'From classic Lollywood themes to modern blockbuster scores, played by a full orchestra with the scenes projected above the stage.',
  },
  {
    slug: 'jazz-lawn',
    title: 'Jazz on the Lawn',
    subtitle: 'Sunday afternoon quartet sessions',
    category: 'concert',
    venueId: 4,
    daysAhead: 2,
    hour: 16,
    soldPct: 0.44,
    organizerId: Z,
    price: 0.3,
    description:
      'Bring a blanket. Two quartets play standards and new compositions by the lake, with coffee and cake stalls all afternoon.',
  },
  // ── Nightlife ──
  {
    slug: 'neon-bazaar',
    title: 'Neon Bazaar: Techno All Night',
    subtitle: 'Six DJs, one warehouse, sunrise finish',
    category: 'nightlife',
    venueId: 10,
    daysAhead: 4,
    hour: 22,
    soldPct: 0.76,
    organizerId: L,
    price: 0.25,
    hours: 7,
    featured: true,
    description:
      'Hard-hitting techno from Lahore’s best selectors and two guests from Dubai. 18+, ID checked at the door, no re-entry after 1 am.',
  },
  {
    slug: 'sunset-sessions',
    title: 'Sunset Sessions Rooftop',
    subtitle: 'Deep house as the sun goes down',
    category: 'nightlife',
    venueId: 7,
    daysAhead: 5,
    hour: 17,
    soldPct: 0.52,
    organizerId: L,
    price: 0.35,
    hours: 6,
    description:
      'A rooftop set facing the harbour, starting at golden hour. Mocktail bar, food trucks downstairs and a dress code of “smart summer”.',
  },
  {
    slug: 'bass-week',
    title: 'Karachi Bass Week: Opening Night',
    subtitle: 'Drum & bass and dubstep',
    category: 'nightlife',
    venueId: 2,
    daysAhead: 18,
    hour: 22,
    soldPct: 0.29,
    organizerId: L,
    price: 0.3,
    hours: 6,
    description:
      'The opening party of a week of low-end music across the city, with a custom sound system brought in for the night.',
  },
  {
    slug: 'warehouse-47',
    title: 'Warehouse 47: House Music Night',
    subtitle: 'Classic house, all vinyl',
    category: 'nightlife',
    venueId: 8,
    daysAhead: 11,
    hour: 21,
    soldPct: 0.63,
    organizerId: L,
    price: 0.8,
    hours: 5,
    description:
      'Three resident DJs, only vinyl, only house. Small room, big sound, limited tickets.',
  },
  // ── Festivals and culture ──
  {
    slug: 'music-meet',
    title: 'Lahore Music Meet',
    subtitle: 'Two stages, one weekend',
    category: 'festival',
    venueId: 4,
    daysAhead: 14,
    hour: 16,
    soldPct: 0.52,
    organizerId: Z,
    featured: true,
    hours: 8,
    description:
      'Thirty acts across two stages, from folk and rock to hip-hop, with talks, record stalls and a food court in between.',
  },
  {
    slug: 'sufi-night',
    title: 'Sufi Night at the Lake',
    subtitle: 'Qawwali under the stars',
    category: 'festival',
    venueId: 4,
    daysAhead: 40,
    hour: 20,
    soldPct: 0.18,
    organizerId: Z,
    hours: 52,
    description:
      'An open-air night of qawwali and sufi kalaam by the water. Seating is on the lawn, with chai served through the night.',
  },
  {
    slug: 'basant',
    title: 'Jashn-e-Baharan Kite Festival',
    subtitle: 'Spring kites, music and food',
    category: 'festival',
    venueId: 7,
    daysAhead: 26,
    hour: 11,
    soldPct: 0.35,
    organizerId: Z,
    price: 0.2,
    hours: 9,
    description:
      'A spring day of kite flying on the waterfront with safe, glass-free string, a dhol stage and street food. Kites are included with every ticket.',
  },
  {
    slug: 'nye-port-grand',
    title: 'New Year’s Eve at Port Grand',
    subtitle: 'Countdown, live band, fireworks',
    category: 'festival',
    venueId: 7,
    daysAhead: 15,
    hour: 21,
    soldPct: 0.71,
    organizerId: L,
    featured: true,
    hours: 4,
    description:
      'See in the new year on the harbour. A live band from 9, a DJ from 11 and fireworks over the water at midnight.',
  },
  {
    slug: 'mehndi-mela',
    title: 'Mehndi Mela',
    subtitle: 'Henna, music and crafts',
    category: 'festival',
    venueId: 8,
    daysAhead: 7,
    hour: 15,
    soldPct: 0.4,
    organizerId: Z,
    price: 0.3,
    hours: 6,
    description:
      'A daytime fair of henna artists, dholki singers, bangle stalls and handmade crafts. Every ticket includes one henna design.',
  },
  // ── Food ──
  {
    slug: 'margalla-food',
    title: 'Margalla Food & Music Festival',
    subtitle: 'Street food, live sets, fireworks',
    category: 'food',
    venueId: 4,
    daysAhead: 20,
    hour: 15,
    soldPct: 0.35,
    organizerId: Z,
    hours: 8,
    description:
      'Sixty food stalls from across the country, two music stages and a fireworks finale at 10 pm.',
  },
  {
    slug: 'karachi-eat',
    title: 'Karachi Eat 2027',
    subtitle: 'The city’s biggest food weekend',
    category: 'food',
    venueId: 7,
    daysAhead: 30,
    hour: 14,
    soldPct: 0.3,
    organizerId: Z,
    price: 0.15,
    hours: 9,
    description:
      'Burns Road classics next to new kitchens, chef demos every hour and a dessert tent that closes when the kulfi runs out.',
  },
  {
    slug: 'coffee-festival',
    title: 'Lahore Coffee Festival',
    subtitle: 'Roasters, baristas and latte art',
    category: 'food',
    venueId: 8,
    daysAhead: 1,
    hour: 11,
    soldPct: 0.47,
    organizerId: Z,
    price: 0.3,
    hours: 7,
    description:
      'Twenty local roasters, a latte art throwdown and brewing classes. Your ticket includes a tasting cup and five tokens.',
  },
  {
    slug: 'burns-road',
    title: 'Burns Road Night Market',
    subtitle: 'Late-night food crawl',
    category: 'food',
    venueId: 7,
    daysAhead: 8,
    hour: 19,
    soldPct: 0.55,
    organizerId: Z,
    price: 0.1,
    hours: 5,
    description:
      'Nihari, bun kebabs, rabri and more, recreated by the original stalls on the waterfront. Tokens are sold at the gate.',
  },
  {
    slug: 'chefs-table',
    title: 'Chef’s Table: Desi Fusion',
    subtitle: 'Live cooking demo and tasting',
    category: 'food',
    venueId: 9,
    daysAhead: 24,
    hour: 18,
    soldPct: 0.66,
    organizerId: Z,
    price: 2,
    hours: 3,
    description:
      'Three chefs cook a seven-course tasting menu live on stage while explaining every dish. Seats in the front rows get every course.',
  },
  // ── Theatre ──
  {
    slug: 'mughal-e-azam',
    title: 'Mughal-e-Azam: The Musical',
    subtitle: 'Broadway-style revival',
    category: 'theatre',
    venueId: 3,
    daysAhead: 4,
    hour: 19,
    soldPct: 0.88,
    organizerId: Z,
    featured: true,
    description:
      'The classic love story told with live singers, Kathak dancers and hand-made costumes. Runs 2 hours 40 minutes with one interval.',
  },
  {
    slug: 'puppet-theatre',
    title: 'Rafi Peer Puppet Theatre',
    subtitle: 'A family matinee',
    category: 'theatre',
    venueId: 3,
    daysAhead: 12,
    hour: 15,
    soldPct: 0.47,
    organizerId: Z,
    price: 0.4,
    description:
      'Hand-carved string puppets act out folk tales with live music. Made for children aged 4 and up, about 70 minutes long.',
  },
  {
    slug: 'tamasha',
    title: 'Tamasha: A New Urdu Play',
    subtitle: 'Premiere season',
    category: 'theatre',
    venueId: 6,
    daysAhead: 26,
    hour: 20,
    soldPct: 0.29,
    organizerId: Z,
    description:
      'A sharp, funny play about three generations under one roof in old Karachi, from one of the city’s youngest writers.',
  },
  {
    slug: 'swan-lake',
    title: 'Swan Lake',
    subtitle: 'National Ballet company, full production',
    category: 'theatre',
    venueId: 6,
    daysAhead: 35,
    hour: 19,
    soldPct: 0.42,
    organizerId: Z,
    price: 1.5,
    description:
      'Tchaikovsky’s ballet in four acts with a live chamber orchestra. Recommended for ages 8 and up.',
  },
  {
    slug: 'anarkali',
    title: 'Anarkali: A Dance Drama',
    subtitle: 'Kathak meets contemporary',
    category: 'theatre',
    venueId: 3,
    daysAhead: 19,
    hour: 20,
    soldPct: 0.51,
    organizerId: Z,
    description:
      'The legend of Anarkali told only through movement and music, performed by a company of fourteen dancers.',
  },
  // ── Comedy ──
  {
    slug: 'standup-saturday',
    title: 'Stand-up Saturday',
    subtitle: 'Six comics, one mic',
    category: 'comedy',
    venueId: 5,
    daysAhead: 3,
    hour: 21,
    soldPct: 0.73,
    organizerId: L,
    description:
      'Six of the funniest comics in the twin cities, ten minutes each, in Urdu and English. Front rows may be talked to.',
  },
  {
    slug: 'funny-exams',
    title: 'The Funny Side of Exams',
    subtitle: 'Campus comedy special',
    category: 'comedy',
    venueId: 5,
    daysAhead: 19,
    hour: 19,
    soldPct: 0.44,
    organizerId: L,
    price: 0.5,
    description:
      'Student comics on viva panic, group projects and the 3 am library. Student ID gets you the standing tier.',
  },
  {
    slug: 'improv-night',
    title: 'Laugh Lines: Improv Night',
    subtitle: 'Made up on the spot, from your prompts',
    category: 'comedy',
    venueId: 8,
    daysAhead: 6,
    hour: 20,
    soldPct: 0.59,
    organizerId: L,
    description:
      'An improv troupe builds every scene from suggestions shouted by the audience. No two shows are the same.',
  },
  // ── Talks and tech ──
  {
    slug: 'databases-scale',
    title: 'Databases at Scale',
    subtitle: 'Guest lecture: Oracle RAC in production',
    category: 'talk',
    venueId: 5,
    daysAhead: 8,
    hour: 11,
    soldPct: 0.6,
    organizerId: L,
    price: 0,
    hours: 2,
    description:
      'A senior DBA walks through running Oracle RAC for a national bank: failover drills, patching without downtime and the incidents that taught them most.',
  },
  {
    slug: 'founders-fireside',
    title: 'Founders Fireside',
    subtitle: 'Building a startup in Pakistan',
    category: 'talk',
    venueId: 9,
    daysAhead: 30,
    hour: 17,
    soldPct: 0.25,
    organizerId: L,
    hours: 2,
    description:
      'Three founders on raising money, hiring their first ten people and what they would do differently. Q&A and networking after.',
  },
  {
    slug: 'ai-everyone',
    title: 'AI for Everyone',
    subtitle: 'A beginner-friendly evening talk',
    category: 'talk',
    venueId: 5,
    daysAhead: 48,
    hour: 18,
    soldPct: 0.1,
    organizerId: L,
    price: 0,
    hours: 2,
    description:
      'What large language models can and cannot do, explained without maths. Open to everyone; bring your questions.',
  },
  {
    slug: 'devfest',
    title: 'DevFest Lahore 2027',
    subtitle: 'A full day of developer talks',
    category: 'tech',
    venueId: 8,
    daysAhead: 16,
    hour: 9,
    soldPct: 0.67,
    organizerId: Z,
    price: 0.5,
    hours: 9,
    featured: true,
    description:
      'Twenty talks across web, mobile, cloud and AI, plus code labs and a job fair. Lunch and the after-party are included.',
  },
  {
    slug: 'hackathon',
    title: 'Build Weekend Hackathon',
    subtitle: '36 hours, Rs 1 million in prizes',
    category: 'tech',
    venueId: 9,
    daysAhead: 37,
    hour: 10,
    soldPct: 0.38,
    organizerId: Z,
    price: 0,
    hours: 36,
    description:
      'Teams of up to four build anything that helps a Pakistani city. Mentors on site all weekend, meals and a nap room included.',
  },
  {
    slug: 'founders-mixer',
    title: 'Startup Grind: Founders Mixer',
    subtitle: 'Meet founders, investors and operators',
    category: 'tech',
    venueId: 9,
    daysAhead: 10,
    hour: 19,
    soldPct: 0.5,
    organizerId: Z,
    price: 0.6,
    hours: 3,
    description:
      'A relaxed evening for people building companies. Short pitches at 8 pm, then open networking over chai.',
  },
  // ── Art ──
  {
    slug: 'biennale',
    title: 'Lahore Biennale: Preview Night',
    subtitle: 'First look at the new commissions',
    category: 'art',
    venueId: 8,
    daysAhead: 13,
    hour: 18,
    soldPct: 0.45,
    organizerId: Z,
    price: 0.6,
    hours: 4,
    description:
      'Walk the new commissions before they open to the public, with the artists on hand to talk about their work.',
  },
  {
    slug: 'photo-week',
    title: 'Karachi Photo Week',
    subtitle: 'Street, portrait and documentary',
    category: 'art',
    venueId: 6,
    daysAhead: 22,
    hour: 12,
    soldPct: 0.27,
    organizerId: Z,
    price: 0.2,
    hours: 8,
    description:
      'Two hundred prints from forty photographers, portfolio reviews and a night walk through Saddar with a working photojournalist.',
  },
  {
    slug: 'truck-art',
    title: 'Truck Art: A Retrospective',
    subtitle: 'Fifty years of painted roads',
    category: 'art',
    venueId: 3,
    daysAhead: 29,
    hour: 11,
    soldPct: 0.2,
    organizerId: Z,
    price: 0.2,
    hours: 7,
    description:
      'Panels, sketches and a full truck door from the masters of Pakistani truck art, with live painting every afternoon.',
  },
  // ── Workshops ──
  {
    slug: 'pottery',
    title: 'Pottery Weekend Workshop',
    subtitle: 'Wheel throwing for beginners',
    category: 'workshop',
    venueId: 8,
    daysAhead: 2,
    hour: 10,
    soldPct: 0.7,
    organizerId: Z,
    price: 2.5,
    hours: 4,
    description:
      'Learn to centre, throw and trim your first bowl on the wheel. Clay, glaze and firing are included; pieces are ready to collect in two weeks.',
  },
  {
    slug: 'product-design',
    title: 'Intro to Product Design',
    subtitle: 'A hands-on one-day bootcamp',
    category: 'workshop',
    venueId: 9,
    daysAhead: 27,
    hour: 10,
    soldPct: 0.53,
    organizerId: Z,
    price: 3,
    hours: 7,
    description:
      'From problem to clickable prototype in a day: interviews, sketching, wireframes and a crit with working designers.',
  },
  {
    slug: 'calligraphy',
    title: 'Urdu Calligraphy Masterclass',
    subtitle: 'Nastaliq with a qalam',
    category: 'workshop',
    venueId: 3,
    daysAhead: 34,
    hour: 11,
    soldPct: 0.34,
    organizerId: Z,
    price: 1.8,
    hours: 3,
    description:
      'A master calligrapher teaches the basic strokes of Nastaliq. Ink, paper and a bamboo qalam to take home are included.',
  },
  // ── Campus ──
  {
    slug: 'spring-fest',
    title: 'FAST Spring Fest',
    subtitle: 'Bands, food stalls and a fun fair',
    category: 'campus',
    venueId: 5,
    daysAhead: 11,
    hour: 14,
    soldPct: 0.62,
    organizerId: L,
    price: 0.3,
    hours: 8,
    description:
      'The biggest student festival of the year: battle of the bands, food stalls run by every society and a concert to close the night.',
  },
  {
    slug: 'debate-final',
    title: 'Inter-University Debate Final',
    subtitle: 'Eight universities, one motion',
    category: 'campus',
    venueId: 5,
    daysAhead: 25,
    hour: 16,
    soldPct: 0.31,
    organizerId: L,
    price: 0,
    hours: 3,
    description:
      'The two best teams of the season argue the motion “This house would ban homework”. Free entry; seats go first come, first served.',
  },
  {
    slug: 'convocation',
    title: 'Convocation Night Concert',
    subtitle: 'For the class of 2027 and their families',
    category: 'campus',
    venueId: 9,
    daysAhead: 55,
    hour: 19,
    soldPct: 0.2,
    organizerId: L,
    price: 0.6,
    hours: 3,
    description:
      'An evening concert celebrating this year’s graduates, with the university band, alumni performers and a photo booth.',
  },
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
function seedDetails(s: EventSeed, start: string) {
  const t = new Date(start).getTime()
  const now = Date.now()
  // Sales opened 90 days before the event, and at least 75 days ago, so every event has
  // enough history for the dashboard's "vs previous period" comparisons.
  const saleStart = Math.min(t - 90 * DAY_MS, now - 75 * DAY_MS)
  return {
    description: s.description,
    endsAt: new Date(t + (s.hours ?? 3) * 3_600_000).toISOString(),
    saleStart: new Date(saleStart).toISOString(),
    saleEnd: new Date(t - 30 * 60_000).toISOString(),
    maxPerOrder: 6,
    posterUrl: `/images/events/${s.slug}.jpg`,
    rejectReason: null,
    createdAt: new Date(saleStart - 3 * DAY_MS).toISOString(),
  }
}

/** Events that already happened: not listed, but their pages, tickets and reviews stay. */
const pastSeeds: EventSeed[] = [
  {
    slug: 'multan-quetta',
    title: 'Multan Sultans vs Quetta Gladiators',
    subtitle: 'PSL league match',
    category: 'cricket',
    venueId: 1,
    daysAhead: -9,
    hour: 19,
    soldPct: 0.93,
    organizerId: L,
    description:
      'A last-over finish in front of a full house. Thanks to everyone who came; reviews from ticket holders are below.',
  },
  {
    slug: 'winter-jazz',
    title: 'Winter Jazz at Alhamra',
    subtitle: 'A night of standards and new sounds',
    category: 'concert',
    venueId: 3,
    daysAhead: -20,
    hour: 20,
    soldPct: 0.97,
    organizerId: Z,
    description:
      'A sold-out night of jazz standards and new work, with a sitar encore nobody will forget.',
  },
]

/** The one cancelled seed event (its tickets were refunded) and the one with sales paused. */
export const CANCELLED_EVENT = 133
export const PAUSED_EVENT = 126

function build(s: EventSeed, id: number, status: DbEvent['status']): DbEvent {
  const venue = seedVenues.find((v) => v.id === s.venueId)!
  const base = s.price === undefined ? tierSets[venue.kind] : priced(venue.kind, s.price)
  const tiers = base.map((t) => ({ ...t, ...tierExtras(id, t.tierKey, venueLayouts[venue.id]) }))
  const prices = tiers.map((t) => t.price)
  const start = startsAt(s.daysAhead, s.hour)
  const organizerId = EVENT_OWNER[id] ?? s.organizerId
  const cancelled = id === CANCELLED_EVENT
  const details = seedDetails(s, start)
  return {
    id,
    organizerId,
    organizerName: ORGANIZER_BRAND[organizerId],
    featured: s.featured ?? false,
    title: s.title,
    subtitle: s.subtitle,
    category: s.category,
    city: venue.city,
    venueId: s.venueId,
    venueName: venue.name,
    venueKind: venue.kind,
    startsAt: start,
    posterHue: (id * 47 + 12) % 360,
    tiers,
    priceFrom: Math.min(...prices),
    priceTo: Math.max(...prices),
    capacity: venue.capacity,
    seatsLeft: Math.round(venue.capacity * (1 - s.soldPct)),
    soldPct: s.soldPct,
    ...details,
    status: cancelled ? 'CANCELLED' : status,
    details: seedEventDetails(
      { id, slug: s.slug, title: s.title, category: s.category },
      start,
      details.endsAt,
      details.saleStart,
      details.saleEnd,
    ),
    venueInfo: venue.info,
    salesPaused: id === PAUSED_EVENT,
    cancelReason: cancelled
      ? 'The lead dancer was injured in rehearsal and the company has postponed the run. Every ticket has been refunded in full.'
      : null,
  } satisfies DbEvent
}

/** Submitted by organizers, waiting in the admin approval queue. */
const pendingSeeds: EventSeed[] = [
  {
    slug: 'hero-concert',
    title: 'Karachi Indie Night',
    subtitle: 'Four bands, one stage',
    category: 'concert',
    venueId: 2,
    daysAhead: 44,
    hour: 20,
    soldPct: 0,
    organizerId: L,
    price: 0.4,
    description: 'Four of Karachi’s best new bands, back to back. Doors at 7.',
  },
  {
    slug: 'hero-cheer',
    title: 'Fan Zone: PSL Opening Night',
    subtitle: 'Big screen, live DJ, food trucks',
    category: 'festival',
    venueId: 7,
    daysAhead: 50,
    hour: 18,
    soldPct: 0,
    organizerId: Z,
    price: 0.2,
    description: 'Watch the PSL opener on a 40-foot screen by the harbour.',
  },
]

export function buildSeedEvents(): DbEvent[] {
  return [
    ...eventSeeds.map((s, i) => build(s, 101 + i, 'PUBLISHED')),
    ...pastSeeds.map((s, i) => build(s, 91 + i, 'COMPLETED')),
    ...pendingSeeds.map((s, i) => build(s, 160 + i, 'PENDING')),
  ]
}

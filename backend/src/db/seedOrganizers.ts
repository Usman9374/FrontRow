// Organizer-side seed data for Oracle, matching the frontend mock (mocks/seedDetails.ts):
// host accounts and profiles, who runs which event, venue details, and each event's
// lineup, policies and FAQs. All names are made up for the demo.

import { emptyDetails, type EventDetails } from '../schemas/organizer.contract.js'

/** [userId, fullName, email, orgName, orgType, city, bio, payout last4 | null] */
export const HOSTS: [number, string, string, string, string, string, string, string | null][] = [
  [2, 'Bilal Ahmed', 'organizer@frontrow.test', 'FrontRow Live', 'PROMOTER', 'Lahore', 'Big nights at big venues: cricket under lights and arena concerts.', '4471'],
  [7, 'Zara Hussain', 'organizer@gmail.com', 'Zara Hussain Productions', 'PROMOTER', 'Islamabad', 'Festivals, food weekends and theatre across the twin cities.', '0932'],
  [15, 'Danish Mirza', 'venue@gmail.com', 'Liberty Arena Group', 'VENUE_OWNER', 'Lahore', 'We run Expo Arena in Karachi and host our own shows there.', '2210'],
  [16, 'Saad Anwar', 'sports@gmail.com', 'Two Rivers Sports League', 'SPORTS', 'Lahore', 'Club cricket and football derbies. Family enclosures at every match.', '6618'],
  [17, 'Maham Zaidi', 'theatre@gmail.com', 'Curtain Call Theatre Co.', 'COMPANY', 'Karachi', 'A repertory company staging classics, puppetry and new Urdu plays.', '7754'],
  [18, 'Hassan Tariq', 'campus@gmail.com', 'Campus Collective', 'SOCIETY', 'Rawalpindi', 'The student events society: talks, comedy and the spring fest.', null],
  [19, 'Rabia Khalid', 'comedy@gmail.com', 'Laugh Lane Comedy', 'ARTIST', 'Lahore', 'Stand-up and improv nights with new comics every month.', '3305'],
  [20, 'Owais Farooq', 'tech@gmail.com', 'DevSummit PK', 'COMPANY', 'Islamabad', 'Talks, hackathons and meetups for developers and founders.', '8890'],
]

/** Who runs which backend seed event (the rest stay with FrontRow Live, user 2). */
export const EVENT_OWNER: Record<number, number> = {
  103: 16, 104: 16, 105: 16,
  106: 15, 107: 15, 108: 15, 109: 15,
  110: 17, 111: 17, 112: 17,
  113: 7, 114: 7, 115: 7, 92: 7,
  116: 19, 117: 19, 121: 19,
  118: 20, 119: 20, 120: 18,
  122: 7,
}

export const PAUSED_EVENT = 114
export const CANCELLED_EVENT = 112

/** Venue details: [address, facilities, gates, transport, owner]. */
export const VENUE_INFO: Record<number, [string, string[], string, string, number | null]> = {
  1: ['Ferozepur Road, Gulberg III, Lahore', ['PARKING', 'WHEELCHAIR', 'PRAYER', 'FOOD', 'ATM', 'FIRST_AID', 'FAMILY'], 'Gates 1–4 (north), 5–8 (south), VIP from the Pavilion side.', 'Metro Bus: Kalma Chowk (10 min walk).', null],
  2: ['Expo Centre, University Road, Karachi', ['PARKING', 'WHEELCHAIR', 'FOOD', 'ATM', 'FIRST_AID', 'CLOAKROOM', 'AC'], 'Hall entrance A for the floor, B for the upper bowl.', 'Green Line: Expo Centre is a 5 minute walk.', 15],
  3: ['The Mall, Lahore', ['PARKING', 'WHEELCHAIR', 'CLOAKROOM', 'AC', 'FIRST_AID'], 'Main foyer; balcony via the side stairs.', 'Orange Line GPO station nearby.', null],
  4: ['Lake View Park, Murree Road, Islamabad', ['PARKING', 'FOOD', 'PRAYER', 'FIRST_AID', 'SMOKING', 'FAMILY'], 'Main gate from Murree Road; VIP lawn from the lake side.', 'Free parking inside the park.', null],
  5: ['University Campus, Rawalpindi', ['WHEELCHAIR', 'PRAYER', 'WIFI', 'AC'], 'Main campus gate; bring a CNIC or student card.', 'Metro: 6th Road station (15 min walk).', null],
}

const TYPE: Record<string, EventDetails['eventType']> = {
  cricket: 'MATCH', football: 'MATCH', concert: 'CONCERT', theatre: 'PLAY', festival: 'FESTIVAL',
  comedy: 'STANDUP', talk: 'CONFERENCE',
}
const POLICY: Record<string, EventDetails['refundPolicy']> = {
  cricket: '48H', football: '48H', concert: '7D', theatre: '48H', festival: '7D', comedy: 'NONE', talk: 'ALWAYS',
}
const FAQS: Record<string, EventDetails['faqs']> = {
  cricket: [
    { q: 'Can I bring food or water?', a: 'Sealed water up to 500 ml. Food is sold inside.' },
    { q: 'What if it rains?', a: 'If no ball is bowled, tickets are refunded in full within 7 days.' },
  ],
  concert: [{ q: 'Can I re-enter?', a: 'No re-entry once your ticket is scanned.' }],
  theatre: [{ q: 'Can latecomers go in?', a: 'Latecomers are seated at the interval.' }],
  festival: [{ q: 'Is it family friendly?', a: 'Yes, with a family area and prayer space on site.' }],
  comedy: [{ q: 'Is the show in Urdu or English?', a: 'Mostly Urdu with some English.' }],
  talk: [{ q: 'Is there Wi-Fi?', a: 'Yes, details are on your badge.' }],
}

export function seedDetails(
  id: number,
  title: string,
  category: string,
  startsAt: Date,
  saleStart: Date,
  saleEnd: Date,
): EventDetails {
  const teams = title.split(/ vs /i)
  const lineup =
    (category === 'cricket' || category === 'football') && teams.length === 2
      ? teams.map((t) => ({ name: t.split(',')[0].trim(), role: 'Team', headliner: true }))
      : category === 'concert'
        ? [
            { name: title, role: 'Headline set', headliner: true },
            { name: 'The Rooftop Ensemble', role: 'Support act', headliner: false },
          ]
        : category === 'comedy'
          ? [
              { name: 'Faraz Haider', role: 'Host', headliner: true },
              { name: 'Mehreen Ali', role: 'Comic', headliner: false },
            ]
          : []
  const doorsHours = category === 'cricket' ? 2 : category === 'football' ? 1.5 : 1
  const early =
    id % 4 === 0 && saleEnd.getTime() > Date.now() + 5 * 86_400_000
      ? {
          endsAt: new Date(Math.max(saleStart.getTime() + 86_400_000, Date.now() + 4 * 86_400_000)).toISOString(),
          pct: 15,
        }
      : null
  return {
    ...emptyDetails(),
    eventType: TYPE[category] ?? 'CONCERT',
    ageLimit: category === 'comedy' ? '16' : category === 'theatre' ? '12' : 'ALL',
    languages: category === 'talk' ? ['English'] : ['Urdu', 'English'],
    tags: [category],
    doorsAt: new Date(startsAt.getTime() - doorsHours * 3_600_000).toISOString(),
    lineup,
    refundPolicy: POLICY[category] ?? '48H',
    feeMode: id % 3 === 0 ? 'ABSORB' : 'PASS',
    earlyBird: early,
    faqs: FAQS[category] ?? [],
    allowed: 'Phones, small bags, sealed water.',
    prohibited: 'Glass bottles, fireworks, outside food.',
    parking: 'On-site parking opens with the gates.',
    accessibility: 'Wheelchair spaces and companion seats are available.',
    contactEmail: `hello+${id}@frontrow.test`,
    contactPhone: '03001234567',
    sponsors: category === 'cricket' ? [{ name: 'Rapid Cola' }, { name: 'Indus Telecom' }] : [],
    terms: 'Tickets may not be resold above face value.',
  }
}

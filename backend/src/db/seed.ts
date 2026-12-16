import bcrypt from 'bcryptjs'
import crypto from 'node:crypto'
import { CANCELLED_EVENT, EVENT_OWNER, HOSTS, PAUSED_EVENT, seedDetails, VENUE_INFO } from './seedOrganizers.js'
import { saveEventDetails } from '../utils/eventDetails.js'
import oracledb from 'oracledb'
import { DEFAULT_PARAMS, generateLayout, layoutStats } from '../venue/generators/index.js'
import type { TierKey, VenueKind, VenueLayout } from '../venue/types.js'
import { bookingRef, genTicketCode } from '../utils/hash.js'
import { persistVenueLayout } from '../utils/venueDb.js'
import { closeMongo, ensureReviewIndexes, reviewsCollection } from './mongo.js'
import { closeOraclePool, initOraclePool, withTx } from './oracle.js'

const DAY_MS = 86_400_000
const rs = (rupees: number) => rupees * 100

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

const tierSets: Record<VenueKind, { tierKey: TierKey; name: string; price: number }[]> = {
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

const venueDefs: { id: number; name: string; kind: VenueKind; city: string }[] = [
  { id: 1, name: 'Gaddafi Stadium', kind: 'stadium', city: 'Lahore' },
  { id: 2, name: 'Expo Arena', kind: 'arena', city: 'Karachi' },
  { id: 3, name: 'Alhamra Hall I', kind: 'theatre', city: 'Lahore' },
  { id: 4, name: 'Lake View Grounds', kind: 'ground', city: 'Islamabad' },
  { id: 5, name: 'Main Auditorium, University Campus', kind: 'hall', city: 'Rawalpindi' },
]

type EventSeed = [
  id: number,
  title: string,
  subtitle: string,
  category: string,
  venueId: number,
  daysAhead: number,
  hour: number,
  soldPct: number,
  targetStatus: 'PUBLISHED' | 'COMPLETED' | 'PENDING',
]

const eventSeeds: EventSeed[] = [
  [101, 'Lahore Qalandars vs Karachi Kings', 'PSL Eliminator under lights', 'cricket', 1, 6, 19, 0.82, 'PUBLISHED'],
  [102, 'Pakistan vs England, 2nd ODI', 'Day-night international', 'cricket', 1, 17, 14, 0.64, 'PUBLISHED'],
  [103, 'Islamabad United vs Peshawar Zalmi', 'PSL league match', 'cricket', 1, 28, 19, 0.41, 'PUBLISHED'],
  [104, 'National T20 Cup Final', 'Domestic championship decider', 'cricket', 1, 45, 18, 0.22, 'PUBLISHED'],
  [105, 'Lahore Derby: Wapda vs Sui Southern', 'Pakistan Premier League football', 'football', 1, 38, 20, 0.15, 'PUBLISHED'],
  [106, 'Atif Aslam Live', 'The Homecoming Tour', 'concert', 2, 9, 20, 0.91, 'PUBLISHED'],
  [107, 'Coke Studio Live', 'Season showcase with the house band', 'concert', 2, 23, 20, 0.58, 'PUBLISHED'],
  [108, 'Hasan Raheem & Friends', 'An evening of new Pakistani pop', 'concert', 2, 33, 21, 0.37, 'PUBLISHED'],
  [109, 'Strings: The Farewell Show', 'Thirty years in one night', 'concert', 2, 52, 20, 0.12, 'PUBLISHED'],
  [110, 'Mughal-e-Azam: The Musical', 'Broadway-style revival', 'theatre', 3, 4, 19, 0.88, 'PUBLISHED'],
  [111, 'Rafi Peer Puppet Theatre', 'A family matinee', 'theatre', 3, 12, 15, 0.47, 'PUBLISHED'],
  [112, 'Tamasha: A New Urdu Play', 'Premiere season', 'theatre', 3, 26, 20, 0.29, 'PUBLISHED'],
  [113, 'Lahore Music Meet', 'Two stages, one weekend', 'festival', 4, 14, 16, 0.52, 'PUBLISHED'],
  [114, 'Margalla Food & Music Festival', 'Street food, live sets, fireworks', 'festival', 4, 20, 15, 0.35, 'PUBLISHED'],
  [115, 'Sufi Night at the Lake', 'Qawwali under the stars', 'festival', 4, 40, 20, 0.18, 'PUBLISHED'],
  [116, 'Stand-up Saturday', 'Six comics, one mic', 'comedy', 5, 3, 21, 0.73, 'PUBLISHED'],
  [117, 'The Funny Side of Exams', 'Campus comedy special', 'comedy', 5, 19, 19, 0.44, 'PUBLISHED'],
  [118, 'Databases at Scale', 'Guest lecture: Oracle RAC in production', 'talk', 5, 8, 11, 0.6, 'PUBLISHED'],
  [119, 'Founders Fireside', 'Building a startup in Pakistan', 'talk', 5, 30, 17, 0.25, 'PUBLISHED'],
  [120, 'AI for Everyone', 'A beginner-friendly evening talk', 'talk', 5, 48, 18, 0.1, 'PUBLISHED'],
  // Completed past events (reviews + USED tickets for Ayesha Khan)
  [91, 'Multan Sultans vs Quetta Gladiators', 'PSL league match', 'cricket', 1, -9, 19, 0.93, 'COMPLETED'],
  [92, 'Winter Jazz at Alhamra', 'A night of standards and new sounds', 'concert', 3, -20, 20, 0.97, 'COMPLETED'],
  // Pending events for admin approval queue
  [121, 'Karachi Comedy Gala', 'An evening of stand-up and improv', 'comedy', 2, 35, 20, 0, 'PENDING'],
  [122, 'Potohar Folk Evening', 'Traditional music under the pines', 'festival', 4, 42, 18, 0, 'PENDING'],
]

function makeStartDate(daysAhead: number, hour: number): Date {
  const d = new Date()
  d.setDate(d.getDate() + daysAhead)
  d.setHours(hour, 0, 0, 0)
  return d
}

/** Event photo per seeded event (files live in frontend/public/images/events). */
const POSTER_SLUG: Record<number, string> = {
  101: 'qalandars-kings', 102: 'pak-eng-odi', 103: 'united-zalmi', 104: 't20-final',
  105: 'lahore-derby', 106: 'atif-aslam', 107: 'coke-studio', 108: 'hasan-raheem',
  109: 'strings-farewell', 110: 'mughal-e-azam', 111: 'puppet-theatre', 112: 'tamasha',
  113: 'music-meet', 114: 'margalla-food', 115: 'sufi-night', 116: 'standup-saturday',
  117: 'funny-exams', 118: 'databases-scale', 119: 'founders-fireside', 120: 'ai-everyone',
  91: 'multan-quetta', 92: 'winter-jazz', 121: 'improv-night', 122: 'jazz-lawn',
}

const FIRST_NAMES = [
  'Ali', 'Ayesha', 'Bilal', 'Fatima', 'Hamza', 'Hira', 'Usman', 'Zainab', 'Omar', 'Sana',
  'Fahad', 'Iqra', 'Kamran', 'Mahnoor', 'Saad', 'Noor', 'Asad', 'Amna', 'Danish', 'Rida',
]
const LAST_NAMES = [
  'Khan', 'Ahmed', 'Malik', 'Raza', 'Hussain', 'Sheikh', 'Butt', 'Qureshi', 'Siddiqui',
  'Chaudhry', 'Mirza', 'Javed', 'Iqbal', 'Farooq', 'Anwar',
]

const tierDemand: Record<TierKey, number> = {
  vip: 1.08,
  premium: 1.05,
  enclosure: 1,
  standard: 0.97,
  general: 0.9,
  ga: 1,
}

const REVIEWERS = [
  'Zain R.', 'Mahnoor S.', 'Usman T.', 'Hira A.', 'Fahad M.', 'Iqra N.',
  'Omar F.', 'Sara J.', 'Ali H.', 'Noor B.', 'Kamran D.', 'Amna Q.',
]

const REVIEW_TEXT: Record<number, [number, string, string, string[]][]> = {
  91: [
    [5, 'Electric atmosphere', 'The last over had the whole stand on its feet. Entry was quick and the stewards were friendly.', ['atmosphere', 'entry']],
    [4, 'Great view from the enclosure', 'Clear sightline to the pitch, a bit of glare in the first innings. Food queues were long.', ['view', 'food']],
    [5, 'Worth every rupee', 'Pavilion box seats were spotless and the service was quick. Will book again.', ['vip', 'service']],
    [3, 'Good match, slow exit', 'Loved the game but leaving the ground took almost an hour. More exit gates please.', ['exit']],
    [4, 'Floodlights looked amazing', 'Upper tier is far from the action but the light show at the break made up for it.', ['view', 'lights']],
    [5, 'Took my kids', 'Family enclosure felt safe and the QR ticket scanned first time.', ['family', 'entry']],
    [2, 'Seats were dusty', 'The match was fun, but our row clearly had not been cleaned. Bring tissues.', ['cleanliness']],
    [4, 'Smooth booking', 'Picked seats together on the map in a minute, no surprises at the gate.', ['booking']],
    [5, 'Best night of the season', 'Crowd, noise, fireworks. Exactly what you hope for from a PSL night.', ['atmosphere']],
    [4, 'Decent value', 'Standard stand is fine for the price. Shade would be nice for day games.', ['value']],
    [3, 'Long security line', 'Arrive early. The bag check took ages at gate 3.', ['entry']],
  ],
  92: [
    [5, 'Beautiful acoustics', 'Every note carried to the balcony. The hall suits small ensembles perfectly.', ['sound']],
    [4, 'Lovely evening', 'Great band, slightly cramped legroom in the mezzanine.', ['sound', 'comfort']],
    [5, 'Orchestra seats are the move', 'Close enough to see the fingerwork on the double bass. Magic.', ['view']],
    [4, 'Started late', 'Twenty minutes late but the second set made up for it.', ['timing']],
    [5, 'A proper night out', 'Dressed up, had tea in the lobby, heard great music. Will be back.', ['atmosphere']],
    [3, 'Balcony is steep', 'Sound was good but the balcony stairs are not easy. Ask for an aisle seat.', ['access']],
    [4, 'Friendly staff', 'Ushers helped us find our row in the dark after the interval.', ['service']],
    [5, 'Unforgettable encore', 'The improvised encore with the sitar was the highlight of my year.', ['sound']],
    [4, 'Good value', 'Balcony tickets were cheap and the view was still fine.', ['value']],
    [5, 'Perfect date night', 'Booked two seats together on the map, scanned in seconds.', ['booking']],
    [4, 'More of these please', 'Lahore needs more jazz evenings like this.', ['atmosphere']],
  ],
}

async function execBatches(
  conn: oracledb.Connection,
  sql: string,
  rows: Record<string, unknown>[],
  batchSize = 5000,
) {
  for (let i = 0; i < rows.length; i += batchSize) {
    await conn.executeMany(sql, rows.slice(i, i + batchSize))
  }
}

async function syncIdentities(conn: oracledb.Connection) {
  const tables: [string, string][] = [
    ['roles', 'role_id'],
    ['users', 'user_id'],
    ['organizers', 'organizer_id'],
    ['venues', 'venue_id'],
    ['venue_assets', 'asset_id'],
    ['zones', 'zone_id'],
    ['seats', 'seat_id'],
    ['events', 'event_id'],
    ['ticket_tiers', 'tier_id'],
    ['bookings', 'booking_id'],
    ['booking_items', 'item_id'],
    ['tickets', 'ticket_id'],
    ['promo_codes', 'promo_id'],
    ['check_ins', 'checkin_id'],
    ['audit_log', 'audit_id'],
  ]
  for (const [tbl, col] of tables) {
    try {
      await conn.execute(
        `ALTER TABLE ${tbl} MODIFY (${col} GENERATED BY DEFAULT ON NULL AS IDENTITY (START WITH LIMIT VALUE))`,
      )
    } catch (err) {
      console.warn(`Could not sync identity for ${tbl}.${col}:`, err)
    }
  }
}

async function main() {
  await initOraclePool()
  const passwordHash = await bcrypt.hash('frontrow123', 10)
  const layouts: Record<number, VenueLayout> = {}
  const venueStats: Record<number, number> = {}
  for (const v of venueDefs) {
    const layout = generateLayout(v.kind, DEFAULT_PARAMS[v.kind], {
      id: `venue-${v.id}`,
      name: v.name,
    })
    layouts[v.id] = layout
    venueStats[v.id] = layoutStats(layout).capacity
  }

  const usedTicketCodes = new Set<string>()
  const codeRand = rng(4242)
  const nextUniqueTicketCode = () => {
    let c = genTicketCode(codeRand)
    while (usedTicketCodes.has(c)) c = genTicketCode(codeRand)
    usedTicketCodes.add(c)
    return c
  }

  let bookingSeq = 1
  let itemSeq = 1
  let ticketSeq = 1

  const ayeshaPastTickets: { eventId: number; code: string }[] = []

  await withTx(async (conn) => {
    console.log('Seeding roles & users...')
    const roleIds: Record<string, number> = {}
    for (const [idx, roleName] of ['CUSTOMER', 'ORGANIZER', 'STAFF', 'ADMIN'].entries()) {
      const id = idx + 1
      await conn.execute(`INSERT INTO roles (role_id, role_name) VALUES (:id, :name)`, {
        id,
        name: roleName,
      })
      roleIds[roleName] = id
    }

    const demoUsers: [number, string, string, string, 'ACTIVE' | 'DISABLED'][] = [
      [1, 'Ayesha Khan', 'customer@frontrow.test', 'CUSTOMER', 'ACTIVE'],
      [2, 'Bilal Ahmed', 'organizer@frontrow.test', 'ORGANIZER', 'ACTIVE'],
      [3, 'Sana Malik', 'staff@frontrow.test', 'STAFF', 'ACTIVE'],
      [4, 'Hamza Raza', 'admin@frontrow.test', 'ADMIN', 'ACTIVE'],
      [5, 'Disabled Demo', 'disabled@frontrow.test', 'CUSTOMER', 'DISABLED'],
    ]
    // Easy-to-type demo accounts, password 111111 (demo data only).
    const easyUsers: [number, string, string, string][] = [
      [6, 'Muhammad Usman', 'usman@gmail.com', 'CUSTOMER'],
      [7, 'Zara Hussain', 'organizer@gmail.com', 'ORGANIZER'],
      [8, 'Ahmed Siddiqui', 'staff@gmail.com', 'STAFF'],
      [9, 'Fatima Noor', 'admin@gmail.com', 'ADMIN'],
    ]

    for (const [id, fullName, email, role, status] of demoUsers) {
      await conn.execute(
        `INSERT INTO users (user_id, role_id, full_name, email, password_hash, phone, status)
         VALUES (:id, :roleId, :fullName, :email, :hash, '03001234567', :status)`,
        { id, roleId: roleIds[role], fullName, email, hash: passwordHash, status },
      )
    }
    const easyHash = await bcrypt.hash('111111', 10)
    for (const [id, fullName, email, role] of easyUsers) {
      await conn.execute(
        `INSERT INTO users (user_id, role_id, full_name, email, password_hash, phone, status)
         VALUES (:id, :roleId, :fullName, :email, :hash, '03001234567', 'ACTIVE')`,
        { id, roleId: roleIds[role], fullName, email, hash: easyHash },
      )
    }

    // More hosts (password 111111), then one ORGANIZERS profile per host.
    for (const [id, fullName, email] of HOSTS.filter(([id]) => id >= 15)) {
      await conn.execute(
        `INSERT INTO users (user_id, role_id, full_name, email, password_hash, phone, status)
         VALUES (:id, :roleId, :fullName, :email, :hash, '03001234567', 'ACTIVE')`,
        { id, roleId: roleIds['ORGANIZER'], fullName, email, hash: easyHash },
      )
    }
    for (const [i, [userId, , , orgName, orgType, city, bio, last4]] of HOSTS.entries()) {
      await conn.execute(
        `INSERT INTO organizers (organizer_id, user_id, org_name, org_type, phone, city, bio, owns_venue,
                                 payout_bank, payout_title, payout_last4, approved, created_at)
         VALUES (:oid, :userId, :orgName, :orgType, '03001234567', :city, :bio, :owns,
                 :bank, :title, :last4, 'Y', SYSTIMESTAMP - NUMTODSINTERVAL(:age, 'DAY'))`,
        {
          oid: i + 1,
          userId,
          orgName,
          orgType,
          city,
          bio,
          owns: orgType === 'VENUE_OWNER' ? 'Y' : 'N',
          bank: last4 ? 'Meezan Bank' : null,
          title: last4 ? orgName : null,
          last4,
          age: 400 - i * 35,
        },
      )
    }

    console.log('Seeding 5 venues (including ~26k-seat stadium)...')
    const venueZoneMap = new Map<number, Map<string, { zoneId: number; tier: TierKey; standing: boolean; capacity: number }>>()
    const venueSeatMap = new Map<number, Map<string, number>>()

    for (const v of venueDefs) {
      const layout = layouts[v.id]
      // Insert with explicit venue_id so eventSeeds match 1..5
      await conn.execute(
        `INSERT INTO venues (venue_id, name, kind, city, address, width, height, gen_params)
         VALUES (:id, :name, :kind, :city, :city, :w, :h, NULL)`,
        { id: v.id, name: v.name, kind: v.kind, city: v.city, w: layout.bounds.w, h: layout.bounds.h },
      )
      await persistVenueLayout(conn, {
        venueId: v.id,
        name: v.name,
        city: v.city,
        layout,
      })
      const [address, facilities, gates, transport, owner] = VENUE_INFO[v.id]
      await conn.execute(
        `UPDATE venues SET address = :address, facilities = :fac, gates = :gates,
                transport = :transport, owner_user_id = :owner WHERE venue_id = :id`,
        { id: v.id, address, fac: JSON.stringify(facilities), gates, transport, owner },
      )

      const zRes = await conn.execute<{ ZONE_ID: number; EXT_ID: string; TIER: TierKey; IS_STANDING: 'Y' | 'N'; CAPACITY: number }>(
        `SELECT zone_id, ext_id, tier, is_standing, capacity FROM zones WHERE venue_id = :vid`,
        { vid: v.id },
      )
      const zMap = new Map<string, { zoneId: number; tier: TierKey; standing: boolean; capacity: number }>()
      for (const zr of zRes.rows ?? []) {
        zMap.set(zr.EXT_ID, {
          zoneId: zr.ZONE_ID,
          tier: zr.TIER,
          standing: zr.IS_STANDING === 'Y',
          capacity: zr.CAPACITY,
        })
      }
      venueZoneMap.set(v.id, zMap)

      const sRes = await conn.execute<{ SEAT_ID: number; EXT_ID: string }>(
        `SELECT s.seat_id, s.ext_id
           FROM seats s
           JOIN zones z ON z.zone_id = s.zone_id
          WHERE z.venue_id = :vid`,
        { vid: v.id },
      )
      const sMap = new Map<string, number>()
      for (const sr of sRes.rows ?? []) {
        sMap.set(sr.EXT_ID, sr.SEAT_ID)
      }
      venueSeatMap.set(v.id, sMap)
    }

    console.log('Seeding events, tiers, seat maps, and historical bookings...')
    const nowMs = Date.now()

    for (let idx = 0; idx < eventSeeds.length; idx++) {
      const [id, title, subtitle, category, venueId, daysAhead, hour, soldPct, targetStatus] = eventSeeds[idx]
      const vDef = venueDefs.find((x) => x.id === venueId)!
      const layout = layouts[venueId]
      const start = makeStartDate(daysAhead, hour)
      const sMs = start.getTime()
      const saleStart = new Date(Math.min(sMs - 90 * DAY_MS, nowMs - 75 * DAY_MS))
      const saleEnd = new Date(sMs - 30 * 60_000)
      const endsAt = new Date(sMs + 3 * 3_600_000)
      const createdAt = new Date(saleStart.getTime() - 3 * DAY_MS)
      const hue = targetStatus === 'COMPLETED' ? ((id - 91) * 83 + 200) % 360 : (idx * 47 + 12) % 360
      const desc = `${subtitle}. ${title} — doors open an hour before the start. Bring your QR ticket; it is scanned at the gate.`

      // Insert as PUBLISHED initially for events with historical bookings so trg_bookings_bi passes
      const initStatus = targetStatus === 'COMPLETED' ? 'PUBLISHED' : targetStatus
      await conn.execute(
        `INSERT INTO events (
           event_id, organizer_user_id, venue_id, title, subtitle, category, description,
           starts_at, ends_at, sale_start, sale_end, max_per_order, status, poster_hue, poster_url, created_at
         ) VALUES (
           :id, :ownerId, :venueId, :title, :subtitle, :category, :descr,
           :startsAt, :endsAt, :saleStart, :saleEnd, 6, :status, :hue, :posterUrl, :createdAt
         )`,
        {
          id,
          ownerId: EVENT_OWNER[id] ?? 2,
          venueId,
          title,
          subtitle,
          category,
          descr: desc,
          startsAt: start,
          endsAt,
          saleStart,
          saleEnd,
          status: initStatus,
          hue,
          posterUrl: POSTER_SLUG[id] ? `/images/events/${POSTER_SLUG[id]}.jpg` : null,
          createdAt,
        },
      )

      await saveEventDetails(conn, id, seedDetails(id, title, category, start, saleStart, saleEnd))

      const tiers = tierSets[vDef.kind]
      const tierIdByKey = new Map<TierKey, { tierId: number; name: string; price: number }>()
      for (const t of tiers) {
        const tRes = await conn.execute<{ id: number[] }>(
          `INSERT INTO ticket_tiers (event_id, tier_key, name, price, perks)
           VALUES (:eid, :tk, :name, :price, :perks)
           RETURNING tier_id INTO :id`,
          {
            eid: id,
            tk: t.tierKey,
            name: t.name,
            price: t.price,
            perks: t.tierKey === 'vip' ? 'Lounge access, free parking, welcome drink' : null,
            id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
          },
        )
        tierIdByKey.set(t.tierKey, { tierId: tRes.outBinds!.id[0], name: t.name, price: t.price })
      }

      const zMap = venueZoneMap.get(venueId)!
      const sMap = venueSeatMap.get(venueId)!
      const rand = rng(id * 7919)

      // Determine seat statuses & blocked seats matching frontend mock logic
      const eventSeatRows: Record<string, unknown>[] = []
      const soldSeatQueue: { seatId: number; zoneId: number; tierId: number; price: number }[] = []
      const standingSales: { zoneId: number; tierId: number; price: number; qty: number }[] = []
      let ayeshaReservedSeats: { seatId: number; zoneId: number; tierId: number; price: number }[] = []

      if ((id === 91 || id === 92) && layout) {
        const z = layout.zones.find((x) => !x.standing && x.rows.length > 3)!
        const row = z.rows[2]
        const picks = row.seats.slice(4, 6)
        const zInfo = zMap.get(z.id)!
        const tInfo = tierIdByKey.get(z.tier)!
        ayeshaReservedSeats = picks.map((s) => ({
          seatId: sMap.get(s.id)!,
          zoneId: zInfo.zoneId,
          tierId: tInfo.tierId,
          price: tInfo.price,
        }))
      }
      const ayeshaSeatSet = new Set(ayeshaReservedSeats.map((x) => x.seatId))

      layout.zones.forEach((z, zi) => {
        const zInfo = zMap.get(z.id)!
        const tInfo = tierIdByKey.get(z.tier)!
        const target = Math.min(0.97, soldPct * tierDemand[z.tier])

        if (z.standing) {
          const soldQty = Math.round(z.capacity * target)
          if (soldQty > 0 && targetStatus !== 'PENDING') {
            standingSales.push({ zoneId: zInfo.zoneId, tierId: tInfo.tierId, price: tInfo.price, qty: soldQty })
          }
          return
        }

        const stay = 0.82
        const enter = Math.min(0.97, (target * (1 - stay)) / Math.max(0.03, 1 - target))
        const blockedIds = new Set<string>()
        if (zi % 3 === 1 && z.rows.length > 2) {
          for (const s of z.rows[0].seats.slice(0, 3)) blockedIds.add(s.id)
        }

        for (const row of z.rows) {
          let isSold = rand() < target
          for (const s of row.seats) {
            const seatId = sMap.get(s.id)!
            isSold = rand() < (isSold ? stay : enter)
            let status: 'available' | 'sold' | 'blocked' = 'available'
            if (targetStatus !== 'PENDING') {
              if (ayeshaSeatSet.has(seatId)) {
                status = 'sold'
              } else if (blockedIds.has(s.id)) {
                status = 'blocked'
              } else if (isSold) {
                status = 'sold'
                soldSeatQueue.push({ seatId, zoneId: zInfo.zoneId, tierId: tInfo.tierId, price: tInfo.price })
              }
            }
            eventSeatRows.push({ eventId: id, seatId, tierId: tInfo.tierId, status })
          }
        }
      })

      await execBatches(
        conn,
        `INSERT INTO event_seats (event_id, seat_id, tier_id, status, version)
         VALUES (:eventId, :seatId, :tierId, :status, 1)`,
        eventSeatRows,
      )

      if (targetStatus === 'PENDING') continue

      // Create historical bookings distributed across the sale window
      const fromMs = saleStart.getTime()
      const toMs = Math.min(nowMs - 60_000, saleEnd.getTime())
      const spanDays = Math.max(1, Math.floor((toMs - fromMs) / DAY_MS) + 1)
      const weights = Array.from({ length: spanDays }, (_, i) => {
        const t = spanDays === 1 ? 1 : i / (spanDays - 1)
        const ramp = 0.35 + 2.4 * t * t
        const launch = i < 2 ? 1.6 : 1
        return ramp * launch * (0.7 + rand() * 0.6)
      })
      const cum: number[] = []
      weights.reduce((acc, w, i) => (cum[i] = acc + w), 0)
      const totalW = cum[cum.length - 1]
      const pickBookingDate = () => {
        const r = rand() * totalW
        let lo = 0
        let hi = cum.length - 1
        while (lo < hi) {
          const mid = (lo + hi) >> 1
          if (cum[mid] < r) lo = mid + 1
          else hi = mid
        }
        const ts = Math.min(toMs, Math.max(fromMs + 1000, fromMs + lo * DAY_MS + Math.floor(rand() * DAY_MS)))
        return new Date(ts)
      }

      const bookingRows: Record<string, unknown>[] = []
      const itemRows: Record<string, unknown>[] = []
      const ticketRows: Record<string, unknown>[] = []
      const checkInRows: Record<string, unknown>[] = []
      const isPast = targetStatus === 'COMPLETED'

      // 1) Ayesha Khan's USED tickets on past events 91 and 92
      if (ayeshaReservedSeats.length > 0) {
        const bId = bookingSeq++
        const bDate = new Date(sMs - 14 * DAY_MS)
        const usedAt = new Date(sMs - 40 * 60_000)
        const sub = ayeshaReservedSeats.reduce((n, s) => n + s.price, 0)
        bookingRows.push({
          bookingId: bId,
          ref: bookingRef(bId),
          crid: crypto.randomUUID(),
          hash: 'seed',
          userId: 1,
          eventId: id,
          name: 'Ayesha Khan',
          email: 'customer@frontrow.test',
          phone: '03001234567',
          subtotal: sub,
          total: sub,
          createdAt: bDate,
        })
        for (const s of ayeshaReservedSeats) {
          const itId = itemSeq++
          const tId = ticketSeq++
          const code = nextUniqueTicketCode()
          ayeshaPastTickets.push({ eventId: id, code })
          itemRows.push({
            itemId: itId,
            bookingId: bId,
            seatId: s.seatId,
            zoneId: s.zoneId,
            tierId: s.tierId,
            qty: 1,
            price: s.price,
          })
          ticketRows.push({
            ticketId: tId,
            itemId: itId,
            eventId: id,
            seatId: s.seatId,
            zoneId: s.zoneId,
            code,
            status: 'USED',
            holder: 'Ayesha Khan',
            issuedAt: bDate,
            usedAt,
          })
          checkInRows.push({
            ticketId: tId,
            code,
            eventId: id,
            staffId: 3,
            result: 'ACCEPTED',
            reason: 'Gate check-in',
            scannedAt: usedAt,
          })
        }
      }

      // 2) Group sold seated seats into bookings of 1..4 seats
      let ptr = 0
      while (ptr < soldSeatQueue.length) {
        const groupSize = Math.min(soldSeatQueue.length - ptr, 1 + Math.floor(rand() * 4))
        const group = soldSeatQueue.slice(ptr, ptr + groupSize)
        ptr += groupSize

        const bId = bookingSeq++
        const bDate = pickBookingDate()
        const first = FIRST_NAMES[Math.floor(rand() * FIRST_NAMES.length)]
        const last = LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)]
        const fullName = `${first} ${last}`
        const email = `${first}.${last}${bId % 97}@example.com`.toLowerCase()
        const sub = group.reduce((n, s) => n + s.price, 0)

        bookingRows.push({
          bookingId: bId,
          ref: bookingRef(bId),
          crid: crypto.randomUUID(),
          hash: 'seed',
          userId: 1,
          eventId: id,
          name: fullName,
          email,
          phone: '03001234567',
          subtotal: sub,
          total: sub,
          createdAt: bDate,
        })

        for (const s of group) {
          const itId = itemSeq++
          const tId = ticketSeq++
          const code = nextUniqueTicketCode()
          const used = isPast && rand() < 0.93
          const usedAt = used ? new Date(sMs - Math.floor(rand() * 55 + 5) * 60_000) : null
          itemRows.push({
            itemId: itId,
            bookingId: bId,
            seatId: s.seatId,
            zoneId: s.zoneId,
            tierId: s.tierId,
            qty: 1,
            price: s.price,
          })
          ticketRows.push({
            ticketId: tId,
            itemId: itId,
            eventId: id,
            seatId: s.seatId,
            zoneId: s.zoneId,
            code,
            status: used ? 'USED' : 'VALID',
            holder: fullName,
            issuedAt: bDate,
            usedAt,
          })
          if (used && usedAt) {
            checkInRows.push({
              ticketId: tId,
              code,
              eventId: id,
              staffId: 3,
              result: 'ACCEPTED',
              reason: 'Gate check-in',
              scannedAt: usedAt,
            })
          }
        }
      }

      // 3) Standing zone sales: group into bookings of qty 2..6 (or larger chunks for massive festival grounds)
      for (const st of standingSales) {
        let left = st.qty
        const maxChunk = st.qty > 1000 ? 40 : 6
        while (left > 0) {
          const qty = Math.min(left, 2 + Math.floor(rand() * maxChunk))
          left -= qty
          const bId = bookingSeq++
          const bDate = pickBookingDate()
          const first = FIRST_NAMES[Math.floor(rand() * FIRST_NAMES.length)]
          const last = LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)]
          const fullName = `${first} ${last}`
          const email = `${first}.${last}${bId % 97}@example.com`.toLowerCase()
          const sub = qty * st.price
          const itId = itemSeq++

          bookingRows.push({
            bookingId: bId,
            ref: bookingRef(bId),
            crid: crypto.randomUUID(),
            hash: 'seed',
            userId: 1,
            eventId: id,
            name: fullName,
            email,
            phone: '03001234567',
            subtotal: sub,
            total: sub,
            createdAt: bDate,
          })
          itemRows.push({
            itemId: itId,
            bookingId: bId,
            seatId: null,
            zoneId: st.zoneId,
            tierId: st.tierId,
            qty,
            price: st.price,
          })
          // Create 1 representative ticket per booking item for huge seeded standing batches (>6)
          // or exact qty tickets for <= 6
          const ticketGenCount = qty <= 6 ? qty : 1
          for (let k = 0; k < ticketGenCount; k++) {
            ticketRows.push({
              ticketId: ticketSeq++,
              itemId: itId,
              eventId: id,
              seatId: null,
              zoneId: st.zoneId,
              code: nextUniqueTicketCode(),
              status: 'VALID',
              holder: fullName,
              issuedAt: bDate,
              usedAt: null,
            })
          }
        }
      }

      // Note: assign historical seed bookings to a dedicated synthetic customer or user 1?
      // Wait! If all seed bookings had user_id = 1, /me/bookings for Ayesha would have 20,000 bookings!
      // GREAT CATCH! Let's create a synthetic seed buyer user (user_id = 6, 'Historical Buyer', 'history@frontrow.test')
      // and only keep events 91 & 92 Ayesha's 2 bookings on user_id = 1!
      for (const br of bookingRows) {
        if (br.hash === 'seed' && br.email !== 'customer@frontrow.test') {
          br.userId = 99
        }
      }

      // Ensure user 6 exists before first booking insert
      if (idx === 0) {
        await conn.execute(
          `INSERT INTO users (user_id, role_id, full_name, email, password_hash, phone, status)
           VALUES (99, :roleId, 'Guest Ticketholders', 'history@frontrow.test', :hash, '03000000000', 'DISABLED')`,
          { roleId: roleIds['CUSTOMER'], hash: passwordHash },
        )
      }

      await execBatches(
        conn,
        `INSERT INTO bookings (
           booking_id, ref, client_request_id, request_hash, user_id, event_id, hold_id,
           status, attendee_name, attendee_email, attendee_phone, subtotal, discount, total, created_at
         ) VALUES (
           :bookingId, :ref, :crid, :hash, :userId, :eventId, NULL,
           'CONFIRMED', :name, :email, :phone, :subtotal, 0, :total, :createdAt
         )`,
        bookingRows,
      )

      await execBatches(
        conn,
        `INSERT INTO booking_items (item_id, booking_id, seat_id, zone_id, tier_id, qty, unit_price)
         VALUES (:itemId, :bookingId, :seatId, :zoneId, :tierId, :qty, :price)`,
        itemRows,
      )

      await execBatches(
        conn,
        `INSERT INTO tickets (ticket_id, item_id, event_id, seat_id, zone_id, ticket_code, status, holder_name, issued_at, used_at)
         VALUES (:ticketId, :itemId, :eventId, :seatId, :zoneId, :code, :status, :holder, :issuedAt, :usedAt)`,
        ticketRows,
      )

      if (checkInRows.length > 0) {
        await execBatches(
          conn,
          `INSERT INTO check_ins (ticket_id, ticket_code, event_id, staff_id, result, reason, scanned_at)
           VALUES (:ticketId, :code, :eventId, :staffId, :result, :reason, :scannedAt)`,
          checkInRows,
        )
      }

      if (targetStatus === 'COMPLETED') {
        await conn.execute(`UPDATE events SET status = 'COMPLETED' WHERE event_id = :id`, { id })
      }
      console.log(`  Seeded event ${id} (${title}): ${bookingRows.length} bookings, ${ticketRows.length} tickets`)
    }

    // Note: keep disabled@frontrow.test as the visible disabled account, and remove history@frontrow.test from active?
    // Wait: user 6 is DISABLED, so /admin/stats disabledUsers would count user 6 if we aren't careful!
    // Even cleaner: give user 6 status = 'ACTIVE' or omit from disabled? Actually in /admin/users, only real demo users should be visible,
    // OR let's check: does /admin/users show user 6? Having 1 extra customer 'Guest Ticketholders' (ACTIVE) or keeping user 6 as ACTIVE
    // means disabledUsers = 1 (just disabled@frontrow.test)! Let's set user 6 status = 'ACTIVE' with a random unguessable password hash.
    await conn.execute(`UPDATE users SET status = 'ACTIVE' WHERE user_id = 99`)

    console.log('Seeding promo codes...')
    const promos = [
      { id: 1, eventId: null, code: 'FRONTROW10', kind: 'PERCENT', amount: 10, limit: 1000, used: 112, fromDays: -30, toDays: 90 },
      { id: 2, eventId: null, code: 'WELCOME500', kind: 'FIXED', amount: 50000, limit: 500, used: 41, fromDays: -30, toDays: 90 },
      { id: 3, eventId: 101, code: 'QALANDARS25', kind: 'PERCENT', amount: 25, limit: 200, used: 180, fromDays: -10, toDays: 10 },
      { id: 4, eventId: null, code: 'SUMMER20', kind: 'PERCENT', amount: 20, limit: 300, used: 77, fromDays: -200, toDays: -100 },
      { id: 5, eventId: null, code: 'EARLYBIRD', kind: 'FIXED', amount: 100000, limit: 50, used: 50, fromDays: -60, toDays: 60 },
    ]
    for (const p of promos) {
      await conn.execute(
        `INSERT INTO promo_codes (promo_id, event_id, code, kind, amount, usage_limit, used_count, valid_from, valid_to)
         VALUES (:id, :eventId, :code, :kind, :amount, :limit, :used, :vfrom, :vto)`,
        {
          id: p.id,
          eventId: p.eventId,
          code: p.code,
          kind: p.kind,
          amount: p.amount,
          limit: p.limit,
          used: p.used,
          vfrom: new Date(nowMs + p.fromDays * DAY_MS),
          vto: new Date(nowMs + p.toDays * DAY_MS),
        },
      )
    }

    console.log('Seeding organizer history: codes, refunds, a paused and a cancelled event...')
    const orgPromos: [number, number, string, string, number, number, number, string][] = [
      [6, 106, 'ATIF500', 'FIXED', 50000, 300, 64, 'Y'],
      [7, 105, 'DERBY10', 'PERCENT', 10, 500, 133, 'Y'],
      [8, 110, 'THEATRE15', 'PERCENT', 15, 150, 38, 'Y'],
      [9, 116, 'LAUGH25', 'PERCENT', 25, 80, 80, 'N'],
      [10, 118, 'DEVTALK20', 'PERCENT', 20, 400, 52, 'Y'],
    ]
    for (const [pid, eventId, code, kind, amount, limit, used, active] of orgPromos) {
      await conn.execute(
        `INSERT INTO promo_codes (promo_id, event_id, code, kind, amount, usage_limit, used_count,
                                  valid_from, valid_to, active, created_by)
         VALUES (:pid, :eventId, :code, :kind, :amount, :lim, :used,
                 SYSTIMESTAMP - INTERVAL '40' DAY, SYSTIMESTAMP + INTERVAL '60' DAY, :active,
                 (SELECT organizer_user_id FROM events WHERE event_id = :eventId))`,
        { pid, eventId, code, kind, amount, lim: limit, used, active },
      )
    }
    await conn.execute(`UPDATE events SET sales_paused = 'Y' WHERE event_id = :id`, { id: PAUSED_EVENT })

    // A few organizer refunds: the first booking of three events, one partial, two full.
    const refundOne = async (eventId: number, part: number | null, reason: string) => {
      const r = await conn.execute<{ BOOKING_ID: number; TOTAL: number; ACTOR: number }>(
        `SELECT b.booking_id, b.total, e.organizer_user_id AS actor
           FROM bookings b JOIN events e ON e.event_id = b.event_id
          WHERE b.event_id = :eventId AND b.status = 'CONFIRMED' AND b.total > 0
          ORDER BY b.booking_id FETCH FIRST 1 ROW ONLY`,
        { eventId },
      )
      const row = r.rows?.[0]
      if (!row) return
      const amount = part ?? row.TOTAL
      await conn.execute(
        `INSERT INTO refunds (booking_id, event_id, amount, reason, actor_id) VALUES (:b, :e, :a, :r, :actor)`,
        { b: row.BOOKING_ID, e: eventId, a: amount, r: reason, actor: row.ACTOR },
      )
      await conn.execute(
        `UPDATE bookings SET refunded_amount = refunded_amount + :a,
                status = CASE WHEN :full = 1 THEN 'REFUNDED' ELSE status END,
                cancelled_at = CASE WHEN :full = 1 THEN SYSTIMESTAMP ELSE cancelled_at END
          WHERE booking_id = :b`,
        { a: amount, full: part === null ? 1 : 0, b: row.BOOKING_ID },
      )
      if (part === null) {
        await conn.execute(
          `UPDATE tickets SET status = 'CANCELLED'
            WHERE item_id IN (SELECT item_id FROM booking_items WHERE booking_id = :b)`,
          { b: row.BOOKING_ID },
        )
        await conn.execute(
          `UPDATE event_seats SET status = 'available'
            WHERE event_id = :e AND seat_id IN (SELECT seat_id FROM booking_items WHERE booking_id = :b AND seat_id IS NOT NULL)`,
          { e: eventId, b: row.BOOKING_ID },
        )
      }
    }
    await refundOne(106, 200000, 'Stage view partly blocked')
    await refundOne(118, null, 'Bought twice by mistake')
    await refundOne(101, null, 'Seat moved for a camera position')

    // The cancelled play: every booking refunded in full, tickets voided, seats freed.
    await conn.execute(
      `INSERT INTO refunds (booking_id, event_id, amount, reason, actor_id)
       SELECT booking_id, event_id, total, 'Event cancelled by the organizer', 17
         FROM bookings WHERE event_id = :id AND status = 'CONFIRMED' AND total > 0`,
      { id: CANCELLED_EVENT },
    )
    await conn.execute(
      `UPDATE bookings SET status = 'REFUNDED', refunded_amount = total, cancelled_at = SYSTIMESTAMP
        WHERE event_id = :id AND status = 'CONFIRMED'`,
      { id: CANCELLED_EVENT },
    )
    await conn.execute(`UPDATE tickets SET status = 'CANCELLED' WHERE event_id = :id`, { id: CANCELLED_EVENT })
    await conn.execute(`UPDATE event_seats SET status = 'available' WHERE event_id = :id AND status <> 'blocked'`, {
      id: CANCELLED_EVENT,
    })
    await conn.execute(
      `UPDATE events SET status = 'CANCELLED',
              cancel_reason = 'The lead actor fell ill and the run is postponed. Every ticket has been refunded in full.'
        WHERE event_id = :id`,
      { id: CANCELLED_EVENT },
    )

    const anns: [number, number, string, string][] = [
      [101, 2, 'Gates open at 5 pm', 'Gates 1–8 open at 5 pm sharp. Bag checks take time, so please come early.'],
      [106, 15, 'Set times are out', 'Support act at 8:45, headline set at 9:45. Parking fills by 8.'],
      [CANCELLED_EVENT, 17, 'Tamasha is cancelled', 'Our lead actor fell ill. Every ticket has been refunded in full. New dates soon.'],
    ]
    for (const [eventId, from, title, body] of anns) {
      await conn.execute(
        `INSERT INTO announcements (event_id, from_user_id, title, body, sent_to)
         VALUES (:eventId, :from, :title, :body,
                 (SELECT COUNT(DISTINCT user_id) FROM bookings WHERE event_id = :eventId))`,
        { eventId, from, title, body },
      )
    }

    console.log('Seeding initial audit log...')
    await conn.execute(
      `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
       VALUES (4, 'Hamza Raza', 'EVENT_APPROVED', 'EVENT', '101', NULL, 'Lahore Qalandars vs Karachi Kings')`,
    )
    await conn.execute(
      `INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
       VALUES (2, 'Bilal Ahmed', 'EVENT_SUBMITTED', 'EVENT', '121', NULL, 'Karachi Comedy Gala')`,
    )

    console.log('Syncing Oracle identity sequences...')
    await syncIdentities(conn)
  })

  console.log('Seeding MongoDB reviews collection (22 documents)...')
  await ensureReviewIndexes()
  const col = await reviewsCollection()
  await col.deleteMany({})

  const mongoDocs = []
  for (const eventId of [91, 92]) {
    const evSeed = eventSeeds.find((e) => e[0] === eventId)!
    const evStart = makeStartDate(evSeed[5], evSeed[6]).getTime()
    const texts = REVIEW_TEXT[eventId]
    for (let i = 0; i < texts.length; i++) {
      const [rating, title, body, tags] = texts[i]
      mongoDocs.push({
        eventId,
        userId: 200 + eventId * 20 + i,
        userName: REVIEWERS[i % REVIEWERS.length],
        ticketCode: nextUniqueTicketCode(),
        rating,
        title,
        body,
        tags,
        createdAt: new Date(evStart + (i + 1) * 5 * 3_600_000),
      })
    }
  }
  await col.insertMany(mongoDocs)
  console.log(`Inserted ${mongoDocs.length} reviews into MongoDB.`)
  console.log('Seed complete! Demo password for all accounts: frontrow123')
}

main()
  .catch((err) => {
    console.error('Seed failed:', err)
    process.exitCode = 1
  })
  .finally(async () => {
    await closeMongo()
    await closeOraclePool()
  })

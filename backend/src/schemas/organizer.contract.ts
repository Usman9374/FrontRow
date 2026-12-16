// The organizer side of the API contract: host sign-up, the extra event details, and the
// request bodies for managing bookings. This file only imports zod, so the backend keeps a
// byte-for-byte copy (backend/src/schemas/organizer.contract.ts): a rule lives in one place.

import { z } from 'zod'

const PK_PHONE = /^(\+92|0)3\d{9}$/
const isEmpty = (s: string | null | undefined) => !s || s.trim() === ''
const validDate = (s: string) => s !== '' && !Number.isNaN(new Date(s).getTime())

// ── Organizers ───────────────────────────────────────────────────────────────────────

export const OrganizerType = z.enum([
  'PROMOTER',
  'VENUE_OWNER',
  'SPORTS',
  'SOCIETY',
  'COMPANY',
  'ARTIST',
  'NGO',
])
export type OrganizerType = z.infer<typeof OrganizerType>

export const ORGANIZER_TYPE_LABEL: Record<OrganizerType, string> = {
  PROMOTER: 'Event promoter',
  VENUE_OWNER: 'Venue owner / operator',
  SPORTS: 'Sports club or league',
  SOCIETY: 'College or university society',
  COMPANY: 'Company or brand',
  ARTIST: 'Artist or performer',
  NGO: 'NGO or charity',
}

/** What a host fills in at sign-up (and edits later on their profile). */
export const OrganizerFields = z.object({
  orgName: z
    .string()
    .trim()
    .min(2, 'Name your organization (at least 2 characters).')
    .max(80, 'Keep it under 80 characters.'),
  orgType: OrganizerType,
  phone: z.string().trim().regex(PK_PHONE, 'Use a Pakistani mobile number, e.g. 03001234567.'),
  city: z.string().trim().min(2, 'Which city are you based in?').max(40),
  website: z
    .string()
    .trim()
    .max(120)
    .refine(
      (s) => isEmpty(s) || /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(s) || /^@\w+/.test(s),
      'Use a website (example.com) or an @handle.',
    ),
  bio: z.string().trim().max(400, 'Keep the bio under 400 characters.'),
  ownsVenue: z.boolean(),
})
export type OrganizerFields = z.infer<typeof OrganizerFields>

/** The sign-up form body. Organizer fields are only checked for hosts. */
export const RegisterBody = z
  .object({
    fullName: z.string().trim().min(2, 'Tell us your name (at least 2 characters).').max(80),
    email: z.email('Enter a valid email address.'),
    password: z
      .string()
      .min(8, 'Use at least 8 characters.')
      .regex(/[0-9]/, 'Include at least one number.'),
    /** Left out by older clients: a customer account. */
    accountType: z.enum(['CUSTOMER', 'ORGANIZER']).optional(),
    organizer: z
      .object({
        orgName: z.string(),
        orgType: z.string(),
        phone: z.string(),
        city: z.string(),
        website: z.string(),
        bio: z.string(),
        ownsVenue: z.boolean(),
      })
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (v.accountType !== 'ORGANIZER') return
    const r = OrganizerFields.safeParse(v.organizer ?? {})
    if (!r.success)
      for (const i of r.error.issues)
        ctx.addIssue({ code: 'custom', path: ['organizer', ...i.path], message: i.message })
  })
export type RegisterBody = z.infer<typeof RegisterBody>

export const PayoutAccount = z.object({
  bank: z.string().trim().min(2, 'Which bank?').max(60),
  accountTitle: z.string().trim().min(2, 'The name on the account.').max(80),
  /** Only the last 4 digits are ever stored or shown. */
  last4: z.string().regex(/^\d{4}$/, 'Enter the last 4 digits of the IBAN.'),
})
export type PayoutAccount = z.infer<typeof PayoutAccount>

export const OrganizerProfileBody = OrganizerFields.extend({
  logoUrl: z
    .string()
    .startsWith('data:image/', 'The logo must be an image.')
    .max(400_000, 'Use a logo under 250 KB.')
    .nullable(),
  payout: PayoutAccount.nullable(),
})
export type OrganizerProfileBody = z.infer<typeof OrganizerProfileBody>

// ── Venue details ────────────────────────────────────────────────────────────────────

export const Facility = z.enum([
  'PARKING',
  'WHEELCHAIR',
  'PRAYER',
  'FOOD',
  'ATM',
  'FIRST_AID',
  'SMOKING',
  'WIFI',
  'CLOAKROOM',
  'FAMILY',
  'AC',
])
export type Facility = z.infer<typeof Facility>

export const FACILITY_LABEL: Record<Facility, string> = {
  PARKING: 'Parking',
  WHEELCHAIR: 'Wheelchair access',
  PRAYER: 'Prayer area',
  FOOD: 'Food court',
  ATM: 'ATM',
  FIRST_AID: 'First aid',
  SMOKING: 'Smoking area',
  WIFI: 'Free Wi-Fi',
  CLOAKROOM: 'Cloakroom',
  FAMILY: 'Family enclosure',
  AC: 'Air-conditioned',
}

export const VenueInfo = z.object({
  address: z.string().trim().max(200, 'Keep the address under 200 characters.'),
  facilities: z.array(Facility).max(11),
  gates: z.string().trim().max(200),
  transport: z.string().trim().max(200),
})
export type VenueInfo = z.infer<typeof VenueInfo>

export const emptyVenueInfo = (): VenueInfo => ({
  address: '',
  facilities: [],
  gates: '',
  transport: '',
})

// ── Event details ────────────────────────────────────────────────────────────────────

export const EventType = z.enum([
  'MATCH',
  'CONCERT',
  'PLAY',
  'FESTIVAL',
  'CONFERENCE',
  'WORKSHOP',
  'STANDUP',
  'EXHIBITION',
  'SCREENING',
  'PARTY',
])
export type EventType = z.infer<typeof EventType>
export const EVENT_TYPE_LABEL: Record<EventType, string> = {
  MATCH: 'Match / tournament',
  CONCERT: 'Concert / gig',
  PLAY: 'Play / musical',
  FESTIVAL: 'Festival / fair',
  CONFERENCE: 'Conference / talk',
  WORKSHOP: 'Workshop / class',
  STANDUP: 'Stand-up comedy',
  EXHIBITION: 'Exhibition',
  SCREENING: 'Screening',
  PARTY: 'Party / club night',
}

export const AgeLimit = z.enum(['ALL', '12', '16', '18'])
export type AgeLimit = z.infer<typeof AgeLimit>
export const AGE_LABEL: Record<AgeLimit, string> = {
  ALL: 'All ages',
  '12': '12+',
  '16': '16+',
  '18': '18+ (ID checked)',
}

export const RefundPolicy = z.enum(['NONE', '7D', '48H', 'ALWAYS'])
export type RefundPolicy = z.infer<typeof RefundPolicy>
export const REFUND_LABEL: Record<RefundPolicy, string> = {
  NONE: 'No refunds',
  '7D': 'Refunds up to 7 days before',
  '48H': 'Refunds up to 48 hours before',
  ALWAYS: 'Refunds until the event starts',
}
/** How long before the start a customer can still cancel for a refund; null = never. */
export const REFUND_CUTOFF_MS: Record<RefundPolicy, number | null> = {
  NONE: null,
  '7D': 7 * 86_400_000,
  '48H': 48 * 3_600_000,
  ALWAYS: 0,
}

export const LANGUAGES = ['Urdu', 'English', 'Punjabi', 'Sindhi', 'Pashto', 'Balochi'] as const

const shortText = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters.`)

export const Performer = z.object({
  name: z.string().trim().min(1, 'Who is performing?').max(60),
  role: shortText(40),
  headliner: z.boolean(),
})
export const Faq = z.object({
  q: z.string().trim().min(3, 'Write the question.').max(120),
  a: z.string().trim().min(2, 'Write the answer.').max(400),
})
export const EventSession = z.object({
  label: z.string().trim().min(1, 'Name this day (e.g. Day 1).').max(40),
  startsAt: z.string().refine(validDate, 'Pick when it starts.'),
  endsAt: z.string().refine(validDate, 'Pick when it ends.'),
})
export type EventSession = z.infer<typeof EventSession>

export const EventDetails = z.object({
  eventType: EventType,
  ageLimit: AgeLimit,
  languages: z.array(z.string().trim().min(1).max(20)).max(4, 'Pick up to 4 languages.'),
  tags: z.array(z.string().trim().min(1).max(20)).max(8, 'Use up to 8 tags.'),
  /** When the gates open; null = not set. */
  doorsAt: z.string().nullable(),
  lineup: z.array(Performer).max(20, 'Up to 20 performers.'),
  /** Multi-day events: one ticket is a pass for every day listed. Empty = a single date. */
  sessions: z.array(EventSession).max(14, 'Up to 14 days.'),
  refundPolicy: RefundPolicy,
  /** PASS: the buyer pays the service fee on top. ABSORB: it comes out of the payout. */
  feeMode: z.enum(['PASS', 'ABSORB']),
  earlyBird: z
    .object({
      endsAt: z.string().refine(validDate, 'Pick when early-bird pricing ends.'),
      pct: z
        .number({ message: 'Enter a discount.' })
        .int()
        .min(5, 'At least 5% off.')
        .max(50, 'At most 50% off.'),
    })
    .nullable(),
  faqs: z.array(Faq).max(12, 'Up to 12 questions.'),
  dressCode: shortText(120),
  allowed: shortText(300),
  prohibited: shortText(300),
  parking: shortText(300),
  accessibility: shortText(300),
  contactEmail: z
    .string()
    .trim()
    .max(120)
    .refine((s) => isEmpty(s) || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s), 'Enter a valid email.'),
  contactPhone: z
    .string()
    .trim()
    .refine((s) => isEmpty(s) || PK_PHONE.test(s), 'Use a Pakistani mobile number.'),
  sponsors: z.array(z.object({ name: z.string().trim().min(1).max(60) })).max(10),
  gallery: z
    .array(z.string().refine((s) => s.startsWith('data:image/') || s.startsWith('/images/')))
    .max(4, 'Up to 4 gallery images.'),
  videoUrl: z
    .string()
    .trim()
    .max(200)
    .refine((s) => isEmpty(s) || /^https?:\/\//.test(s), 'Use a full link (https://…).'),
  /** A livestream link, shown on tickets only. */
  onlineUrl: z
    .string()
    .trim()
    .max(200)
    .refine((s) => isEmpty(s) || /^https?:\/\//.test(s), 'Use a full link (https://…).'),
  terms: shortText(1000),
})
export type EventDetails = z.infer<typeof EventDetails>

export const emptyDetails = (): EventDetails => ({
  eventType: 'CONCERT',
  ageLimit: 'ALL',
  languages: ['Urdu', 'English'],
  tags: [],
  doorsAt: null,
  lineup: [],
  sessions: [],
  refundPolicy: '48H',
  feeMode: 'PASS',
  earlyBird: null,
  faqs: [],
  dressCode: '',
  allowed: '',
  prohibited: '',
  parking: '',
  accessibility: '',
  contactEmail: '',
  contactPhone: '',
  sponsors: [],
  gallery: [],
  videoUrl: '',
  onlineUrl: '',
  terms: '',
})

/** Cross-field rules for the details, given the event's own dates (ISO or local strings). */
export function checkDetails(
  d: EventDetails,
  dates: { startsAt: string; endsAt: string; saleStart: string; saleEnd: string },
  add: (path: (string | number)[], message: string) => void,
) {
  const t = (s: string) => new Date(s).getTime()
  if (d.doorsAt) {
    if (!validDate(d.doorsAt)) add(['details', 'doorsAt'], 'Pick when the gates open.')
    else if (t(d.doorsAt) > t(dates.startsAt))
      add(['details', 'doorsAt'], 'Gates must open before the event starts.')
    else if (t(dates.startsAt) - t(d.doorsAt) > 6 * 3_600_000)
      add(['details', 'doorsAt'], 'Open the gates at most 6 hours before the start.')
  }
  if (d.earlyBird) {
    const e = t(d.earlyBird.endsAt)
    if (e <= t(dates.saleStart))
      add(['details', 'earlyBird', 'endsAt'], 'Early-bird must end after sales open.')
    else if (e > t(dates.saleEnd))
      add(['details', 'earlyBird', 'endsAt'], 'Early-bird must end before sales close.')
  }
  let prevEnd = -Infinity
  d.sessions.forEach((s, i) => {
    const a = t(s.startsAt)
    const b = t(s.endsAt)
    if (b <= a) add(['details', 'sessions', i, 'endsAt'], 'This day must end after it starts.')
    if (a < prevEnd) add(['details', 'sessions', i, 'startsAt'], 'Days must not overlap.')
    if (a < t(dates.startsAt) - 60_000 || b > t(dates.endsAt) + 60_000)
      add(
        ['details', 'sessions', i, 'startsAt'],
        'Each day must fall between the event start and end.',
      )
    prevEnd = b
  })
  const headliners = d.lineup.filter((p) => p.headliner).length
  if (headliners > 3) add(['details', 'lineup'], 'Mark at most 3 headliners.')
}

// ── Tiers (extra fields over name + price) ───────────────────────────────────────────

export const TierVisibility = z.enum(['PUBLIC', 'HIDDEN'])
export const TierExtras = z.object({
  /** Most tickets this tier sells; null = the whole zone. */
  cap: z
    .number({ message: 'Enter a number or leave it empty.' })
    .int('Use a whole number.')
    .positive('At least 1.')
    .nullable(),
  perks: shortText(120),
  visibility: TierVisibility,
})
export type TierExtras = z.infer<typeof TierExtras>

// ── Booking management (organizer) ───────────────────────────────────────────────────

export const RefundBody = z.object({
  /** Paisa. Must not be more than what is left to refund. */
  amount: z.number({ message: 'Enter an amount.' }).int().positive('Refund more than zero.'),
  reason: z.string().trim().min(3, 'Give a reason (shown to the customer).').max(200),
  /** Full refunds cancel the tickets and free the seats. */
  full: z.boolean(),
})
export type RefundBody = z.infer<typeof RefundBody>

export const CancelEventBody = z.object({
  reason: z.string().trim().min(10, 'Tell ticket holders why (at least 10 characters).').max(300),
})
export type CancelEventBody = z.infer<typeof CancelEventBody>

export const PromoBody = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{4,20}$/, 'Use 4–20 letters and numbers, no spaces.'),
    kind: z.enum(['PERCENT', 'FIXED']),
    /** Percent (1–100) or paisa. */
    amount: z.number({ message: 'Enter an amount.' }).int().positive('Above zero.'),
    usageLimit: z
      .number({ message: 'How many uses?' })
      .int()
      .min(1, 'At least 1 use.')
      .max(100_000, 'At most 100,000 uses.'),
    validFrom: z.string().refine(validDate, 'Pick when it starts.'),
    validTo: z.string().refine(validDate, 'Pick when it ends.'),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'PERCENT' && v.amount > 100)
      ctx.addIssue({ code: 'custom', path: ['amount'], message: 'At most 100%.' })
    if (new Date(v.validTo).getTime() <= new Date(v.validFrom).getTime())
      ctx.addIssue({ code: 'custom', path: ['validTo'], message: 'Must end after it starts.' })
  })
export type PromoBody = z.infer<typeof PromoBody>

export const CompBody = z.object({
  name: z.string().trim().min(2, 'Who is the guest?').max(80),
  email: z.email('Enter a valid email address.'),
  tierKey: z.enum(['vip', 'premium', 'enclosure', 'standard', 'general', 'ga']),
  qty: z.number().int().min(1, 'At least 1 ticket.').max(20, 'At most 20 at a time.'),
  note: z.string().trim().max(120),
})
export type CompBody = z.infer<typeof CompBody>

export const BlockBody = z.object({
  label: z.string().trim().min(2, 'What are these seats for (e.g. Press)?').max(60),
  zoneId: z.string().min(1, 'Pick a stand or section.'),
  count: z.number().int().min(1, 'Block at least 1 seat.').max(500, 'At most 500 at a time.'),
})
export type BlockBody = z.infer<typeof BlockBody>

export const AnnouncementBody = z.object({
  title: z.string().trim().min(3, 'Add a subject.').max(80),
  body: z.string().trim().min(10, 'Write the message (at least 10 characters).').max(1000),
})
export type AnnouncementBody = z.infer<typeof AnnouncementBody>

/** Platform fee and card processing, as shares of gross ticket sales. */
export const PLATFORM_FEE = 0.05
export const PROCESSING_FEE = 0.025

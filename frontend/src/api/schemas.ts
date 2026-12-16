import { z } from 'zod'
import {
  checkDetails,
  EventDetails,
  OrganizerType,
  RefundPolicy,
  TierExtras,
  VenueInfo,
} from './organizer.contract'

export * from './organizer.contract'

// The API contract (docs/ORACLE_HANDOFF.md#api-contract). Every response is parsed
// through these, so a backend that drifts from the contract fails loudly in dev.

/**
 * An optional field that a database may send as null: null and a missing key both read as
 * undefined, so the backend doesn't have to strip nulls out of its rows.
 */
const opt = <T extends z.ZodType>(schema: T) => schema.nullish().transform((v) => v ?? undefined)

export const Role = z.enum(['CUSTOMER', 'ORGANIZER', 'STAFF', 'ADMIN'])
export type Role = z.infer<typeof Role>

export const TierKey = z.enum(['vip', 'premium', 'enclosure', 'standard', 'general', 'ga'])

export const User = z.object({
  id: z.number(),
  fullName: z.string(),
  email: z.string(),
  role: Role,
  /** Organizers: the brand they trade as. */
  orgName: opt(z.string()),
})
export type User = z.infer<typeof User>

export const AuthResponse = z.object({
  user: User,
  token: opt(z.string()),
})
export type AuthResponse = z.infer<typeof AuthResponse>

export const ApiErrorBody = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    field: z.string().nullish(),
  }),
})

export const Category = z.enum([
  'cricket',
  'football',
  'concert',
  'theatre',
  'festival',
  'comedy',
  'talk',
  'sports',
  'nightlife',
  'food',
  'tech',
  'art',
  'workshop',
  'campus',
])
export type Category = z.infer<typeof Category>

export const Tier = z.object({
  tierKey: TierKey,
  name: z.string(),
  /** Paisa. */
  price: z.number().int().nonnegative(),
  cap: z.number().int().positive().nullish(),
  perks: z.string().nullish(),
  visibility: TierExtras.shape.visibility.nullish(),
})
export type Tier = z.infer<typeof Tier>

export const Event = z.object({
  id: z.number(),
  title: z.string(),
  subtitle: z.string(),
  category: Category,
  city: z.string(),
  venueId: z.number(),
  venueName: z.string(),
  venueKind: z.enum(['stadium', 'arena', 'theatre', 'ground', 'hall']),
  startsAt: z.string(),
  status: z.enum(['DRAFT', 'PENDING', 'PUBLISHED', 'CANCELLED', 'COMPLETED']),
  posterHue: z.number(),
  tiers: z.array(Tier),
  priceFrom: z.number(),
  priceTo: z.number(),
  seatsLeft: z.number(),
  capacity: z.number(),
  /** An uploaded poster (organizer studio). Without one the card draws a generated poster. */
  posterUrl: z.string().nullish(),
  description: opt(z.string()),
  /** Who runs the event, as shown to customers. */
  organizerName: opt(z.string()),
  /** Picked for the landing page. */
  featured: opt(z.boolean()),
  organizerId: z.number().nullish(),
  /** Lineup, policies, FAQs… Older events may have none. */
  details: EventDetails.nullish(),
  venueInfo: VenueInfo.nullish(),
  /** The organizer stopped sales for now. */
  salesPaused: z.boolean().nullish(),
  cancelReason: z.string().nullish(),
})
export type Event = z.infer<typeof Event>

export const EventList = z.object({
  items: z.array(Event),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
})
export type EventList = z.infer<typeof EventList>

// Request bodies (shared with the forms, so client validation = what we send).
export const LoginBody = z.object({
  email: z.email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
})
export type LoginBody = z.infer<typeof LoginBody>

// Venue layout (ROADMAP §3). Fetched once per event and cached.
const Point = z.object({ x: z.number(), y: z.number() })

export const VenueLayout = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['stadium', 'arena', 'theatre', 'ground', 'hall']),
  bounds: z.object({ w: z.number(), h: z.number() }),
  assets: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['pitch', 'field', 'stage', 'screen', 'gate', 'label']),
      path: z.string(),
      label: opt(z.string()),
      labelAt: opt(Point),
    }),
  ),
  zones: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      tier: TierKey,
      path: z.string(),
      standing: z.boolean(),
      capacity: z.number().int().positive(),
      level: opt(z.union([z.literal(1), z.literal(2), z.literal(3)])),
      labelAt: opt(Point),
      focus: opt(Point),
      rows: z.array(
        z.object({
          label: z.string(),
          seats: z.array(
            z.object({
              id: z.string(),
              label: z.string(),
              x: z.number(),
              y: z.number(),
              col: z.number().int(),
              accessible: opt(z.boolean()),
            }),
          ),
          focus: opt(Point),
        }),
      ),
    }),
  ),
})

export const SeatStatus = z.enum(['available', 'held', 'sold', 'blocked'])

/**
 * Live seat status. `full: true` = a complete snapshot (seats not listed are available);
 * `full: false` = only what changed since `?since=version`, including seats freed again.
 */
export const SeatStatusResponse = z.object({
  version: z.number().int(),
  full: z.boolean(),
  seats: z.record(z.string(), SeatStatus),
  zones: z.record(z.string(), z.object({ left: z.number().int(), capacity: z.number().int() })),
})
export type SeatStatusResponse = z.infer<typeof SeatStatusResponse>

// ── Booking (phase 4): holds, checkout, bookings, tickets ────────────────────────────

export const EventSummary = z.object({
  id: z.number(),
  title: z.string(),
  subtitle: z.string(),
  category: Category,
  startsAt: z.string(),
  venueName: z.string(),
  city: z.string(),
  posterHue: z.number(),
  /** An uploaded poster, when the organizer added one. */
  posterUrl: z.string().nullish(),
  status: Event.shape.status,
})
export type EventSummary = z.infer<typeof EventSummary>

export const HoldItem = z.object({
  /** null for standing tickets. */
  seatId: z.string().nullable(),
  seatLabel: z.string().nullable(),
  row: z.string().nullable(),
  zoneId: z.string(),
  zoneName: z.string(),
  tierKey: TierKey,
  tierName: z.string(),
  qty: z.number().int().positive(),
  /** Paisa. */
  unitPrice: z.number().int().nonnegative(),
})
export type HoldItem = z.infer<typeof HoldItem>

export const Hold = z.object({
  holdId: z.string(),
  requestId: z.string(),
  eventId: z.number(),
  status: z.enum(['ACTIVE', 'RELEASED', 'EXPIRED', 'CONVERTED']),
  holdUntil: z.string(),
  /** The server's clock when it answered, so the countdown can correct for drift. */
  serverNow: z.string(),
  items: z.array(HoldItem),
  subtotal: z.number().int(),
  event: EventSummary,
})
export type Hold = z.infer<typeof Hold>

export const PromoResult = z.object({
  code: z.string(),
  kind: z.enum(['PERCENT', 'FIXED']),
  amount: z.number(),
  discount: z.number().int(),
})
export type PromoResult = z.infer<typeof PromoResult>

export const Attendee = z.object({
  fullName: z.string().trim().min(2, 'Enter the attendee’s full name.').max(80),
  email: z.email('Enter a valid email address.'),
  phone: z
    .string()
    .trim()
    .regex(/^(\+92|0)3\d{9}$/, 'Use a Pakistani mobile number, e.g. 03001234567.'),
})
export type Attendee = z.infer<typeof Attendee>

export const PaymentToken = z.enum(['tok_ok', 'tok_decline', 'tok_timeout'])
export type PaymentToken = z.infer<typeof PaymentToken>

/** The attendee as stored on a booking (read back without the form's input rules). */
export const AttendeeView = z.object({
  fullName: z.string(),
  email: z.string(),
  phone: z.string(),
})

export const BookingBody = z.object({
  clientRequestId: z.string(),
  holdId: z.string(),
  eventId: z.number(),
  attendee: Attendee,
  promoCode: z.string().nullable(),
  paymentToken: PaymentToken,
})
export type BookingBody = z.infer<typeof BookingBody>

export const Ticket = z.object({
  id: z.number(),
  code: z.string(),
  bookingId: z.number(),
  bookingRef: z.string(),
  status: z.enum(['VALID', 'USED', 'CANCELLED']),
  seatLabel: z.string().nullable(),
  row: z.string().nullable(),
  zoneName: z.string(),
  tierKey: TierKey,
  tierName: z.string(),
  price: z.number(),
  holderName: z.string(),
  issuedAt: z.string(),
  usedAt: z.string().nullable(),
  qrPayload: z.string(),
  event: EventSummary,
})
export type Ticket = z.infer<typeof Ticket>

export const Booking = z.object({
  id: z.number(),
  ref: z.string(),
  clientRequestId: z.string(),
  status: z.enum(['CONFIRMED', 'CANCELLED', 'REFUNDED']),
  eventId: z.number(),
  event: EventSummary,
  attendee: AttendeeView,
  items: z.array(HoldItem),
  subtotal: z.number(),
  discount: z.number(),
  total: z.number(),
  promoCode: z.string().nullable(),
  createdAt: z.string(),
  cancelledAt: z.string().nullable(),
  canCancel: z.boolean(),
  cancelBlockedReason: z.string().nullable(),
  /** Paisa already given back (organizer refunds, or a cancelled event). */
  refundedAmount: opt(z.number()),
  refundPolicy: opt(RefundPolicy),
  /** Why the organizer refunded it, if they did. */
  refundReason: opt(z.string()),
  source: opt(z.enum(['ONLINE', 'COMP'])),
  tickets: z.array(Ticket),
  /** true when this is the saved result of an earlier request with the same id. */
  replayed: z.boolean(),
})
export type Booking = z.infer<typeof Booking>

export const BookingList = z.object({ items: z.array(Booking) })
export const TicketList = z.object({ items: z.array(Ticket) })

// ── Reviews (MongoDB `reviews` collection) ──────────────────────────────────────────

export const ReviewBody = z.object({
  rating: z.number().int().min(1, 'Pick a star rating.').max(5),
  title: z.string().trim().min(3, 'Give it a short title (3+ characters).').max(80),
  body: z.string().trim().min(10, 'Say a little more (10+ characters).').max(1000),
  tags: z.array(z.string().trim().min(1).max(20)).max(5).default([]),
})
export type ReviewBody = z.input<typeof ReviewBody>

export const Review = z.object({
  _id: z.string(),
  eventId: z.number(),
  userId: z.number(),
  userName: z.string(),
  rating: z.number(),
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
  createdAt: z.string(),
})
export type Review = z.infer<typeof Review>

export const ReviewList = z.object({
  items: z.array(Review),
  count: z.number(),
  /** 0 when there are no reviews (a Mongo $avg over nothing is null: that reads as 0 too). */
  average: z
    .number()
    .nullable()
    .transform((v) => v ?? 0),
  breakdown: z.array(z.number()).length(5),
  canReview: z.boolean(),
  reason: z.string().nullable(),
})
export type ReviewList = z.infer<typeof ReviewList>

// ── Audit log (admin) ────────────────────────────────────────────────────────────────

export const AuditRow = z.object({
  id: z.number(),
  actorId: z.number().nullable(),
  actorName: z.string(),
  action: z.string(),
  entity: z.string(),
  entityId: z.string().nullable(),
  clientRequestId: z.string().nullable(),
  details: z.string(),
  createdAt: z.string(),
})
export type AuditRow = z.infer<typeof AuditRow>
export const AuditList = z.object({ items: z.array(AuditRow) })

// ── Organizer studio ─────────────────────────────────────────────────────────────────

export const VenueKind = z.enum(['stadium', 'arena', 'theatre', 'ground', 'hall'])
export type VenueKind = z.infer<typeof VenueKind>

const dateString = (msg: string) =>
  z.string().refine((s) => s !== '' && !Number.isNaN(new Date(s).getTime()), msg)

/** Max length of an uploaded poster as a data URL (~1 MB file). */
export const POSTER_MAX_CHARS = 1_400_000

/**
 * The event create/edit body. The studio form and the server validate with this same
 * schema, so a rule only lives in one place. Prices are paisa on the wire.
 */
export const EventFormBody = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Give the event a title (at least 3 characters).')
      .max(80, 'Keep the title under 80 characters.'),
    subtitle: z
      .string()
      .trim()
      .min(3, 'Add a short subtitle.')
      .max(100, 'Keep the subtitle under 100 characters.'),
    description: z
      .string()
      .trim()
      .min(20, 'Describe the event in at least 20 characters.')
      .max(2000, 'Keep the description under 2000 characters.'),
    category: Category,
    startsAt: dateString('Pick when the event starts.'),
    endsAt: dateString('Pick when the event ends.'),
    saleStart: dateString('Pick when ticket sales open.'),
    saleEnd: dateString('Pick when ticket sales close.'),
    maxPerOrder: z
      .number()
      .int()
      .min(1, 'At least 1 ticket per order.')
      .max(6, 'At most 6 tickets per order.'),
    posterHue: z.number().int().min(0).max(359),
    posterUrl: z
      .string()
      .startsWith('data:image/', 'The poster must be an image.')
      .max(POSTER_MAX_CHARS, 'The poster must be under 1 MB.')
      .nullable(),
    venue: z.discriminatedUnion('mode', [
      z.object({
        mode: z.literal('existing'),
        venueId: z.number({ message: 'Pick a venue.' }).int().positive('Pick a venue.'),
      }),
      z.object({
        mode: z.literal('custom'),
        kind: VenueKind,
        name: z.string().trim().min(3, 'Name the venue (at least 3 characters).').max(80),
        city: z.string().trim().min(2, 'Which city is the venue in?').max(40),
        params: z.record(z.string(), z.unknown()),
        info: VenueInfo,
      }),
    ]),
    details: EventDetails,
    tiers: z
      .array(
        z.object({
          tierKey: TierKey,
          name: z.string().trim().min(2, 'Name this tier.').max(40),
          price: z
            .number({ message: 'Enter a price.' })
            .int('Use whole rupees.')
            .positive('Price must be above zero.')
            .max(100_000_000, 'That price is too high.'),
          ...TierExtras.shape,
        }),
      )
      .min(1, 'Add at least one ticket tier.'),
  })
  .superRefine((v, ctx) => {
    const t = (s: string) => new Date(s).getTime()
    if (t(v.startsAt) <= Date.now())
      ctx.addIssue({
        code: 'custom',
        path: ['startsAt'],
        message: 'The event must start in the future.',
      })
    if (t(v.endsAt) <= t(v.startsAt))
      ctx.addIssue({
        code: 'custom',
        path: ['endsAt'],
        message: 'The event must end after it starts.',
      })
    if (t(v.saleEnd) <= t(v.saleStart))
      ctx.addIssue({
        code: 'custom',
        path: ['saleEnd'],
        message: 'Sales must close after they open.',
      })
    if (t(v.saleEnd) > t(v.startsAt))
      ctx.addIssue({
        code: 'custom',
        path: ['saleEnd'],
        message: 'Sales must close before the event starts.',
      })
    checkDetails(v.details, v, (path, message) => ctx.addIssue({ code: 'custom', path, message }))
    const keys = v.tiers.map((x) => x.tierKey)
    if (new Set(keys).size !== keys.length)
      ctx.addIssue({
        code: 'custom',
        path: ['tiers'],
        message: 'Each tier can only be listed once.',
      })
  })
export type EventFormBody = z.infer<typeof EventFormBody>

export const StudioEvent = Event.extend({
  description: z.string(),
  endsAt: z.string(),
  saleStart: z.string(),
  saleEnd: z.string(),
  maxPerOrder: z.number(),
  rejectReason: z.string().nullable(),
  createdAt: z.string(),
  organizerId: z.number(),
  organizerName: z.string(),
  ticketsSold: z.number(),
  revenue: z.number(),
  checkedIn: z.number(),
  /** Venue and tiers are fixed once the event is published. */
  venueLocked: z.boolean(),
  /** Paisa refunded so far. */
  refunded: z.number().nullish(),
  comps: z.number().nullish(),
})
export type StudioEvent = z.infer<typeof StudioEvent>
export const StudioEventList = z.object({ items: z.array(StudioEvent) })

export const StudioVenue = z.object({
  id: z.number(),
  name: z.string(),
  kind: VenueKind,
  city: z.string(),
  capacity: z.number(),
  tierKeys: z.array(TierKey),
  info: opt(VenueInfo),
  /** Set for venues an organizer built and owns; they can edit them. */
  ownerId: opt(z.number()),
  params: opt(z.record(z.string(), z.unknown())),
  /** How many events use this venue. */
  events: opt(z.number()),
})
export type StudioVenue = z.infer<typeof StudioVenue>
export const StudioVenueList = z.object({ items: z.array(StudioVenue) })

const StatBox = z.object({ value: z.number(), changePct: z.number().nullable() })
export const StudioStats = z.object({
  days: z.number(),
  stats: z.object({
    ticketsSold: StatBox,
    revenue: StatBox,
    occupancyPct: StatBox,
    checkIns: StatBox,
  }),
  daily: z.array(z.object({ day: z.string(), tickets: z.number(), revenue: z.number() })),
  upcoming: z.array(StudioEvent),
})
export type StudioStats = z.infer<typeof StudioStats>

// The four course reports, shaped like the Oracle window-function query output.
export const RunningTotalRow = z.object({
  eventId: z.number(),
  eventTitle: z.string(),
  day: z.string(),
  revenue: z.number(),
  runningRevenue: z.number(),
})
export const MovingAvgRow = z.object({
  day: z.string(),
  tickets: z.number(),
  movingAvg7: z.number(),
})
export const TierRankRow = z.object({
  eventId: z.number(),
  eventTitle: z.string(),
  tierKey: TierKey,
  tierName: z.string(),
  revenue: z.number(),
  tickets: z.number(),
  rnk: z.number(),
})
export const TrendRow = z.object({
  eventId: z.number(),
  eventTitle: z.string(),
  day: z.string(),
  tickets: z.number(),
  prevTickets: z.number(),
  delta: z.number(),
  direction: z.enum(['UP', 'DOWN', 'FLAT']),
})
export const Report = z.discriminatedUnion('type', [
  z.object({ type: z.literal('running-total'), sql: z.string(), rows: z.array(RunningTotalRow) }),
  z.object({ type: z.literal('moving-avg'), sql: z.string(), rows: z.array(MovingAvgRow) }),
  z.object({ type: z.literal('tier-rank'), sql: z.string(), rows: z.array(TierRankRow) }),
  z.object({ type: z.literal('trend'), sql: z.string(), rows: z.array(TrendRow) }),
])
export type Report = z.infer<typeof Report>
export type ReportType = Report['type']

export const AttendeeRow = z.object({
  /** The booking id, for refunds and details. Synthetic history rows have none. */
  id: opt(z.number()),
  ref: z.string(),
  name: z.string(),
  email: z.string(),
  tierKey: TierKey,
  tierName: z.string(),
  qty: z.number(),
  total: z.number(),
  status: z.enum(['CONFIRMED', 'CANCELLED', 'REFUNDED']),
  checkedIn: z.number(),
  refundedAmount: opt(z.number()),
  source: opt(z.enum(['ONLINE', 'COMP'])),
  createdAt: z.string(),
  /** Mock only: a made-up history row. The real backend can leave it out. */
  synthetic: z.boolean().default(false),
})
export type AttendeeRow = z.infer<typeof AttendeeRow>
export const AttendeeList = z.object({
  items: z.array(AttendeeRow),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  summary: z.object({
    bookings: z.number(),
    tickets: z.number(),
    revenue: z.number(),
    checkedIn: z.number(),
  }),
})
export type AttendeeList = z.infer<typeof AttendeeList>

// ── Gate ─────────────────────────────────────────────────────────────────────────────

export const ScanResult = z.enum(['ACCEPTED', 'DUPLICATE', 'REJECTED'])
export type ScanResult = z.infer<typeof ScanResult>

export const ScanResponse = z.object({
  result: ScanResult,
  reason: z.string(),
  ticket: Ticket.nullable(),
  scannedAt: z.string(),
  /** For a DUPLICATE: when the ticket was first let in. */
  firstScannedAt: z.string().nullable(),
})
export type ScanResponse = z.infer<typeof ScanResponse>

export const GateEvent = z.object({
  id: z.number(),
  title: z.string(),
  subtitle: z.string(),
  category: Category,
  startsAt: z.string(),
  venueName: z.string(),
  city: z.string(),
  posterHue: z.number(),
  tickets: z.number(),
  checkedIn: z.number(),
  posterUrl: z.string().nullish(),
})
export type GateEvent = z.infer<typeof GateEvent>
export const GateEventList = z.object({ items: z.array(GateEvent) })

export const ScanRow = z.object({
  id: z.number(),
  ticketCode: z.string(),
  result: ScanResult,
  reason: z.string(),
  holderName: z.string().nullable(),
  seat: z.string().nullable(),
  tierKey: TierKey.nullable(),
  staffName: z.string(),
  scannedAt: z.string(),
})
export type ScanRow = z.infer<typeof ScanRow>
export const ScanList = z.object({ items: z.array(ScanRow) })

// ── Admin ────────────────────────────────────────────────────────────────────────────

export const AdminUser = User.extend({
  status: z.enum(['ACTIVE', 'DISABLED']),
  bookings: z.number(),
  events: z.number(),
})
export type AdminUser = z.infer<typeof AdminUser>
export const AdminUserList = z.object({ items: z.array(AdminUser) })

export const AdminUserPatch = z.object({
  role: Role.optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
})
export type AdminUserPatch = z.infer<typeof AdminUserPatch>

export const AdminStats = z.object({
  usersByRole: z.record(Role, z.number()),
  disabledUsers: z.number(),
  events: z.object({
    draft: z.number(),
    pending: z.number(),
    published: z.number(),
    completed: z.number(),
  }),
  ticketsSold30d: z.number(),
  revenue30d: z.number(),
  bookingsToday: z.number(),
  checkInsToday: z.number(),
  daily: z.array(z.object({ day: z.string(), tickets: z.number(), revenue: z.number() })),
})
export type AdminStats = z.infer<typeof AdminStats>

export const RejectBody = z.object({
  reason: z.string().trim().min(5, 'Tell the organizer why (at least 5 characters).').max(300),
})

// ── Organizer profiles and booking management ───────────────────────────────────────

export const OrganizerProfile = z.object({
  userId: z.number(),
  fullName: z.string(),
  email: z.string(),
  orgName: z.string(),
  orgType: OrganizerType,
  phone: z.string(),
  city: z.string(),
  website: z.string(),
  bio: z.string(),
  ownsVenue: z.boolean(),
  logoUrl: z.string().nullable(),
  payout: z.object({ bank: z.string(), accountTitle: z.string(), last4: z.string() }).nullable(),
  createdAt: z.string(),
  /** Onboarding checklist. */
  steps: z.object({
    profile: z.boolean(),
    venue: z.boolean(),
    event: z.boolean(),
    payout: z.boolean(),
  }),
})
export type OrganizerProfile = z.infer<typeof OrganizerProfile>

export const OrganizerPublic = z.object({
  id: z.number(),
  orgName: z.string(),
  orgType: OrganizerType,
  city: z.string(),
  bio: z.string(),
  website: z.string(),
  logoUrl: z.string().nullable(),
  since: z.string(),
  eventsHosted: z.number(),
  ticketsSold: z.number(),
  upcoming: z.array(Event),
  past: z.array(Event),
})
export type OrganizerPublic = z.infer<typeof OrganizerPublic>

export const RefundRow = z.object({
  id: z.number(),
  amount: z.number(),
  reason: z.string(),
  byName: z.string(),
  createdAt: z.string(),
})

export const ManagedBooking = z.object({
  id: z.number(),
  ref: z.string(),
  status: z.enum(['CONFIRMED', 'CANCELLED', 'REFUNDED']),
  source: z.enum(['ONLINE', 'COMP']),
  attendee: AttendeeView,
  items: z.array(HoldItem),
  subtotal: z.number(),
  discount: z.number(),
  total: z.number(),
  refundedAmount: z.number(),
  promoCode: z.string().nullable(),
  createdAt: z.string(),
  cancelledAt: z.string().nullable(),
  note: z.string().nullable(),
  tickets: z.array(
    z.object({
      code: z.string(),
      status: Ticket.shape.status,
      seat: z.string(),
      tierName: z.string(),
      usedAt: z.string().nullable(),
    }),
  ),
  refunds: z.array(RefundRow),
})
export type ManagedBooking = z.infer<typeof ManagedBooking>

export const TierBreakdown = z.object({
  tierKey: TierKey,
  name: z.string(),
  price: z.number(),
  cap: z.number().nullable(),
  capacity: z.number(),
  sold: z.number(),
  comps: z.number(),
  blocked: z.number(),
  revenue: z.number(),
})
export const SeatBlock = z.object({
  id: z.number(),
  label: z.string(),
  zoneId: z.string(),
  zoneName: z.string(),
  seats: z.number(),
  createdAt: z.string(),
})
export type SeatBlock = z.infer<typeof SeatBlock>

export const StudioPromo = z.object({
  id: z.number(),
  code: z.string(),
  eventId: z.number().nullable(),
  kind: z.enum(['PERCENT', 'FIXED']),
  amount: z.number(),
  usageLimit: z.number(),
  usedCount: z.number(),
  validFrom: z.string(),
  validTo: z.string(),
  active: z.boolean(),
  /** Paisa off given so far. */
  discountGiven: z.number(),
})
export type StudioPromo = z.infer<typeof StudioPromo>

export const Announcement = z.object({
  id: z.number(),
  eventId: z.number(),
  eventTitle: z.string(),
  title: z.string(),
  body: z.string(),
  fromName: z.string(),
  sentTo: z.number(),
  createdAt: z.string(),
})
export type Announcement = z.infer<typeof Announcement>
export const AnnouncementList = z.object({ items: z.array(Announcement) })

export const Payout = z.object({
  eventId: z.number(),
  eventTitle: z.string(),
  startsAt: z.string(),
  eventStatus: Event.shape.status,
  status: z.enum(['SCHEDULED', 'PAID', 'NONE']),
  tickets: z.number(),
  gross: z.number(),
  refunds: z.number(),
  platformFee: z.number(),
  processingFee: z.number(),
  net: z.number(),
  /** When it was (or will be) paid: 3 days after the event. */
  payDate: z.string().nullable(),
})
export type Payout = z.infer<typeof Payout>
export const PayoutList = z.object({
  items: z.array(Payout),
  totals: z.object({ gross: z.number(), net: z.number(), paid: z.number(), scheduled: z.number() }),
  account: z.object({ bank: z.string(), accountTitle: z.string(), last4: z.string() }).nullable(),
})
export type PayoutList = z.infer<typeof PayoutList>

export const EventOverview = z.object({
  event: StudioEvent,
  tiers: z.array(TierBreakdown),
  blocks: z.array(SeatBlock),
  zones: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      tierKey: TierKey,
      standing: z.boolean(),
      free: z.number(),
    }),
  ),
  payout: Payout,
  promos: z.array(StudioPromo),
  announcements: z.array(Announcement),
})
export type EventOverview = z.infer<typeof EventOverview>

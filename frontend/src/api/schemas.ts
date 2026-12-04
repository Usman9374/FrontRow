import { z } from 'zod'

// The API contract (docs/ORACLE_HANDOFF.md#api-contract). Every response is parsed
// through these, so a backend that drifts from the contract fails loudly in dev.

export const Role = z.enum(['CUSTOMER', 'ORGANIZER', 'STAFF', 'ADMIN'])
export type Role = z.infer<typeof Role>

export const TierKey = z.enum(['vip', 'premium', 'enclosure', 'standard', 'general', 'ga'])

export const User = z.object({
  id: z.number(),
  fullName: z.string(),
  email: z.string(),
  role: Role,
})
export type User = z.infer<typeof User>

export const AuthResponse = z.object({
  user: User,
  token: z.string().optional(),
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
])
export type Category = z.infer<typeof Category>

export const Tier = z.object({
  tierKey: TierKey,
  name: z.string(),
  /** Paisa. */
  price: z.number().int().nonnegative(),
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

export const RegisterBody = z.object({
  fullName: z.string().trim().min(2, 'Tell us your name (at least 2 characters).').max(80),
  email: z.email('Enter a valid email address.'),
  password: z
    .string()
    .min(8, 'Use at least 8 characters.')
    .regex(/[0-9]/, 'Include at least one number.'),
})
export type RegisterBody = z.infer<typeof RegisterBody>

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
      label: z.string().optional(),
      labelAt: Point.optional(),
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
      level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
      labelAt: Point.optional(),
      focus: Point.optional(),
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
              accessible: z.boolean().optional(),
            }),
          ),
          focus: Point.optional(),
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
  status: z.enum(['CONFIRMED', 'CANCELLED']),
  eventId: z.number(),
  event: EventSummary,
  attendee: Attendee,
  items: z.array(HoldItem),
  subtotal: z.number(),
  discount: z.number(),
  total: z.number(),
  promoCode: z.string().nullable(),
  createdAt: z.string(),
  cancelledAt: z.string().nullable(),
  canCancel: z.boolean(),
  cancelBlockedReason: z.string().nullable(),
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
  average: z.number(),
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

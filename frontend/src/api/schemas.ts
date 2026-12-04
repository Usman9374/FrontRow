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

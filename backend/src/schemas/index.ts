import { z } from 'zod'
import { checkDetails, EventDetails, TierExtras, VenueInfo } from './organizer.contract.js'

// Host sign-up, event details and the booking-management bodies are shared with the
// frontend byte for byte (organizer.contract.ts).
export * from './organizer.contract.js'

export const Role = z.enum(['CUSTOMER', 'ORGANIZER', 'STAFF', 'ADMIN'])
export type Role = z.infer<typeof Role>

export const TierKey = z.enum(['vip', 'premium', 'enclosure', 'standard', 'general', 'ga'])
export type TierKey = z.infer<typeof TierKey>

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

export const VenueKind = z.enum(['stadium', 'arena', 'theatre', 'ground', 'hall'])
export type VenueKind = z.infer<typeof VenueKind>

export const LoginBody = z.object({
  email: z.email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
})

export const HoldBody = z.object({
  eventId: z.number().int(),
  seatIds: z.array(z.string()).default([]),
  standing: z.array(z.object({ zoneId: z.string(), qty: z.number().int().positive() })).default([]),
  requestId: z.string().min(8),
})

export const PromoValidateBody = z.object({
  code: z.string().trim().min(1),
  eventId: z.number().int(),
  subtotal: z.number(),
})

export const BookingBody = z.object({
  clientRequestId: z.uuid('client_request_id must be a UUID.'),
  holdId: z.string(),
  eventId: z.number().int(),
  attendee: z.object({
    fullName: z.string().trim().min(2, 'Enter the attendee’s full name.').max(80),
    email: z.email('Enter a valid email address.'),
    phone: z
      .string()
      .trim()
      .regex(/^(\+92|0)3\d{9}$/, 'Use a Pakistani mobile number, e.g. 03001234567.'),
  }),
  promoCode: z.string().trim().toUpperCase().nullish(),
  paymentToken: z.enum(['tok_ok', 'tok_decline', 'tok_timeout']),
})
export type BookingBody = z.infer<typeof BookingBody>

export const ReviewBody = z.object({
  rating: z.number().int().min(1, 'Pick a star rating.').max(5),
  title: z.string().trim().min(3, 'Give it a short title (3+ characters).').max(80),
  body: z.string().trim().min(10, 'Say a little more (10+ characters).').max(1000),
  tags: z.array(z.string().trim().min(1).max(20)).max(5).default([]),
})

export const POSTER_MAX_CHARS = 1_400_000

const dateString = (msg: string) =>
  z.string().refine((s) => s !== '' && !Number.isNaN(new Date(s).getTime()), msg)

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

export const ScanBody = z.object({
  ticketCode: z.string().trim().min(1, 'Enter a ticket code.').max(200),
  eventId: z.number().int(),
})

export const AdminUserPatch = z.object({
  role: Role.optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
})

export const RejectBody = z.object({
  reason: z.string().trim().min(5, 'Tell the organizer why (at least 5 characters).').max(300),
})

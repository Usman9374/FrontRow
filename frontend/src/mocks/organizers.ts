// Organizer profiles for the mock: the seed hosts plus anyone who signed up as a host.

import { db } from './db'
import { SEED_ORGANIZERS } from './seedDetails'
import { saveStudio, studio, type OrganizerRow } from './studio'

const DAY = 86_400_000

function fromSeed(userId: number): OrganizerRow | null {
  const s = SEED_ORGANIZERS.find((o) => o.userId === userId)
  if (!s) return null
  return {
    userId,
    orgName: s.orgName,
    orgType: s.orgType,
    phone: s.phone,
    city: s.city,
    website: s.website,
    bio: s.bio,
    ownsVenue: s.ownsVenue,
    logoUrl: null,
    payout: s.payout,
    createdAt: Date.now() - s.since * DAY,
  }
}

/** The profile for an organizer; one is made from the account for hosts with none yet. */
export function organizerProfile(userId: number): OrganizerRow | null {
  const saved = studio.organizers.find((o) => o.userId === userId)
  if (saved) return saved
  const seeded = fromSeed(userId)
  if (seeded) return seeded
  const u = db.users.find((x) => x.id === userId)
  if (!u || u.role !== 'ORGANIZER') return null
  return {
    userId,
    orgName: u.fullName,
    orgType: 'PROMOTER',
    phone: '',
    city: '',
    website: '',
    bio: '',
    ownsVenue: false,
    logoUrl: null,
    payout: null,
    createdAt: Date.now(),
  }
}

export function saveOrganizer(row: OrganizerRow) {
  const i = studio.organizers.findIndex((o) => o.userId === row.userId)
  if (i >= 0) studio.organizers[i] = row
  else studio.organizers.push(row)
  saveStudio()
}

export const brandOf = (userId: number) =>
  organizerProfile(userId)?.orgName ??
  db.users.find((u) => u.id === userId)?.fullName ??
  'Organizer'

/** The signed-in user as the API returns it, with the brand for organizers. */
export function userView(u: (typeof db.users)[number]) {
  return {
    id: u.id,
    fullName: u.fullName,
    email: u.email,
    role: u.role,
    orgName: u.role === 'ORGANIZER' ? brandOf(u.id) : null,
  }
}

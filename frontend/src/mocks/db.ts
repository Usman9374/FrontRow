// In-memory store that stands in for Oracle during development.
// Events reset on every reload (repeatable demos). Sessions and newly registered
// users are kept in localStorage so a refresh doesn't sign you out.

import { buildSeedEvents, seedUsers, seedVenues, type DbUser } from './seed'

const KEY = 'frontrow.mockdb'

interface Persisted {
  sessions: [string, number][]
  extraUsers: DbUser[]
  nextUserId: number
  /** userId → saved event ids (Oracle: FAVOURITES(user_id, event_id)). */
  favourites?: [number, number[]][]
  /** Admin changes to seed accounts (role, status). Registered users are saved whole above. */
  userOverrides?: [number, Pick<DbUser, 'role' | 'status'>][]
}

function load(): Persisted {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw) as Persisted
  } catch {
    /* corrupt or unavailable storage: start clean */
  }
  return { sessions: [], extraUsers: [], nextUserId: 100 }
}

const saved = load()

/** Saved events for a fresh demo: Usman and Ayesha already have a few. */
const SEED_FAVOURITES: [number, number[]][] = [
  [6, [120, 123, 133, 147, 116, 126]],
  [1, [110, 130, 141]],
]

function seedUsersWithOverrides(): DbUser[] {
  const overrides = new Map(saved.userOverrides ?? [])
  return structuredClone(seedUsers).map((u) => ({ ...u, ...overrides.get(u.id) }))
}

export const db = {
  users: [...seedUsersWithOverrides(), ...saved.extraUsers] as DbUser[],
  venues: structuredClone(seedVenues),
  events: buildSeedEvents(),
  /** token → userId. Real backend: JWT or an httpOnly session cookie. */
  sessions: new Map<string, number>(saved.sessions),
  nextUserId: saved.nextUserId,
  favourites: new Map<number, Set<number>>(
    (saved.favourites ?? SEED_FAVOURITES).map(([u, ids]) => [u, new Set(ids)]),
  ),
}

// Another tab signed in, registered or changed a user: take its copy of these tables.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return
    try {
      const fresh = JSON.parse(e.newValue) as Persisted
      const overrides = new Map(fresh.userOverrides ?? [])
      const seedIds = new Set(seedUsers.map((u) => u.id))
      db.users = [
        ...structuredClone(seedUsers).map((u) => ({ ...u, ...overrides.get(u.id) })),
        ...fresh.extraUsers.filter((u) => !seedIds.has(u.id)),
      ]
      db.sessions = new Map(fresh.sessions)
      db.nextUserId = fresh.nextUserId
      db.favourites = new Map((fresh.favourites ?? []).map(([u, ids]) => [u, new Set(ids)]))
    } catch {
      /* ignore a half-written value */
    }
  })

export function persist() {
  const seedIds = new Set(seedUsers.map((u) => u.id))
  const userOverrides: Persisted['userOverrides'] = seedUsers.flatMap((s) => {
    const u = db.users.find((x) => x.id === s.id)!
    return u.role !== s.role || u.status !== s.status
      ? [[u.id, { role: u.role, status: u.status }] as [number, Pick<DbUser, 'role' | 'status'>]]
      : []
  })
  const data: Persisted = {
    userOverrides,
    sessions: [...db.sessions],
    extraUsers: db.users.filter((u) => !seedIds.has(u.id)),
    nextUserId: db.nextUserId,
    favourites: [...db.favourites].map(([u, ids]) => [u, [...ids]]),
  }
  localStorage.setItem(KEY, JSON.stringify(data))
}

export const publicUser = (u: DbUser) => ({
  id: u.id,
  fullName: u.fullName,
  email: u.email,
  role: u.role,
})

export function newToken() {
  return 'mock.' + crypto.randomUUID()
}

// A tiny stand-in backend, with no dependencies: `npm run stub` (port 4000).
//
// What it's for:
//   1. Proving the frontend works with the mocks switched off (VITE_USE_MOCKS=false): the
//      dev proxy or CORS, the Bearer token, the error envelope and the response shapes.
//   2. A skeleton for the real backend to copy: the same paths, JSON shapes, status codes
//      and headers the frontend expects (docs/ORACLE_HANDOFF.md has the full contract).
//
// It only covers sign-in, the public event pages and the seat map (read-only). Everything
// else answers 501 NOT_IMPLEMENTED in the standard error shape, so the UI shows a toast.
// Data lives in memory and resets on restart. Demo password: frontrow123.

import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'

const PORT = Number(process.env.PORT ?? 4000)

// ── Data ─────────────────────────────────────────────────────────────────────────────

const users = [
  { id: 1, fullName: 'Ayesha Khan', email: 'customer@frontrow.test', role: 'CUSTOMER' },
  { id: 2, fullName: 'Bilal Ahmed', email: 'organizer@frontrow.test', role: 'ORGANIZER' },
  { id: 3, fullName: 'Sana Malik', email: 'staff@frontrow.test', role: 'STAFF' },
  { id: 4, fullName: 'Omar Farooq', email: 'admin@frontrow.test', role: 'ADMIN' },
]
const passwords = new Map(users.map((u) => [u.id, 'frontrow123']))
/** token → user id. A real backend would use a signed JWT or a session table. */
const sessions = new Map()

const inDays = (n, h = 19) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  d.setHours(h, 0, 0, 0)
  return d.toISOString() // always ISO 8601 with Z
}

/** A small hall: a VIP block in front of a standard block, facing a stage. */
function hallLayout(id) {
  const rect = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}Z`
  const block = (zoneId, prefix, rows, cols, x0, y0) =>
    Array.from({ length: rows }, (_, r) => ({
      label: String.fromCharCode(65 + r + (prefix === 'S' ? 2 : 0)),
      seats: Array.from({ length: cols }, (_, c) => ({
        id: `${zoneId}-${r + 1}-${c + 1}`, // seat ids are strings
        label: `${prefix}${r + 1}-${c + 1}`,
        x: x0 + c * 30,
        y: y0 + r * 30,
        col: c + 1,
      })),
    }))
  return {
    id: `venue-${id}`,
    name: 'Stub Hall',
    kind: 'hall',
    bounds: { w: 600, h: 420 },
    assets: [{ id: 'stage', kind: 'stage', path: rect(150, 20, 300, 50), label: 'Stage' }],
    zones: [
      {
        id: 'z-vip',
        name: 'Front Stalls',
        tier: 'vip',
        path: rect(160, 100, 280, 70),
        standing: false,
        capacity: 18,
        rows: block('z-vip', 'V', 2, 9, 180, 120),
      },
      {
        id: 'z-std',
        name: 'Rear Stalls',
        tier: 'standard',
        path: rect(130, 200, 340, 190),
        standing: false,
        capacity: 66,
        rows: block('z-std', 'S', 6, 11, 150, 220),
      },
    ],
  }
}

const events = [
  {
    id: 1,
    title: 'Stub Night Live',
    subtitle: 'Served by scripts/stub-api.mjs',
    category: 'concert',
    city: 'Lahore',
    venueId: 1,
    venueName: 'Stub Hall',
    venueKind: 'hall',
    startsAt: inDays(14),
    status: 'PUBLISHED',
    posterHue: 280,
    tiers: [
      { tierKey: 'vip', name: 'Front Stalls', price: 500000 }, // paisa: Rs 5,000
      { tierKey: 'standard', name: 'Rear Stalls', price: 200000 },
    ],
    priceFrom: 200000,
    priceTo: 500000,
    seatsLeft: 84,
    capacity: 84,
    posterUrl: null,
    description: 'If you can see this page, the frontend is talking to a real HTTP backend.',
  },
  {
    id: 2,
    title: 'Contract Check Comedy',
    subtitle: 'A second event, so the list has something to filter',
    category: 'comedy',
    city: 'Karachi',
    venueId: 1,
    venueName: 'Stub Hall',
    venueKind: 'hall',
    startsAt: inDays(30, 20),
    status: 'PUBLISHED',
    posterHue: 30,
    tiers: [
      { tierKey: 'vip', name: 'Front Stalls', price: 300000 },
      { tierKey: 'standard', name: 'Rear Stalls', price: 120000 },
    ],
    priceFrom: 120000,
    priceTo: 300000,
    seatsLeft: 84,
    capacity: 84,
    posterUrl: null,
    description: null, // a database NULL: the frontend accepts it
  },
]

// ── HTTP helpers ─────────────────────────────────────────────────────────────────────

function cors(req, res) {
  const origin = req.headers.origin
  if (!origin) return
  // Credentials mode needs the exact origin echoed back, never '*'.
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Vary', 'Origin')
  res.setHeader('Access-Control-Allow-Credentials', 'true')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, Accept, Idempotency-Key',
  )
  res.setHeader('Access-Control-Max-Age', '600')
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body)) // never an empty body, even for "nothing to say"
}

/** The one error shape the frontend understands. */
const fail = (res, status, code, message, field = null) =>
  send(res, status, { error: { code, message, field } })

async function readJson(req) {
  let raw = ''
  for await (const chunk of req) raw += chunk
  try {
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function currentUser(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')
  const id = m ? sessions.get(m[1]) : undefined
  return users.find((u) => u.id === id) ?? null
}

// ── Routes ───────────────────────────────────────────────────────────────────────────

const routes = [
  [
    'POST',
    /^\/api\/auth\/login$/,
    async (req, res) => {
      const body = await readJson(req)
      if (!body?.email) return fail(res, 422, 'VALIDATION', 'Enter your email.', 'email')
      const user = users.find((u) => u.email === String(body.email).toLowerCase())
      if (!user || passwords.get(user.id) !== body.password)
        return fail(res, 401, 'INVALID_CREDENTIALS', 'Wrong email or password.', 'password')
      const token = randomUUID()
      sessions.set(token, user.id)
      send(res, 200, { user, token })
    },
  ],
  [
    'POST',
    /^\/api\/auth\/register$/,
    async (req, res) => {
      const body = await readJson(req)
      const email = String(body?.email ?? '').toLowerCase()
      if (users.some((u) => u.email === email))
        return fail(res, 409, 'EMAIL_TAKEN', 'That email already has an account.', 'email')
      const user = { id: users.length + 1, fullName: body.fullName, email, role: 'CUSTOMER' }
      users.push(user)
      passwords.set(user.id, body.password)
      const token = randomUUID()
      sessions.set(token, user.id)
      send(res, 201, { user, token })
    },
  ],
  [
    'GET',
    /^\/api\/auth\/me$/,
    (req, res) => {
      const user = currentUser(req)
      if (!user) return fail(res, 401, 'UNAUTHENTICATED', 'Log in first.')
      send(res, 200, { user })
    },
  ],
  [
    'POST',
    /^\/api\/auth\/logout$/,
    (req, res) => {
      const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')
      if (m) sessions.delete(m[1])
      send(res, 200, { ok: true })
    },
  ],
  [
    'GET',
    /^\/api\/cities$/,
    (_req, res) => send(res, 200, { items: [...new Set(events.map((e) => e.city))].sort() }),
  ],
  [
    'GET',
    /^\/api\/events$/,
    (req, res) => {
      const p = new URL(req.url, 'http://x').searchParams
      const q = (p.get('q') ?? '').toLowerCase()
      const page = Math.max(1, Number(p.get('page') ?? 1))
      const pageSize = Math.min(50, Number(p.get('pageSize') ?? 12))
      const items = events.filter(
        (e) =>
          e.status === 'PUBLISHED' &&
          (!q || `${e.title} ${e.subtitle} ${e.venueName} ${e.city}`.toLowerCase().includes(q)) &&
          (!p.get('category') || e.category === p.get('category')) &&
          (!p.get('city') || e.city === p.get('city')),
      )
      send(res, 200, {
        items: items.slice((page - 1) * pageSize, page * pageSize),
        total: items.length,
        page,
        pageSize,
      })
    },
  ],
  [
    'GET',
    /^\/api\/events\/(\d+)$/,
    (_req, res, [id]) => {
      const e = events.find((x) => x.id === Number(id))
      if (!e) return fail(res, 404, 'NOT_FOUND', 'That event does not exist.')
      send(res, 200, e)
    },
  ],
  [
    'GET',
    /^\/api\/events\/(\d+)\/layout$/,
    (_req, res, [id]) => {
      if (!events.some((x) => x.id === Number(id)))
        return fail(res, 404, 'NOT_FOUND', 'That event does not exist.')
      send(res, 200, hallLayout(1))
    },
  ],
  [
    'GET',
    /^\/api\/events\/(\d+)\/seat-status$/,
    (_req, res) =>
      // Nothing sold in the stub: a full snapshot with no seats listed = all available.
      send(res, 200, {
        version: 1,
        full: true,
        seats: {},
        zones: { 'z-vip': { left: 18, capacity: 18 }, 'z-std': { left: 66, capacity: 66 } },
      }),
  ],
  [
    'GET',
    /^\/api\/events\/(\d+)\/reviews$/,
    (req, res) =>
      send(res, 200, {
        items: [],
        count: 0,
        average: null, // what Mongo's $avg gives over no documents: the frontend reads 0
        breakdown: [0, 0, 0, 0, 0],
        canReview: false,
        reason: currentUser(req) ? 'You can review once you’ve attended.' : null,
      }),
  ],
]

createServer(async (req, res) => {
  cors(req, res)
  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    return res.end()
  }
  const path = new URL(req.url, 'http://x').pathname
  const t0 = Date.now()
  res.on('finish', () =>
    console.log(`${req.method} ${req.url} → ${res.statusCode} (${Date.now() - t0} ms)`),
  )
  for (const [method, re, handler] of routes) {
    const m = re.exec(path)
    if (m && req.method === method) return handler(req, res, m.slice(1))
  }
  if (path.startsWith('/api/'))
    return fail(res, 501, 'NOT_IMPLEMENTED', `The stub backend doesn't do ${req.method} ${path}.`)
  fail(res, 404, 'NOT_FOUND', 'Not an API path.')
}).listen(PORT, () => {
  console.log(`FrontRow stub API on http://localhost:${PORT}/api`)
  console.log('Frontend: VITE_USE_MOCKS=false VITE_API_URL=/api npm run dev')
})

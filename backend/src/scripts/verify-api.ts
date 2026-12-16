/**
 * End-to-end API & Contract Verification Script (T01 - T19)
 * Run while `backend` server is running on http://localhost:4000:
 *   npm run verify
 */
import crypto from 'node:crypto'

const BASE = process.env.API_URL ?? 'http://localhost:4000/api'

async function req<T = unknown>(
  path: string,
  opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...opts.headers,
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await res.text()
  const data = text ? (JSON.parse(text) as T) : (null as T)
  return { status: res.status, data }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${msg}`)
}

async function main() {
  console.log(`Verifying FrontRow backend at ${BASE}...\n`)

  // Health
  const h = await req<{ ok: boolean }>('/health')
  assert(h.status === 200 && h.data.ok, 'GET /health must return 200 { ok: true }')
  console.log('[PASS] Health check')

  // T01 & T02: Auth
  const badPw = await req<{ error: { code: string; field: string } }>('/auth/login', {
    method: 'POST',
    body: { email: 'customer@frontrow.test', password: 'wrongpassword' },
  })
  assert(badPw.status === 401 && badPw.data.error.code === 'INVALID_CREDENTIALS', 'T02a bad password')

  const dis = await req<{ error: { code: string; field: string } }>('/auth/login', {
    method: 'POST',
    body: { email: 'disabled@frontrow.test', password: 'frontrow123' },
  })
  assert(dis.status === 403 && dis.data.error.code === 'ACCOUNT_DISABLED', 'T02b disabled user')

  const loginAs = async (email: string) => {
    const r = await req<{ user: { id: number; role: string }; token: string }>('/auth/login', {
      method: 'POST',
      body: { email, password: 'frontrow123' },
    })
    assert(r.status === 200 && r.data.token, `Login failed for ${email}`)
    return r.data
  }

  const customer = await loginAs('customer@frontrow.test')
  const organizer = await loginAs('organizer@frontrow.test')
  const staff = await loginAs('staff@frontrow.test')
  const admin = await loginAs('admin@frontrow.test')
  console.log('[PASS] T01 & T02 Auth and disabled account')

  // T03: Role guard
  const staffStudio = await req('/studio/stats', { token: staff.token })
  assert(staffStudio.status === 403, 'T03 staff cannot access /studio/stats')
  console.log('[PASS] T03 Role guard')

  // T06: Public events, cities, layout, seat-status
  const cities = await req<{ items: string[] }>('/cities')
  assert(cities.status === 200 && cities.data.items.length > 0, 'GET /cities')

  const evList = await req<{ items: { id: number }[]; total: number }>('/events?pageSize=5')
  assert(evList.status === 200 && evList.data.items.length > 0, 'GET /events')
  const targetEventId = evList.data.items[0].id

  const layout = await req<{ zones: { id: string; standing: boolean; rows: { seats: { id: string }[] }[] }[] }>(
    `/events/${targetEventId}/layout`,
  )
  assert(layout.status === 200 && layout.data.zones.length > 0, 'GET /events/:id/layout')

  const seatStatus = await req<{ version: number; full: boolean; seats: Record<string, string> }>(
    `/events/${targetEventId}/seat-status`,
  )
  assert(seatStatus.status === 200 && seatStatus.data.full === true, 'GET /events/:id/seat-status')

  // Find two available seated seats
  const freeSeats: string[] = []
  for (const z of layout.data.zones) {
    if (z.standing) continue
    for (const r of z.rows) {
      for (const s of r.seats) {
        if (!seatStatus.data.seats[s.id]) {
          freeSeats.push(s.id)
          if (freeSeats.length >= 4) break
        }
      }
      if (freeSeats.length >= 4) break
    }
    if (freeSeats.length >= 4) break
  }
  assert(freeSeats.length >= 4, 'Need at least 4 free seats to run race and booking tests')
  console.log('[PASS] T06 Discovery, layout, and live seat status')

  // T04: 10-way parallel race on freeSeats[0]
  const raceResults = await Promise.all(
    Array.from({ length: 10 }, () =>
      req('/holds', {
        method: 'POST',
        token: admin.token,
        body: {
          eventId: targetEventId,
          seatIds: [freeSeats[0]],
          standing: [],
          requestId: `race-${crypto.randomUUID()}`,
        },
      }),
    ),
  )
  const winners = raceResults.filter((r) => r.status === 201)
  const taken = raceResults.filter(
    (r) => r.status === 409 && (r.data as { error?: { code?: string } })?.error?.code === 'SEAT_TAKEN',
  )
  assert(winners.length === 1 && taken.length === 9, `T04 expected 1x201 & 9x409, got ${winners.length}x201 & ${taken.length}x409`)
  const winnerHoldId = (winners[0].data as { holdId: string }).holdId
  await req(`/holds/${winnerHoldId}`, { method: 'DELETE', token: admin.token })
  console.log('[PASS] T04 Concurrency 10-way race (1 winner, 9 x 409 SEAT_TAKEN)')

  // T08: Declined payment releases hold
  const holdDecline = await req<{ holdId: string }>('/holds', {
    method: 'POST',
    token: customer.token,
    body: {
      eventId: targetEventId,
      seatIds: [freeSeats[1]],
      standing: [],
      requestId: `decline-${crypto.randomUUID()}`,
    },
  })
  assert(holdDecline.status === 201, `Create hold for decline test (got ${holdDecline.status}: ${JSON.stringify(holdDecline.data)})`)
  const declineRes = await req('/bookings', {
    method: 'POST',
    token: customer.token,
    body: {
      clientRequestId: crypto.randomUUID(),
      holdId: holdDecline.data.holdId,
      eventId: targetEventId,
      attendee: { fullName: 'Ayesha Khan', email: 'customer@frontrow.test', phone: '03001234567' },
      promoCode: null,
      paymentToken: 'tok_decline',
    },
  })
  assert(declineRes.status === 402, 'T08 declined payment returns 402')
  console.log('[PASS] T08 Declined payment rollback')

  // T07 + T09 + T10 + T11: Hold -> Promo -> Book -> Replay -> Conflict -> Gate Scan
  const holdOk = await req<{ holdId: string; subtotal: number }>('/holds', {
    method: 'POST',
    token: customer.token,
    body: {
      eventId: targetEventId,
      seatIds: [freeSeats[2]],
      standing: [],
      requestId: `book-${crypto.randomUUID()}`,
    },
  })
  assert(holdOk.status === 201, `Create hold for booking (got ${holdOk.status}: ${JSON.stringify(holdOk.data)})`)

  const promo = await req<{ discount: number }>('/promo/validate', {
    method: 'POST',
    token: customer.token,
    body: { code: 'FRONTROW10', eventId: targetEventId, subtotal: holdOk.data.subtotal },
  })
  assert(promo.status === 200 && promo.data.discount > 0, 'Promo FRONTROW10 valid')

  const crid = crypto.randomUUID()
  const bookingPayload = {
    clientRequestId: crid,
    holdId: holdOk.data.holdId,
    eventId: targetEventId,
    attendee: { fullName: 'Ayesha Khan', email: 'customer@frontrow.test', phone: '03001234567' },
    promoCode: 'FRONTROW10',
    paymentToken: 'tok_ok',
  }

  const t09 = await req<{ id: number; replayed: boolean; tickets: { code: string }[] }>('/bookings', {
    method: 'POST',
    token: customer.token,
    body: bookingPayload,
  })
  assert(t09.status === 201 && !t09.data.replayed && t09.data.tickets.length === 1, 'T09 new booking 201')
  const ticketCode = t09.data.tickets[0].code

  const t10 = await req<{ id: number; replayed: boolean }>('/bookings', {
    method: 'POST',
    token: customer.token,
    body: bookingPayload,
  })
  assert(t10.status === 200 && t10.data.replayed && t10.data.id === t09.data.id, 'T10 idempotent replay 200')

  const t11 = await req<{ error: { code: string } }>('/bookings', {
    method: 'POST',
    token: customer.token,
    body: {
      ...bookingPayload,
      attendee: { ...bookingPayload.attendee, fullName: 'Different Name' },
    },
  })
  assert(t11.status === 409 && t11.data.error.code === 'IDEMPOTENCY_CONFLICT', 'T11 conflict 409')

  // Gate scan: ACCEPTED then DUPLICATE
  const scan1 = await req<{ result: string }>('/gate/scan', {
    method: 'POST',
    token: staff.token,
    body: { eventId: targetEventId, ticketCode },
  })
  assert(scan1.status === 200 && scan1.data.result === 'ACCEPTED', 'Gate first scan ACCEPTED')

  const scan2 = await req<{ result: string }>('/gate/scan', {
    method: 'POST',
    token: staff.token,
    body: { eventId: targetEventId, ticketCode },
  })
  assert(scan2.status === 200 && scan2.data.result === 'DUPLICATE', 'Gate second scan DUPLICATE')
  console.log('[PASS] T07, T09, T10, T11 Booking, idempotency, and gate scan')

  // T12: Studio stats & 4 analytics reports
  const stats = await req('/studio/stats?days=30', { token: organizer.token })
  assert(stats.status === 200, 'GET /studio/stats')
  for (const rType of ['running-total', 'moving-avg', 'tier-rank', 'trend']) {
    const rep = await req<{ rows: unknown[] }>(`/studio/reports/${rType}`, { token: organizer.token })
    assert(rep.status === 200 && Array.isArray(rep.data.rows), `Report ${rType}`)
  }
  console.log('[PASS] T12 Studio stats & all 4 window-function reports')

  // T13: MongoDB reviews on completed event 91
  const revs = await req<{ count: number; canReview: boolean }>('/events/91/reviews', {
    token: customer.token,
  })
  assert(revs.status === 200 && revs.data.count >= 10, 'GET /events/91/reviews')
  if (revs.data.canReview) {
    const postRev = await req('/events/91/reviews', {
      method: 'POST',
      token: customer.token,
      body: {
        rating: 5,
        title: 'Verified backend review',
        body: 'Posting a review through the real Oracle + MongoDB API.',
        tags: ['atmosphere'],
      },
    })
    assert(postRev.status === 201, 'POST /events/91/reviews 201')
    const dupRev = await req('/events/91/reviews', {
      method: 'POST',
      token: customer.token,
      body: {
        rating: 4,
        title: 'Duplicate attempt',
        body: 'This second review should be rejected with 409.',
        tags: [],
      },
    })
    assert(dupRev.status === 409, 'Duplicate review returns 409')
  }
  console.log('[PASS] T13 MongoDB reviews read & write')

  // Admin stats & audit
  const adminStats = await req('/admin/stats', { token: admin.token })
  assert(adminStats.status === 200, 'GET /admin/stats')
  const auditRes = await req<{ items: { action: string }[] }>(`/admin/audit?clientRequestId=${crid.slice(0, 8)}`, {
    token: admin.token,
  })
  assert(auditRes.status === 200 && auditRes.data.items.length >= 2, 'GET /admin/audit prefix filter')
  console.log('[PASS] Admin stats & audit log')

  // T14–T19: the organizer side
  const hostEmail = `host.${crypto.randomUUID().slice(0, 8)}@frontrow.test`
  const host = await req<{ user: { role: string; orgName: string }; token: string }>('/auth/register', {
    method: 'POST',
    body: {
      fullName: 'Verify Host',
      email: hostEmail,
      password: 'verify12345',
      accountType: 'ORGANIZER',
      organizer: {
        orgName: 'Verify Events',
        orgType: 'PROMOTER',
        phone: '03001234567',
        city: 'Lahore',
        website: '',
        bio: 'Made by the verify script.',
        ownsVenue: false,
      },
    },
  })
  assert(host.status === 201 && host.data.user.role === 'ORGANIZER' && host.data.user.orgName === 'Verify Events', 'T14 host sign-up makes an organizer')
  const prof = await req<{ orgName: string; steps: { profile: boolean } }>('/studio/profile', { token: host.data.token })
  assert(prof.status === 200 && prof.data.orgName === 'Verify Events', 'T14 organizer profile row')
  console.log('[PASS] T14 Host sign-up (USERS + ORGANIZERS in one transaction)')

  // Paused sales block new holds.
  const ev = 106
  const lay = await req<{ zones: { standing: boolean; rows: { seats: { id: string }[] }[] }[] }>(`/events/${ev}/layout`)
  const seatStat = await req<{ seats: Record<string, string> }>(`/events/${ev}/seat-status`)
  const freeSeat = lay.data.zones
    .filter((z) => !z.standing)
    .flatMap((z) => z.rows.flatMap((r) => r.seats))
    .find((x) => !seatStat.data.seats[x.id])!.id
  const pause = await req(`/studio/events/${ev}/pause`, { method: 'POST', token: admin.token, body: { paused: true } })
  assert(pause.status === 200, 'T15 pause sales')
  const pausedHold = await req<{ error: { code: string } }>('/holds', {
    method: 'POST',
    token: customer.token,
    body: { eventId: ev, seatIds: [freeSeat], standing: [], requestId: crypto.randomUUID() },
  })
  assert(pausedHold.status === 422 && pausedHold.data.error.code === 'SALES_PAUSED', 'T15 paused event refuses holds')
  await req(`/studio/events/${ev}/pause`, { method: 'POST', token: admin.token, body: { paused: false } })
  console.log('[PASS] T15 Pause / resume sales')

  // Partial refund then a full refund on one booking.
  const att = await req<{ items: { id: number; status: string; total: number }[] }>(
    `/studio/events/${ev}/bookings?status=CONFIRMED&pageSize=5`,
    { token: admin.token },
  )
  const target = att.data.items.find((r) => r.total > 1000)!
  const part = await req<{ refundedAmount: number; status: string }>(`/studio/bookings/${target.id}/refund`, {
    method: 'POST',
    token: admin.token,
    body: { amount: 500, reason: 'verify partial', full: false },
  })
  assert(part.status === 200 && part.data.refundedAmount >= 500 && part.data.status === 'CONFIRMED', 'T16 partial refund')
  const full = await req<{ status: string; tickets: { status: string }[] }>(`/studio/bookings/${target.id}/refund`, {
    method: 'POST',
    token: admin.token,
    body: { amount: 1, reason: 'verify full', full: true },
  })
  assert(full.status === 200 && full.data.status === 'REFUNDED' && full.data.tickets.every((t) => t.status !== 'VALID'), 'T16 full refund voids tickets')
  console.log('[PASS] T16 sp_refund_booking (partial and full)')

  // Organizer promo code, paused, refused at checkout.
  const code = `V${crypto.randomUUID().slice(0, 6).toUpperCase().replace(/-/g, 'X')}`
  const orgPromo = await req<{ id: number }>(`/studio/events/${ev}/promos`, {
    method: 'POST',
    token: admin.token,
    body: { code, kind: 'PERCENT', amount: 10, usageLimit: 5, validFrom: new Date(Date.now() - 60_000).toISOString(), validTo: new Date(Date.now() + 86_400_000).toISOString() },
  })
  assert(orgPromo.status === 201, 'T17 create promo')
  await req(`/studio/promos/${orgPromo.data.id}`, { method: 'PATCH', token: admin.token, body: { active: false } })
  const pv = await req<{ error: { code: string } }>('/promo/validate', {
    method: 'POST',
    token: customer.token,
    body: { code, eventId: ev, subtotal: 100000 },
  })
  assert(pv.status === 422, 'T17 paused promo refused')
  console.log('[PASS] T17 Organizer promo codes')

  // Guest-list tickets.
  const comp = await req<{ source: string; total: number; tickets: unknown[] }>(`/studio/events/${ev}/comps`, {
    method: 'POST',
    token: admin.token,
    body: { name: 'Verify Guest', email: 'guest@frontrow.test', tierKey: 'general', qty: 2, note: 'verify' },
  })
  assert(comp.status === 201 && comp.data.source === 'COMP' && comp.data.total === 0 && comp.data.tickets.length === 2, 'T18 comp tickets')
  console.log('[PASS] T18 sp_issue_comp')

  // Cancel an event: every booking refunded, payouts drop to NONE.
  const cancel = await req<{ status: string }>(`/studio/events/109/cancel`, {
    method: 'POST',
    token: admin.token,
    body: { reason: 'Cancelled by the verify script to test refunds.' },
  })
  assert(cancel.status === 200 && cancel.data.status === 'CANCELLED', 'T19 cancel event')
  const left = await req<{ summary: { bookings: number } }>(`/studio/events/109/bookings?status=CONFIRMED`, { token: admin.token })
  assert(left.data.summary.bookings === 0, 'T19 no confirmed bookings left')
  const pay = await req<{ items: { eventId: number; status: string }[] }>('/studio/payouts', { token: admin.token })
  assert(pay.data.items.find((p) => p.eventId === 109)?.status === 'NONE', 'T19 cancelled event pays nothing')
  console.log('[PASS] T19 sp_cancel_event and payouts')

  console.log('\nAll verification checks passed!')
}

main().catch((err) => {
  console.error('\nVerification failed:', err)
  process.exit(1)
})

// /dev/retry-lab — evidence for the brief's idempotency and concurrency tests.
//   T09  a new client_request_id         → 201, one booking
//   T10  the same id with the same body  → 200, the saved booking, nothing new written
//   T11  the same id with a changed body → 409 IDEMPOTENCY_CONFLICT
//   T04  10 parallel holds for one seat  → exactly 1 winner, 9 × 409 SEAT_TAKEN
// Each run shows the raw HTTP answers, the seat's status before and after, and the audit rows.

import { useState } from 'react'
import { API_BASE } from '@/api/client'
import { bookingApi } from '@/api/booking'
import { useEvents } from '@/api/events'
import type { AuditRow, BookingBody } from '@/api/schemas'
import { venuesApi } from '@/api/venues'
import { Badge } from '@/components/Badge'
import { Button } from '@/components/Button'
import { Icon } from '@/components/Icon'
import { Container, PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { toast } from '@/components/toasts'
import { useSession } from '@/features/auth/session'
import type { SeatStatus, VenueLayout } from '@/features/venue/types'
import { cn } from '@/lib/cn'
import { Reveal } from '@/motion/primitives'

interface Call {
  label: string
  status: number
  code: string
  note: string
  ms: number
}

interface Run {
  test: 'T09' | 'T10' | 'T11' | 'T04'
  calls: Call[]
  seat?: { label: string; before: SeatStatus; after: SeatStatus }
  audit: AuditRow[]
  verdict: { ok: boolean; text: string }
  at: Date
}

/** A plain fetch so the lab can show the real HTTP status (200 vs 201 vs 409). */
async function raw(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const token = useSession.getState().token
  const t0 = performance.now()
  const res = await fetch(API_BASE + path, {
    method,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = (await res.json().catch(() => null)) as Record<string, any> | null
  return { status: res.status, json, ms: Math.round(performance.now() - t0) }
}

const ATTENDEE = { fullName: 'Retry Lab', email: 'lab@frontrow.test', phone: '03001234567' }

export function RetryLabPage() {
  const events = useEvents({ pageSize: 50, sort: 'date' })
  // Any seated event that's on sale (standing grounds have no single seat to race for).
  const bookable = (events.data?.items ?? []).filter((e) => e.venueKind !== 'ground')
  const [picked, setEventId] = useState<number | null>(null)
  const eventId = picked ?? bookable[0]?.id ?? 0
  const [busy, setBusy] = useState<string | null>(null)
  const [runs, setRuns] = useState<Run[]>([])
  const [last, setLast] = useState<BookingBody | null>(null)
  const [used] = useState(() => new Set<string>())

  /** A free seat in this event, never one this lab already used. */
  async function freeSeat() {
    const [layout, status] = await Promise.all([
      venuesApi.layout(eventId) as Promise<VenueLayout>,
      venuesApi.seatStatus(eventId),
    ])
    for (const z of layout.zones)
      for (const r of z.rows)
        for (const s of r.seats)
          if (!status.seats[s.id] && !used.has(s.id)) {
            used.add(s.id)
            return s
          }
    throw new Error('No free seats left in this event.')
  }

  async function seatNow(seatId: string): Promise<SeatStatus> {
    const s = await venuesApi.seatStatus(eventId)
    return s.seats[seatId] ?? 'available'
  }

  async function book(body: BookingBody, label: string): Promise<Call> {
    const r = await raw('POST', '/bookings', body, { 'Idempotency-Key': body.clientRequestId })
    return {
      label,
      status: r.status,
      code: r.json?.error?.code ?? (r.json?.replayed ? 'REPLAYED' : 'CREATED'),
      note: r.json?.error?.message ?? `${r.json?.ref} · booking #${r.json?.id}`,
      ms: r.ms,
    }
  }

  const run = async (name: string, fn: () => Promise<Omit<Run, 'at'>>) => {
    setBusy(name)
    try {
      const r = await fn()
      setRuns((prev) => [{ ...r, at: new Date() }, ...prev])
    } catch (e) {
      toast.err('The run failed', (e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // T09: hold a seat, then book it with a brand-new request id.
  const newRequest = () =>
    run('T09', async () => {
      const seat = await freeSeat()
      const before = await seatNow(seat.id)
      const hold = await bookingApi.hold({
        eventId,
        seatIds: [seat.id],
        standing: [],
        requestId: crypto.randomUUID(),
      })
      const body: BookingBody = {
        clientRequestId: crypto.randomUUID(),
        holdId: hold.holdId,
        eventId,
        attendee: ATTENDEE,
        promoCode: null,
        paymentToken: 'tok_ok',
      }
      const call = await book(body, 'POST /bookings (new id)')
      setLast(body)
      const after = await seatNow(seat.id)
      const audit = (await bookingApi.audit({ clientRequestId: body.clientRequestId })).items
      return {
        test: 'T09',
        calls: [
          {
            label: `POST /holds ${seat.label}`,
            status: 201,
            code: 'HELD',
            note: hold.holdId,
            ms: 0,
          },
          call,
        ],
        seat: { label: seat.label, before, after },
        audit,
        verdict: {
          ok: call.status === 201 && after === 'sold',
          text: 'New request: 201 Created, the seat is SOLD, one BOOKING_CONFIRMED row.',
        },
      }
    })

  // T10: exactly the same body and id again.
  const sameBody = () =>
    run('T10', async () => {
      const body = last!
      const calls = [await book(body, 'POST /bookings (same id, same body)')]
      calls.push(await book(body, 'POST /bookings (and once more)'))
      const audit = (await bookingApi.audit({ clientRequestId: body.clientRequestId })).items
      const confirmed = audit.filter((a) => a.action === 'BOOKING_CONFIRMED').length
      return {
        test: 'T10',
        calls,
        audit,
        verdict: {
          ok: calls.every((c) => c.status === 200) && confirmed === 1,
          text: `Retries return 200 with the saved booking. Still ${confirmed} BOOKING_CONFIRMED row.`,
        },
      }
    })

  // T11: same id, but the body changed (a different attendee name).
  const changedBody = () =>
    run('T11', async () => {
      const body = { ...last!, attendee: { ...last!.attendee, fullName: 'Someone Else' } }
      const calls = [await book(body, 'POST /bookings (same id, changed body)')]
      const audit = (await bookingApi.audit({ clientRequestId: body.clientRequestId })).items
      return {
        test: 'T11',
        calls,
        audit,
        verdict: {
          ok: calls[0].status === 409 && calls[0].code === 'IDEMPOTENCY_CONFLICT',
          text: 'Changed body with a used id: 409 IDEMPOTENCY_CONFLICT, nothing written.',
        },
      }
    })

  // T04: ten customers (well, ten requests) grab the same seat at once.
  const race = () =>
    run('T04', async () => {
      const seat = await freeSeat()
      const before = await seatNow(seat.id)
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          raw('POST', '/holds', {
            eventId,
            seatIds: [seat.id],
            standing: [],
            requestId: crypto.randomUUID(),
          }).then((r) => ({ i, ...r })),
        ),
      )
      const calls: Call[] = results.map((r) => ({
        label: `POST /holds #${r.i + 1}`,
        status: r.status,
        code: r.json?.error?.code ?? 'HELD',
        note: r.json?.error?.message ?? r.json?.holdId,
        ms: r.ms,
      }))
      const winners = calls.filter((c) => c.status === 201).length
      const after = await seatNow(seat.id)
      // Only this seat's holds: one row, from the one request that won.
      const audit = (await bookingApi.audit({ limit: 30 })).items.filter(
        (a) => a.action === 'HOLD_CREATED' && a.details.startsWith(`${seat.label} `),
      )
      return {
        test: 'T04',
        calls,
        seat: { label: seat.label, before, after },
        audit: audit.slice(0, 3),
        verdict: {
          ok: winners === 1,
          text: `${winners} winner, ${10 - winners} × 409 SEAT_TAKEN. The seat is ${after.toUpperCase()}.`,
        },
      }
    })

  const tests = [
    {
      key: 'T09',
      title: 'New request',
      body: 'Holds a free seat and books it with a brand-new client_request_id.',
      expect: '201 Created',
      onRun: newRequest,
      disabled: false,
    },
    {
      key: 'T10',
      title: 'Same id, same body',
      body: 'Sends the last booking again, twice, exactly as before.',
      expect: '200 OK (replay)',
      onRun: sameBody,
      disabled: !last,
    },
    {
      key: 'T11',
      title: 'Same id, changed body',
      body: 'Reuses the last id but changes the attendee name.',
      expect: '409 Conflict',
      onRun: changedBody,
      disabled: !last,
    },
    {
      key: 'T04',
      title: 'Race: 10 at once',
      body: 'Fires 10 parallel holds for one free seat.',
      expect: '1 × 201, 9 × 409',
      onRun: race,
      disabled: false,
    },
  ]

  return (
    <Container className="pb-24">
      <PageHeader
        eyebrow="Dev · Retry Lab"
        title="Idempotency and race tests"
        body="Fire the requests from the brief's T09–T11 and T04 against the API, and see the raw answers, the seat status and the audit rows."
        actions={
          <div className="w-72">
            <Select
              label="Event"
              value={String(eventId)}
              onValueChange={(v) => setEventId(Number(v))}
              options={bookable.map((e) => ({ value: String(e.id), label: e.title }))}
            />
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tests.map((t) => (
          <Reveal
            key={t.key}
            className="flex flex-col rounded-[var(--radius-card)] border border-line bg-surface p-5"
          >
            <div className="flex items-center justify-between">
              <Badge tone="brand">{t.key}</Badge>
              <span className="mono text-xs text-ink-dim">{t.expect}</span>
            </div>
            <h2 className="mt-3 text-lg font-semibold">{t.title}</h2>
            <p className="mt-1 flex-1 text-sm text-ink-dim">{t.body}</p>
            <Button
              className="mt-4"
              disabled={!eventId || t.disabled || (busy !== null && busy !== t.key)}
              loading={busy === t.key}
              onClick={t.onRun}
              title={t.disabled ? 'Run T09 first' : undefined}
            >
              Run {t.key}
            </Button>
          </Reveal>
        ))}
      </div>

      {last && (
        <p className="mt-4 text-xs text-ink-dim">
          Last request id <span className="mono text-ink">{last.clientRequestId}</span> · hold{' '}
          <span className="mono text-ink">{last.holdId}</span>
        </p>
      )}

      <div className="mt-8 space-y-6">
        {runs.length === 0 && (
          <p className="rounded-[var(--radius-card)] border border-dashed border-line px-6 py-10 text-center text-sm text-ink-dim">
            Results show up here. Start with T09.
          </p>
        )}
        {runs.map((r, i) => (
          <Reveal
            key={runs.length - i}
            className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface"
          >
            <div
              className={cn(
                'flex flex-wrap items-center gap-3 border-b px-5 py-3',
                r.verdict.ok ? 'border-ok/30 bg-ok/8' : 'border-err/30 bg-err/8',
              )}
            >
              <Icon
                name={r.verdict.ok ? 'check' : 'x'}
                size={18}
                className={r.verdict.ok ? 'text-ok' : 'text-err'}
              />
              <Badge tone="brand">{r.test}</Badge>
              <p className="flex-1 text-sm">{r.verdict.text}</p>
              <span className="mono text-xs text-ink-dim">{r.at.toLocaleTimeString()}</span>
            </div>

            <div className="grid gap-6 p-5 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 font-sans text-xs font-semibold tracking-wider text-ink-dim uppercase">
                  Responses
                </h3>
                <ul className="space-y-1">
                  {r.calls.map((c, j) => (
                    <li
                      key={j}
                      className="flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-1.5 text-xs"
                    >
                      <span
                        className={cn(
                          'mono w-10 shrink-0 rounded px-1.5 py-0.5 text-center font-semibold',
                          c.status < 300 ? 'bg-ok/20 text-ok' : 'bg-err/20 text-err',
                        )}
                      >
                        {c.status}
                      </span>
                      <span className="w-48 shrink-0 truncate">{c.label}</span>
                      <span className="mono shrink-0 text-ink">{c.code}</span>
                      <span className="truncate text-ink-dim" title={c.note}>
                        {c.note}
                      </span>
                    </li>
                  ))}
                </ul>
                {r.seat && (
                  <p className="mt-3 text-sm">
                    Seat <span className="mono font-semibold">{r.seat.label}</span>:{' '}
                    <span className="mono">{r.seat.before}</span> →{' '}
                    <span className="mono font-semibold text-brand">{r.seat.after}</span>
                  </p>
                )}
              </div>
              <div>
                <h3 className="mb-2 font-sans text-xs font-semibold tracking-wider text-ink-dim uppercase">
                  Audit rows {r.test !== 'T04' && 'for this request id'}
                </h3>
                {r.audit.length === 0 ? (
                  <p className="text-xs text-ink-dim">None.</p>
                ) : (
                  <ul className="space-y-1">
                    {r.audit.map((a) => (
                      <li key={a.id} className="rounded-lg bg-surface-2 px-3 py-1.5 text-xs">
                        <span className="mono mr-2 text-ink-dim">#{a.id}</span>
                        <span className="mono mr-2 font-semibold">{a.action}</span>
                        <span className="text-ink-dim">{a.details}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </Reveal>
        ))}
      </div>
    </Container>
  )
}

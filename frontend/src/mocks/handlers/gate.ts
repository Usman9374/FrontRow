// The gate: staff pick an event and scan tickets. POST /gate/scan follows sp_check_in:
// unknown, cancelled or wrong-event tickets are REJECTED, a ticket already let in is a
// DUPLICATE, and a valid one is marked USED and ACCEPTED. Every scan leaves a CHECK_INS row.

import { http, HttpResponse } from 'msw'
import { z } from 'zod'
import { db } from '../db'
import { apiError, iso, latency, signedIn } from '../http'
import { audit, ledger, saveLedger } from '../ledger'
import { saveStudio, studio, type CheckInRow } from '../studio'
import { ticketView } from './booking'

const GATE_ROLES = ['STAFF', 'ADMIN'] as const
const ScanBody = z.object({
  ticketCode: z.string().trim().min(1, 'Enter a ticket code.').max(200),
  eventId: z.number().int(),
})

/** Accepts a typed code (`FR-ABCD-12`) or the QR payload `FRONTROW:1:<code>:<eventId>`. */
function parseCode(raw: string): { code: string; eventId: number | null } | null {
  const s = raw.trim()
  if (s.toUpperCase().startsWith('FRONTROW:')) {
    const [, version, code, eventId] = s.split(':')
    if (version !== '1' || !code) return null
    return { code: code.toUpperCase(), eventId: eventId ? Number(eventId) : null }
  }
  return { code: s.toUpperCase().replace(/\s+/g, ''), eventId: null }
}

function scanRow(c: CheckInRow) {
  const t = c.ticketId ? ledger.tickets.find((x) => x.id === c.ticketId) : null
  return {
    id: c.id,
    ticketCode: c.ticketCode,
    result: c.result,
    reason: c.reason,
    holderName: t?.holderName ?? null,
    seat: t
      ? t.item.seatLabel
        ? `${t.item.zoneName} · ${t.item.seatLabel}`
        : `${t.item.zoneName} · standing`
      : null,
    tierKey: t?.item.tierKey ?? null,
    staffName: c.staffName,
    scannedAt: iso(c.scannedAt)!,
  }
}

export const gateHandlers = [
  // Events the gate can scan for: published ones, soonest first.
  http.get('/api/gate/events', async ({ request }) => {
    await latency()
    const g = signedIn(request, [...GATE_ROLES])
    if (g.error) return g.error
    const since = Date.now() - 12 * 3_600_000
    const items = db.events
      .filter((e) => e.status === 'PUBLISHED' && new Date(e.startsAt).getTime() > since)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .map((e) => {
        const tickets = ledger.tickets.filter((t) => t.eventId === e.id && t.status !== 'CANCELLED')
        return {
          id: e.id,
          title: e.title,
          subtitle: e.subtitle,
          category: e.category,
          startsAt: e.startsAt,
          venueName: e.venueName,
          city: e.city,
          posterHue: e.posterHue,
          posterUrl: e.posterUrl ?? null,
          tickets: tickets.length,
          checkedIn: tickets.filter((t) => t.status === 'USED').length,
        }
      })
    return HttpResponse.json({ items })
  }),

  http.get('/api/gate/scans', async ({ request }) => {
    await latency()
    const g = signedIn(request, [...GATE_ROLES])
    if (g.error) return g.error
    const eventId = Number(new URL(request.url).searchParams.get('eventId'))
    const items = studio.checkIns
      .filter((c) => c.eventId === eventId)
      .slice(-20)
      .reverse()
      .map(scanRow)
    return HttpResponse.json({ items })
  }),

  // sp_check_in(p_ticket_code, p_staff_id, o_result)
  http.post('/api/gate/scan', async ({ request }) => {
    await latency()
    const g = signedIn(request, [...GATE_ROLES])
    if (g.error) return g.error
    const parsed = ScanBody.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      const i = parsed.error.issues[0]
      return apiError(422, 'VALIDATION', i.message, i.path.join('.') || null)
    }
    const { eventId } = parsed.data
    const event = db.events.find((e) => e.id === eventId)
    if (!event) return apiError(404, 'NOT_FOUND', 'That event does not exist.')

    const now = Date.now()
    const code = parseCode(parsed.data.ticketCode)
    const ticket = code ? ledger.tickets.find((t) => t.code === code.code) : undefined

    let result: CheckInRow['result']
    let reason: string
    let firstScannedAt: number | null = null
    if (!code || !ticket) {
      result = 'REJECTED'
      reason = 'No ticket has this code.'
    } else if (ticket.eventId !== eventId || (code.eventId !== null && code.eventId !== eventId)) {
      const other = db.events.find((e) => e.id === ticket.eventId)
      result = 'REJECTED'
      reason = `This ticket is for ${other?.title ?? 'another event'}.`
    } else if (ticket.status === 'CANCELLED') {
      result = 'REJECTED'
      reason = 'This ticket was cancelled.'
    } else if (ticket.status === 'USED') {
      result = 'DUPLICATE'
      firstScannedAt = ticket.usedAt
      reason = 'Already let in. Check the holder’s ID.'
    } else {
      // The check and the write happen with no await in between: one winner per ticket.
      ticket.status = 'USED'
      ticket.usedAt = now
      result = 'ACCEPTED'
      reason = ticket.item.seatLabel
        ? `${ticket.item.zoneName}, row ${ticket.item.row}, seat ${ticket.item.seatLabel}`
        : `${ticket.item.zoneName} (standing)`
    }

    const row: CheckInRow = {
      id: studio.seq.checkIn++,
      ticketId: ticket?.id ?? null,
      ticketCode: code?.code ?? parsed.data.ticketCode.slice(0, 40),
      eventId,
      staffId: g.user.id,
      staffName: g.user.fullName,
      result,
      reason,
      scannedAt: now,
    }
    studio.checkIns.push(row)
    if (studio.checkIns.length > 2000) studio.checkIns.splice(0, studio.checkIns.length - 2000)
    audit({
      actorId: g.user.id,
      actorName: g.user.fullName,
      action: `CHECK_IN_${result}`,
      entity: 'TICKET',
      entityId: row.ticketCode,
      clientRequestId: null,
      details: `${event.title}: ${reason}`,
    })
    saveStudio()
    saveLedger()

    return HttpResponse.json({
      result,
      reason,
      // A ticket for another event is not shown: staff only see this event's tickets.
      ticket: ticket && ticket.eventId === eventId ? ticketView(ticket) : null,
      scannedAt: iso(now)!,
      firstScannedAt: iso(firstScannedAt),
    })
  }),
]

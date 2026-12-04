// Add-to-calendar: an .ics file (Apple/Outlook/most apps) or a Google Calendar link.

import type { Ticket } from '@/api/schemas'

/** Events have no end time yet, so assume three hours. */
const LENGTH_MS = 3 * 3_600_000

const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
/** RFC 5545 text escaping: backslash first, then ; , and newlines. */
const esc = (s: string) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/[;,]/g, (c) => `\\${c}`)
    .replace(/\n/g, '\\n')

function details(t: Ticket) {
  const seat = t.seatLabel
    ? `Seat ${t.seatLabel}, row ${t.row}, ${t.zoneName}`
    : `Standing, ${t.zoneName}`
  return `${seat}\nTicket ${t.code} (booking ${t.bookingRef})\nShow the QR code in the FrontRow app at the gate.`
}

export function icsFor(t: Ticket) {
  const start = new Date(t.event.startsAt)
  const end = new Date(start.getTime() + LENGTH_MS)
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//FrontRow//Tickets//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${t.code}@frontrow`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(t.event.title)}`,
    `LOCATION:${esc(`${t.event.venueName}, ${t.event.city}`)}`,
    `DESCRIPTION:${esc(details(t))}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT2H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(t.event.title)} starts in 2 hours`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
}

export function downloadIcs(t: Ticket) {
  const url = URL.createObjectURL(new Blob([icsFor(t)], { type: 'text/calendar' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `frontrow-${t.code}.ics`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function googleCalendarUrl(t: Ticket) {
  const start = new Date(t.event.startsAt)
  const end = new Date(start.getTime() + LENGTH_MS)
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: t.event.title,
    dates: `${stamp(start)}/${stamp(end)}`,
    location: `${t.event.venueName}, ${t.event.city}`,
    details: details(t),
  })
  return `https://calendar.google.com/calendar/render?${p}`
}

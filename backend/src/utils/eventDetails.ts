// Writes an event's organizer details: the queried ones as EVENTS columns, the lineup,
// days and FAQs into their own tables (replaced on every save), the rest as JSON.

import type oracledb from 'oracledb'
import type { EventDetails } from '../schemas/organizer.contract.js'

export async function saveEventDetails(
  conn: oracledb.Connection,
  eventId: number,
  d: EventDetails,
) {
  const rest = {
    languages: d.languages,
    tags: d.tags,
    dressCode: d.dressCode,
    allowed: d.allowed,
    prohibited: d.prohibited,
    parking: d.parking,
    accessibility: d.accessibility,
    contactEmail: d.contactEmail,
    contactPhone: d.contactPhone,
    sponsors: d.sponsors,
    gallery: d.gallery,
    videoUrl: d.videoUrl,
    terms: d.terms,
  }
  await conn.execute(
    `UPDATE events
        SET event_type = :type, age_limit = :age, doors_at = :doors, refund_policy = :refund,
            fee_mode = :fee, early_bird_end = :ebEnd, early_bird_pct = :ebPct,
            online_url = :online, details_json = :json
      WHERE event_id = :eid`,
    {
      eid: eventId,
      type: d.eventType,
      age: d.ageLimit,
      doors: d.doorsAt ? new Date(d.doorsAt) : null,
      refund: d.refundPolicy,
      fee: d.feeMode,
      ebEnd: d.earlyBird ? new Date(d.earlyBird.endsAt) : null,
      ebPct: d.earlyBird?.pct ?? null,
      online: d.onlineUrl || null,
      json: JSON.stringify(rest),
    },
  )

  await conn.execute(`DELETE FROM event_performers WHERE event_id = :eid`, { eid: eventId })
  await conn.execute(`DELETE FROM event_sessions WHERE event_id = :eid`, { eid: eventId })
  await conn.execute(`DELETE FROM event_faqs WHERE event_id = :eid`, { eid: eventId })

  if (d.lineup.length)
    await conn.executeMany(
      `INSERT INTO event_performers (event_id, position, name, role, headliner)
       VALUES (:eid, :pos, :name, :role, :head)`,
      d.lineup.map((p, i) => ({
        eid: eventId,
        pos: i + 1,
        name: p.name,
        role: p.role || null,
        head: p.headliner ? 'Y' : 'N',
      })),
    )
  if (d.sessions.length)
    await conn.executeMany(
      `INSERT INTO event_sessions (event_id, label, starts_at, ends_at)
       VALUES (:eid, :label, :a, :b)`,
      d.sessions.map((x) => ({
        eid: eventId,
        label: x.label,
        a: new Date(x.startsAt),
        b: new Date(x.endsAt),
      })),
    )
  if (d.faqs.length)
    await conn.executeMany(
      `INSERT INTO event_faqs (event_id, position, question, answer)
       VALUES (:eid, :pos, :q, :a)`,
      d.faqs.map((f, i) => ({ eid: eventId, pos: i + 1, q: f.q, a: f.a })),
    )
}

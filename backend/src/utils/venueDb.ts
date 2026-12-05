import oracledb from 'oracledb'
import type { VenueLayout, Zone } from '../venue/types.js'
import { invalidateVenueLayoutCache } from './layoutCache.js'

/**
 * Determine parent zone ext_id so ZONES forms a true hierarchy (CONNECT BY):
 * - stadium: s1u -> s1l
 * - arena:   u1  -> l1
 * - theatre: b1  -> m1 -> o1
 */
function findParentExtId(layout: VenueLayout, zone: Zone): string | null {
  if (layout.kind === 'stadium' && zone.id.endsWith('u')) {
    return zone.id.slice(0, -1) + 'l'
  }
  if (layout.kind === 'arena' && zone.id.startsWith('u')) {
    return 'l' + zone.id.slice(1)
  }
  if (layout.kind === 'theatre') {
    if (zone.id.startsWith('m')) return 'o' + zone.id.slice(1)
    if (zone.id.startsWith('b')) return 'm' + zone.id.slice(1)
  }
  return null
}

/**
 * Inserts a new venue and its assets, zones, and seats (or replaces assets/zones/seats
 * on an existing custom venue). Caller manages the transaction.
 */
export async function persistVenueLayout(
  conn: oracledb.Connection,
  opts: {
    venueId?: number
    name: string
    city: string
    layout: VenueLayout
    genParams?: unknown
  },
): Promise<number> {
  const { layout } = opts
  const genJson = opts.genParams ? JSON.stringify(opts.genParams) : null
  let venueId = opts.venueId

  if (venueId !== undefined) {
    await conn.execute(
      `UPDATE venues
          SET name = :name, kind = :kind, city = :city, width = :w, height = :h, gen_params = :gp
        WHERE venue_id = :id`,
      {
        id: venueId,
        name: opts.name,
        kind: layout.kind,
        city: opts.city,
        w: layout.bounds.w,
        h: layout.bounds.h,
        gp: genJson,
      },
    )
    // Clear existing assets/zones/seats (ON DELETE CASCADE removes seats when zones are deleted,
    // and clear parent_zone_id first to avoid self-FK ordering errors).
    await conn.execute(`UPDATE zones SET parent_zone_id = NULL WHERE venue_id = :id`, { id: venueId })
    await conn.execute(`DELETE FROM venue_assets WHERE venue_id = :id`, { id: venueId })
    await conn.execute(`DELETE FROM zones WHERE venue_id = :id`, { id: venueId })
  } else {
    const res = await conn.execute<{ id: number[] }>(
      `INSERT INTO venues (name, kind, city, address, width, height, gen_params)
       VALUES (:name, :kind, :city, :addr, :w, :h, :gp)
       RETURNING venue_id INTO :id`,
      {
        name: opts.name,
        kind: layout.kind,
        city: opts.city,
        addr: opts.city,
        w: layout.bounds.w,
        h: layout.bounds.h,
        gp: genJson,
        id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
      },
    )
    venueId = res.outBinds!.id[0]
  }

  // Insert assets
  if (layout.assets.length > 0) {
    await conn.executeMany(
      `INSERT INTO venue_assets (venue_id, ext_id, kind, path_data, label, label_x, label_y)
       VALUES (:venueId, :extId, :kind, :pathData, :label, :lx, :ly)`,
      layout.assets.map((a) => ({
        venueId,
        extId: a.id,
        kind: a.kind,
        pathData: a.path || null,
        label: a.label ?? null,
        lx: a.labelAt?.x ?? null,
        ly: a.labelAt?.y ?? null,
      })),
    )
  }

  // Insert zones first (without parent_zone_id), collect zone_id by ext_id
  const zoneIdByExt = new Map<string, number>()
  for (const z of layout.zones) {
    const zRes = await conn.execute<{ id: number[] }>(
      `INSERT INTO zones (
         venue_id, parent_zone_id, ext_id, name, tier, path_data,
         is_standing, capacity, level_no, label_x, label_y, focus_x, focus_y
       ) VALUES (
         :venueId, NULL, :extId, :name, :tier, :pathData,
         :isStanding, :capacity, :levelNo, :lx, :ly, :fx, :fy
       ) RETURNING zone_id INTO :id`,
      {
        venueId,
        extId: z.id,
        name: z.name,
        tier: z.tier,
        pathData: z.path,
        isStanding: z.standing ? 'Y' : 'N',
        capacity: z.capacity,
        levelNo: z.level ?? null,
        lx: z.labelAt?.x ?? null,
        ly: z.labelAt?.y ?? null,
        fx: z.focus?.x ?? null,
        fy: z.focus?.y ?? null,
        id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
      },
    )
    zoneIdByExt.set(z.id, zRes.outBinds!.id[0])
  }

  // Wire hierarchical parent_zone_id links
  for (const z of layout.zones) {
    const parentExt = findParentExtId(layout, z)
    if (parentExt && zoneIdByExt.has(parentExt)) {
      await conn.execute(`UPDATE zones SET parent_zone_id = :pid WHERE zone_id = :zid`, {
        pid: zoneIdByExt.get(parentExt)!,
        zid: zoneIdByExt.get(z.id)!,
      })
    }
  }

  // Batch insert all seats
  const seatBinds: {
    zoneId: number
    extId: string
    rowLabel: string
    colNo: number
    seatLabel: string
    x: number
    y: number
    acc: 'Y' | 'N'
    rfx: number | null
    rfy: number | null
  }[] = []

  for (const z of layout.zones) {
    if (z.standing) continue
    const zoneId = zoneIdByExt.get(z.id)!
    for (const r of z.rows) {
      for (const s of r.seats) {
        seatBinds.push({
          zoneId,
          extId: s.id,
          rowLabel: r.label,
          colNo: s.col,
          seatLabel: s.label,
          x: s.x,
          y: s.y,
          acc: s.accessible ? 'Y' : 'N',
          rfx: r.focus?.x ?? null,
          rfy: r.focus?.y ?? null,
        })
      }
    }
  }

  const BATCH = 5000
  for (let i = 0; i < seatBinds.length; i += BATCH) {
    await conn.executeMany(
      `INSERT INTO seats (
         zone_id, ext_id, row_label, col_no, seat_label, x, y, is_accessible, row_focus_x, row_focus_y
       ) VALUES (
         :zoneId, :extId, :rowLabel, :colNo, :seatLabel, :x, :y, :acc, :rfx, :rfy
       )`,
      seatBinds.slice(i, i + BATCH),
    )
  }

  const savedVenueId: number = venueId
  invalidateVenueLayoutCache(savedVenueId)
  return savedVenueId
}

/**
 * Populates EVENT_SEATS ('available') for every seat in the event's venue.
 */
export async function populateEventSeats(
  conn: oracledb.Connection,
  eventId: number,
  venueId: number,
): Promise<void> {
  await conn.execute(
    `INSERT INTO event_seats (event_id, seat_id, tier_id, status, version)
     SELECT :eventId, s.seat_id, tt.tier_id, 'available', 1
       FROM seats s
       JOIN zones z ON z.zone_id = s.zone_id
       JOIN ticket_tiers tt ON tt.event_id = :eventId AND tt.tier_key = z.tier
      WHERE z.venue_id = :venueId`,
    { eventId, venueId },
  )
}

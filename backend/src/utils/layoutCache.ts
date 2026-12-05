import { query, queryOne } from '../db/oracle.js'
import type { Row, Seat, TierKey, VenueKind, VenueLayout, Zone } from '../venue/types.js'

const layoutCache = new Map<number, VenueLayout>()

export function invalidateVenueLayoutCache(venueId: number) {
  layoutCache.delete(venueId)
}

export function clearVenueLayoutCache() {
  layoutCache.clear()
}

interface VenueRow {
  VENUE_ID: number
  NAME: string
  KIND: VenueKind
  WIDTH: number
  HEIGHT: number
}

interface AssetRow {
  EXT_ID: string
  KIND: 'pitch' | 'field' | 'stage' | 'screen' | 'gate' | 'label'
  PATH_DATA: string | null
  LABEL: string | null
  LABEL_X: number | null
  LABEL_Y: number | null
}

interface ZoneRow {
  ZONE_ID: number
  EXT_ID: string
  NAME: string
  TIER: TierKey
  PATH_DATA: string
  IS_STANDING: 'Y' | 'N'
  CAPACITY: number
  LEVEL_NO: 1 | 2 | 3 | null
  LABEL_X: number | null
  LABEL_Y: number | null
  FOCUS_X: number | null
  FOCUS_Y: number | null
}

interface SeatRow {
  ZONE_ID: number
  EXT_ID: string
  ROW_LABEL: string
  COL_NO: number
  SEAT_LABEL: string
  X: number
  Y: number
  IS_ACCESSIBLE: 'Y' | 'N'
  ROW_FOCUS_X: number | null
  ROW_FOCUS_Y: number | null
}

/**
 * Builds VenueLayout from Oracle using a hierarchical CONNECT BY query over ZONES.parent_zone_id.
 * Cached per venueId and invalidated if a custom venue is updated.
 */
export async function getVenueLayout(venueId: number): Promise<VenueLayout | null> {
  const cached = layoutCache.get(venueId)
  if (cached) return cached

  const venue = await queryOne<VenueRow>(
    `SELECT venue_id, name, kind, width, height FROM venues WHERE venue_id = :id`,
    { id: venueId },
  )
  if (!venue) return null

  const [assetRows, zoneRows, seatRows] = await Promise.all([
    query<AssetRow>(
      `SELECT ext_id, kind, path_data, label, label_x, label_y
         FROM venue_assets
        WHERE venue_id = :id
        ORDER BY asset_id`,
      { id: venueId },
    ),
    // Hierarchical query over ZONES.parent_zone_id
    query<ZoneRow>(
      `SELECT z.zone_id, z.ext_id, z.name, z.tier, z.path_data, z.is_standing,
              z.capacity, z.level_no, z.label_x, z.label_y, z.focus_x, z.focus_y
         FROM zones z
        WHERE z.venue_id = :id
        START WITH z.parent_zone_id IS NULL
      CONNECT BY PRIOR z.zone_id = z.parent_zone_id
        ORDER SIBLINGS BY z.zone_id`,
      { id: venueId },
    ),
    query<SeatRow>(
      `SELECT s.zone_id, s.ext_id, s.row_label, s.col_no, s.seat_label,
              s.x, s.y, s.is_accessible, s.row_focus_x, s.row_focus_y
         FROM seats s
         JOIN zones z ON z.zone_id = s.zone_id
        WHERE z.venue_id = :id
        ORDER BY s.zone_id, s.seat_id`,
      { id: venueId },
    ),
  ])

  if (zoneRows.length === 0) return null

  // Group seats by zone_id -> row_label (preserving insertion order)
  const seatsByZone = new Map<number, Map<string, Row>>()
  for (const sr of seatRows) {
    let rowMap = seatsByZone.get(sr.ZONE_ID)
    if (!rowMap) {
      rowMap = new Map()
      seatsByZone.set(sr.ZONE_ID, rowMap)
    }
    let row = rowMap.get(sr.ROW_LABEL)
    if (!row) {
      row = {
        label: sr.ROW_LABEL,
        seats: [],
        ...(sr.ROW_FOCUS_X !== null && sr.ROW_FOCUS_Y !== null
          ? { focus: { x: sr.ROW_FOCUS_X, y: sr.ROW_FOCUS_Y } }
          : {}),
      }
      rowMap.set(sr.ROW_LABEL, row)
    }
    const seat: Seat = {
      id: sr.EXT_ID,
      label: sr.SEAT_LABEL,
      x: sr.X,
      y: sr.Y,
      col: sr.COL_NO,
      ...(sr.IS_ACCESSIBLE === 'Y' ? { accessible: true } : {}),
    }
    row.seats.push(seat)
  }

  const zones: Zone[] = zoneRows.map((zr) => {
    const rowMap = seatsByZone.get(zr.ZONE_ID)
    return {
      id: zr.EXT_ID,
      name: zr.NAME,
      tier: zr.TIER,
      path: zr.PATH_DATA ?? '',
      standing: zr.IS_STANDING === 'Y',
      capacity: zr.CAPACITY,
      ...(zr.LEVEL_NO !== null ? { level: zr.LEVEL_NO } : {}),
      ...(zr.LABEL_X !== null && zr.LABEL_Y !== null
        ? { labelAt: { x: zr.LABEL_X, y: zr.LABEL_Y } }
        : {}),
      ...(zr.FOCUS_X !== null && zr.FOCUS_Y !== null
        ? { focus: { x: zr.FOCUS_X, y: zr.FOCUS_Y } }
        : {}),
      rows: zr.IS_STANDING === 'Y' ? [] : [...(rowMap?.values() ?? [])],
    }
  })

  const layout: VenueLayout = {
    id: `venue-${venue.VENUE_ID}`,
    name: venue.NAME,
    kind: venue.KIND,
    bounds: { w: venue.WIDTH, h: venue.HEIGHT },
    assets: assetRows.map((a) => ({
      id: a.EXT_ID,
      kind: a.KIND,
      path: a.PATH_DATA ?? '',
      ...(a.LABEL !== null ? { label: a.LABEL } : {}),
      ...(a.LABEL_X !== null && a.LABEL_Y !== null
        ? { labelAt: { x: a.LABEL_X, y: a.LABEL_Y } }
        : {}),
    })),
    zones,
  }

  layoutCache.set(venueId, layout)
  return layout
}

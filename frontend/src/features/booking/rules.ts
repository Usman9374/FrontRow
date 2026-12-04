// Seat-picking rules (ROADMAP §3): pick N adjacent seats together, never strand a
// single empty seat, at most MAX_PER_ORDER tickets per order. Pure functions, so the
// same rules can be unit-tested and mirrored server-side in sp_hold_seats.

import type { Row, Seat } from '@/features/venue/types'

export const MAX_PER_ORDER = 6

export type PickResult = { ok: true; seats: Seat[] } | { ok: false; reason: string; seats?: Seat[] }

/** True when the seat can't be picked (sold, held, blocked, or already in my selection). */
export type Taken = (seatId: string) => boolean

interface Segment {
  start: number
  end: number // inclusive
}

/** Maximal runs of free seats whose columns are consecutive (aisles and taken seats break runs). */
function segments(row: Row, taken: Taken): Segment[] {
  const out: Segment[] = []
  let cur: Segment | null = null
  row.seats.forEach((s, i) => {
    const free = !taken(s.id)
    const adjacent = cur && row.seats[i - 1].col === s.col - 1
    if (free && cur && adjacent) cur.end = i
    else if (free) {
      cur = { start: i, end: i }
      out.push(cur)
    } else cur = null
  })
  return out
}

const leavesOrphan = (seg: Segment, start: number, n: number) =>
  start - seg.start === 1 || seg.end - (start + n - 1) === 1

/** Starts of the runs of n inside the segment that obey the no-orphan rule. */
function validStarts(seg: Segment, n: number): number[] {
  const all: number[] = []
  for (let s = seg.start; s + n - 1 <= seg.end; s++) all.push(s)
  const clean = all.filter((s) => !leavesOrphan(seg, s, n))
  // If every option strands a seat (e.g. 3 free, group of 2), it can't be avoided: allow it.
  return clean.length ? clean : all
}

/**
 * Plan a pick of n seats around the seat at `index` in the row: the hovered seat first,
 * then sliding left. Returns the seats or the reason the pick is refused.
 */
export function planPick(
  row: Row,
  index: number,
  n: number,
  taken: Taken,
  room: number,
): PickResult {
  const seat = row.seats[index]
  if (taken(seat.id)) return { ok: false, reason: 'This seat is not available.' }
  if (n > room)
    return {
      ok: false,
      reason:
        room <= 0
          ? `You can book up to ${MAX_PER_ORDER} tickets per order.`
          : `Only ${room} more ticket${room === 1 ? '' : 's'} fit in this order (max ${MAX_PER_ORDER}).`,
    }
  const seg = segments(row, taken).find((g) => g.start <= index && index <= g.end)!
  const len = seg.end - seg.start + 1
  if (len < n)
    return {
      ok: false,
      reason: `Only ${len} seat${len === 1 ? '' : 's'} together here. Pick a smaller group or another row.`,
    }

  const valid = new Set(validStarts(seg, n))
  const candidates: number[] = []
  for (let s = index; s >= Math.max(seg.start, index - n + 1); s--)
    if (s + n - 1 <= seg.end) candidates.push(s)
  const pick = candidates.find((s) => valid.has(s))
  if (pick !== undefined) return { ok: true, seats: row.seats.slice(pick, pick + n) }

  const s = candidates[0] ?? seg.start
  const run = row.seats.slice(s, s + n)
  const strandedIdx = s - seg.start === 1 ? seg.start : s + n
  const stranded = row.seats[strandedIdx]
  return {
    ok: false,
    seats: run,
    reason: `That would leave seat ${stranded?.label ?? ''} empty on its own. Shift over by one seat.`,
  }
}

/** Every seat in these rows that is part of at least one valid pick of n. */
export function pickableSeats(rows: Row[], n: number, taken: Taken): Set<string> {
  const out = new Set<string>()
  for (const row of rows) {
    for (const seg of segments(row, taken)) {
      if (seg.end - seg.start + 1 < n) continue
      for (const s of validStarts(seg, n)) for (let i = s; i < s + n; i++) out.add(row.seats[i].id)
    }
  }
  return out
}

// Live seat status: one full snapshot, then small deltas every few seconds
// (GET /events/:id/seat-status?since=version). Changed seats get a timestamp so the
// map can flash them, and the caller hears about every change.

import { useEffect, useRef, useState } from 'react'
import { venuesApi } from '@/api/venues'
import type { SeatStatus, ZoneCount } from './types'

export const POLL_MS = 3000

export interface LiveStatus {
  ready: boolean
  error: Error | null
  version: number
  status: Map<string, SeatStatus>
  zones: Record<string, ZoneCount>
  flashes: Map<string, number>
}

const empty: LiveStatus = {
  ready: false,
  error: null,
  version: 0,
  status: new Map(),
  zones: {},
  flashes: new Map(),
}

export function useSeatStatus(
  eventId: number,
  onChange?: (changes: [string, SeatStatus][], first: boolean) => void,
  /** Off for events that are over: nothing to poll. */
  enabled = true,
): LiveStatus {
  const [state, setState] = useState<LiveStatus>(empty)
  const cb = useRef(onChange)
  cb.current = onChange

  useEffect(() => {
    let alive = true
    let version: number | undefined
    let timer = 0
    const ctrl = new AbortController()
    setState(empty)
    if (!enabled) return

    const poll = async () => {
      if (document.hidden && version !== undefined) {
        timer = window.setTimeout(poll, POLL_MS)
        return
      }
      try {
        const res = await venuesApi.seatStatus(eventId, version, ctrl.signal)
        if (!alive) return
        const first = version === undefined
        version = res.version
        const now = performance.now()
        const changes = Object.entries(res.seats) as [string, SeatStatus][]
        setState((prev) => {
          const status = res.full ? new Map<string, SeatStatus>() : new Map(prev.status)
          if (!res.full)
            for (const [id, s] of changes) {
              if (s === 'available') status.delete(id)
              else status.set(id, s)
            }
          else for (const [id, s] of changes) if (s !== 'available') status.set(id, s)
          // Flash only real changes, never the first snapshot.
          const flashes = new Map([...prev.flashes].filter(([, t]) => now - t < 2000))
          if (!first && !res.full) for (const [id] of changes) flashes.set(id, now)
          return {
            ready: true,
            error: null,
            version: res.version,
            status,
            zones: res.zones,
            flashes,
          }
        })
        if (changes.length) cb.current?.(changes, first)
      } catch (e) {
        if (!alive || ctrl.signal.aborted) return
        setState((prev) => ({ ...prev, error: e as Error }))
      }
      if (alive) timer = window.setTimeout(poll, POLL_MS)
    }
    poll()
    return () => {
      alive = false
      ctrl.abort()
      clearTimeout(timer)
    }
  }, [eventId, enabled])

  return state
}

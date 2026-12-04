// What the customer has picked on the map, before a hold exists (phase 4 turns this into
// POST /holds). Kept in sessionStorage so a refresh doesn't lose the picks.

import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { TierKey } from '@/components/tiers'
import { MAX_PER_ORDER } from './rules'

export interface PickedSeat {
  id: string
  label: string
  row: string
  zoneId: string
  zoneName: string
  tier: TierKey
}

export interface PickedStanding {
  zoneId: string
  zoneName: string
  tier: TierKey
  qty: number
}

interface SelectionState {
  eventId: number | null
  groupSize: number
  seats: PickedSeat[]
  standing: PickedStanding[]
  /** Switch to an event; a different event starts an empty selection. */
  setEvent: (eventId: number) => void
  setGroupSize: (n: number) => void
  addSeats: (seats: PickedSeat[]) => void
  removeSeat: (id: string) => void
  /** Removes these seat ids and returns the ones that were in the selection. */
  dropSeats: (ids: string[]) => PickedSeat[]
  setStanding: (zone: Omit<PickedStanding, 'qty'>, qty: number) => void
  clear: () => void
}

export const selectionCount = (s: Pick<SelectionState, 'seats' | 'standing'>) =>
  s.seats.length + s.standing.reduce((n, x) => n + x.qty, 0)

export const useSelection = create<SelectionState>()(
  persist(
    (set, get) => ({
      eventId: null,
      groupSize: 2,
      seats: [],
      standing: [],
      setEvent: (eventId) => {
        if (get().eventId !== eventId) set({ eventId, seats: [], standing: [] })
      },
      setGroupSize: (n) => set({ groupSize: Math.max(1, Math.min(MAX_PER_ORDER, n)) }),
      addSeats: (seats) => {
        const s = get()
        const room = MAX_PER_ORDER - selectionCount(s)
        const fresh = seats.filter((x) => !s.seats.some((y) => y.id === x.id)).slice(0, room)
        set({ seats: [...s.seats, ...fresh] })
      },
      removeSeat: (id) => set({ seats: get().seats.filter((x) => x.id !== id) }),
      dropSeats: (ids) => {
        const drop = new Set(ids)
        const removed = get().seats.filter((x) => drop.has(x.id))
        if (removed.length) set({ seats: get().seats.filter((x) => !drop.has(x.id)) })
        return removed
      },
      setStanding: (zone, qty) => {
        const rest = get().standing.filter((x) => x.zoneId !== zone.zoneId)
        set({ standing: qty > 0 ? [...rest, { ...zone, qty }] : rest })
      },
      clear: () => set({ seats: [], standing: [] }),
    }),
    {
      name: 'frontrow.selection',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({
        eventId: s.eventId,
        groupSize: s.groupSize,
        seats: s.seats,
        standing: s.standing,
      }),
    },
  ),
)

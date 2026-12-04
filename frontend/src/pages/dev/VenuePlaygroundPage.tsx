// /dev/venues — tweak each generator's parameters and see the map rebuild live.
// Also a quick way to test the pick rules: fill a share of seats as sold and pick around them.

import { useMemo, useState } from 'react'
import { Container } from '@/components/PageHeader'
import { Tabs } from '@/components/Tabs'
import { TIERS, type TierKey } from '@/components/tiers'
import { MAX_PER_ORDER } from '@/features/booking/rules'
import {
  DEFAULT_PARAMS,
  generateLayout,
  layoutStats,
  type ParamsByKind,
} from '@/features/venue/generators'
import { Legend } from '@/features/venue/map/Legend'
import { VenueMap } from '@/features/venue/map/VenueMap'
import { ParamControl as Control } from '@/features/venue/params/ParamControl'
import { VENUE_FIELDS as FIELDS } from '@/features/venue/params/fields'
import type { Seat, SeatStatus, VenueKind, Zone } from '@/features/venue/types'
import { toast } from '@/components/toasts'

const DEMO_PRICES: Record<TierKey, number> = {
  vip: 1500000,
  premium: 600000,
  enclosure: 350000,
  standard: 150000,
  general: 70000,
  ga: 300000,
}

const KINDS: VenueKind[] = ['stadium', 'arena', 'theatre', 'ground', 'hall']

/** Deterministic fill so the same slider value always gives the same map. */
function fakeStatus(zones: Zone[], soldPct: number) {
  const status = new Map<string, SeatStatus>()
  if (soldPct <= 0) return status
  let a = 1234567
  const rand = () => {
    a = (a * 1103515245 + 12345) & 0x7fffffff
    return a / 0x7fffffff
  }
  for (const z of zones)
    for (const r of z.rows) {
      let sold = false
      for (const s of r.seats) {
        sold = rand() < (sold ? 0.8 : (soldPct * 0.2) / Math.max(0.05, 1 - soldPct))
        if (sold) status.set(s.id, 'sold')
        else if (rand() < 0.01) status.set(s.id, 'held')
      }
    }
  return status
}

export function VenuePlaygroundPage() {
  const [kind, setKind] = useState<VenueKind>('stadium')
  const [params, setParams] = useState<ParamsByKind>(() => structuredClone(DEFAULT_PARAMS))
  const [soldPct, setSoldPct] = useState(0.3)
  const [groupSize, setGroupSize] = useState(2)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [highlight, setHighlight] = useState<TierKey | null>(null)

  const { layout, ms } = useMemo(() => {
    const t = performance.now()
    const layout = generateLayout(kind, params[kind], {
      id: `dev-${kind}`,
      name: `Playground ${kind}`,
    })
    return { layout, ms: performance.now() - t }
  }, [kind, params])
  const stats = layoutStats(layout)
  const status = useMemo(() => fakeStatus(layout.zones, soldPct), [layout, soldPct])
  const zoneCounts = useMemo(() => {
    const out: Record<string, { left: number; capacity: number }> = {}
    for (const z of layout.zones) {
      let taken = z.standing ? Math.round(z.capacity * soldPct) : 0
      if (!z.standing)
        for (const r of z.rows) for (const s of r.seats) if (status.has(s.id)) taken++
      out[z.id] = { left: z.capacity - taken, capacity: z.capacity }
    }
    return out
  }, [layout, status, soldPct])
  const flashes = useMemo(() => new Map<string, number>(), [])

  const set = (key: string, value: unknown) => {
    setParams((p) => ({ ...p, [kind]: { ...p[kind], [key]: value } }))
    setPicked(new Set())
  }
  const values = params[kind] as unknown as Record<string, unknown>

  return (
    <Container className="pt-6 pb-16">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mono mb-2 text-xs tracking-[0.2em] text-brand uppercase">
            Dev · venue engine
          </p>
          <h1 className="text-3xl font-bold sm:text-4xl">Venue playground</h1>
        </div>
        <Tabs
          value={kind}
          onValueChange={(v) => {
            setKind(v as VenueKind)
            setPicked(new Set())
            setHighlight(null)
          }}
          items={KINDS.map((k) => ({ value: k, label: k[0].toUpperCase() + k.slice(1) }))}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="space-y-5 rounded-[var(--radius-card)] border border-line bg-surface p-4 lg:max-h-[calc(100dvh-160px)] lg:overflow-y-auto">
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <Stat label="Seats" value={stats.seats.toLocaleString()} />
            <Stat label="Standing" value={stats.standing.toLocaleString()} />
            <Stat label="Zones" value={String(stats.zones)} />
            <Stat label="Generated in" value={`${ms.toFixed(1)} ms`} />
          </dl>

          <div className="space-y-4">
            {FIELDS[kind].map((f) => (
              <Control
                key={f.key}
                field={f}
                value={values[f.key]}
                onChange={(v) => set(f.key, v)}
              />
            ))}
            <button
              type="button"
              className="text-xs text-ink-dim underline-offset-2 hover:text-ink hover:underline"
              onClick={() => {
                setParams((p) => ({ ...p, [kind]: structuredClone(DEFAULT_PARAMS[kind]) }))
                setPicked(new Set())
              }}
            >
              Reset to defaults
            </button>
          </div>

          <div className="space-y-4 border-t border-line pt-4">
            <Control
              field={{
                key: 'sold',
                label: 'Simulate sold',
                type: 'range',
                min: 0,
                max: 0.95,
                step: 0.05,
              }}
              value={soldPct}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => {
                setSoldPct(v as number)
                setPicked(new Set())
              }}
            />
            <Control
              field={{
                key: 'group',
                label: 'Pick together',
                type: 'range',
                min: 1,
                max: MAX_PER_ORDER,
              }}
              value={groupSize}
              onChange={(v) => setGroupSize(v as number)}
            />
            <p className="text-xs text-ink-dim">
              Picked <span className="mono text-ink">{picked.size}</span>.{' '}
              {picked.size > 0 && (
                <button
                  type="button"
                  className="underline underline-offset-2 hover:text-ink"
                  onClick={() => setPicked(new Set())}
                >
                  Clear
                </button>
              )}
            </p>
          </div>

          <Legend
            layout={layout}
            zoneCounts={zoneCounts}
            priceOf={(t) => DEMO_PRICES[t]}
            tierName={(t) => TIERS[t].label}
            highlight={highlight}
            onHighlight={setHighlight}
          />
        </aside>

        <div className="h-[70dvh] min-h-[460px] lg:h-[calc(100dvh-160px)]">
          <VenueMap
            layout={layout}
            status={status}
            zoneCounts={zoneCounts}
            priceOf={(t) => DEMO_PRICES[t]}
            tierName={(t) => TIERS[t].label}
            selected={picked}
            flashes={flashes}
            highlightTier={highlight}
            groupSize={groupSize}
            room={MAX_PER_ORDER - picked.size}
            onPick={(seats: Seat[]) => setPicked((p) => new Set([...p, ...seats.map((s) => s.id)]))}
            onUnpick={(s) =>
              setPicked((p) => {
                const n = new Set(p)
                n.delete(s.id)
                return n
              })
            }
            onStanding={(z) =>
              toast.info(z.name, `Standing zone · ${zoneCounts[z.id]?.left.toLocaleString()} left`)
            }
          />
        </div>
      </div>
    </Container>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-2 px-3 py-2">
      <dt className="text-[11px] text-ink-dim">{label}</dt>
      <dd className="mono font-semibold">{value}</dd>
    </div>
  )
}

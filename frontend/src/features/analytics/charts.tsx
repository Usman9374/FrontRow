// Recharts wrappers in the FrontRow look: CSS-variable colours (both themes), tier colours
// for tier series, and draw-in animation that turns off with Motion off / reduced motion.

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { TIERS } from '@/components/tiers'
import { formatPrice } from '@/lib/format'
import { useReducedMotion } from '@/motion/useReducedMotion'
import type { z } from 'zod'
import type { MovingAvgRow, RunningTotalRow, TierRankRow, TrendRow } from '@/api/schemas'
import { compactN, compactRs, SERIES, shortDay } from './format'

const axis = { stroke: 'var(--ink-dim)', fontSize: 11, tickLine: false, axisLine: false } as const
const grid = <CartesianGrid stroke="var(--line)" strokeDasharray="3 4" vertical={false} />

function useAnim() {
  const reduced = useReducedMotion()
  return {
    isAnimationActive: !reduced,
    animationDuration: 1100,
    animationEasing: 'ease-out' as const,
  }
}

type Fmt = (v: number, name: string) => string

function ChartTooltip({
  active,
  payload,
  label,
  fmt,
}: {
  active?: boolean
  payload?: readonly { dataKey?: unknown; name?: unknown; value?: unknown; color?: string }[]
  label?: unknown
  fmt: Fmt
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-line bg-surface/95 px-3 py-2 text-xs shadow-2 backdrop-blur">
      <p className="mb-1 font-medium">
        {typeof label === 'string' && /^\d{4}-/.test(label) ? shortDay(label) : String(label ?? '')}
      </p>
      {payload.map((p) => (
        <p key={String(p.dataKey)} className="flex items-center gap-2 text-ink-dim">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          {String(p.name)}:{' '}
          <span className="mono text-ink">{fmt(Number(p.value), String(p.name))}</span>
        </p>
      ))}
    </div>
  )
}

const tip = (fmt: Fmt) => (
  <Tooltip
    cursor={{ fill: 'var(--surface-2)', stroke: 'var(--line)' }}
    content={(p) => (
      <ChartTooltip active={p.active} payload={p.payload} label={p.label} fmt={fmt} />
    )}
  />
)

/** Dashboard: tickets and revenue per day. */
export function SalesAreaChart({
  data,
  height = 260,
}: {
  data: { day: string; tickets: number; revenue: number }[]
  height?: number
}) {
  const anim = useAnim()
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
        <defs>
          <linearGradient id="fr-rev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.45} />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
          </linearGradient>
        </defs>
        {grid}
        <XAxis dataKey="day" tickFormatter={shortDay} minTickGap={24} {...axis} />
        <YAxis yAxisId="rev" tickFormatter={compactRs} width={76} {...axis} />
        <YAxis yAxisId="t" orientation="right" tickFormatter={compactN} width={40} {...axis} />
        {tip((v, n) => (n === 'Revenue' ? formatPrice(v) : v.toLocaleString('en-PK')))}
        <Area
          yAxisId="rev"
          type="monotone"
          dataKey="revenue"
          name="Revenue"
          stroke="var(--brand)"
          strokeWidth={2}
          fill="url(#fr-rev)"
          {...anim}
        />
        <Line
          yAxisId="t"
          type="monotone"
          dataKey="tickets"
          name="Tickets"
          stroke="var(--tier-standard)"
          strokeWidth={1.5}
          dot={false}
          {...anim}
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}

/** Report 1: cumulative revenue per event. One line per event. */
export function RunningTotalChart({
  rows,
  height = 300,
}: {
  rows: z.infer<typeof RunningTotalRow>[]
  height?: number
}) {
  const anim = useAnim()
  const events = [...new Map(rows.map((r) => [r.eventId, r.eventTitle]))]
  const byDay = new Map<string, Record<string, number | string>>()
  for (const r of rows) {
    const d = byDay.get(r.day) ?? { day: r.day }
    d[`e${r.eventId}`] = r.runningRevenue
    byDay.set(r.day, d)
  }
  const data = [...byDay.values()].sort((a, b) => String(a.day).localeCompare(String(b.day)))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
        {grid}
        <XAxis dataKey="day" tickFormatter={shortDay} minTickGap={24} {...axis} />
        <YAxis tickFormatter={compactRs} width={76} {...axis} />
        {tip((v) => formatPrice(v))}
        <Legend
          iconType="circle"
          iconSize={8}
          wrapperStyle={{ fontSize: 12, color: 'var(--ink-dim)' }}
        />
        {events.map(([id, title], i) => (
          <Line
            key={id}
            type="monotone"
            dataKey={`e${id}`}
            name={title}
            stroke={SERIES[i % SERIES.length]}
            strokeWidth={2}
            dot={false}
            connectNulls
            {...anim}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  )
}

/** Report 2: daily tickets with the 7-day moving average over them. */
export function MovingAvgChart({
  rows,
  height = 300,
}: {
  rows: z.infer<typeof MovingAvgRow>[]
  height?: number
}) {
  const anim = useAnim()
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        {grid}
        <XAxis dataKey="day" tickFormatter={shortDay} minTickGap={24} {...axis} />
        <YAxis tickFormatter={compactN} width={48} {...axis} />
        {tip((v, n) =>
          n === '7-day average'
            ? v.toLocaleString('en-PK', { maximumFractionDigits: 1 })
            : v.toLocaleString('en-PK'),
        )}
        <Bar
          dataKey="tickets"
          name="Tickets"
          fill="var(--tier-general)"
          fillOpacity={0.35}
          radius={[4, 4, 0, 0]}
          {...anim}
        />
        <Line
          type="monotone"
          dataKey="movingAvg7"
          name="7-day average"
          stroke="var(--brand)"
          strokeWidth={2.5}
          dot={false}
          {...anim}
        />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

/** Report 3: one event's tiers ranked by revenue, coloured by tier. */
export function TierRankChart({
  rows,
  height = 300,
}: {
  rows: z.infer<typeof TierRankRow>[]
  height?: number
}) {
  const anim = useAnim()
  const data = [...rows]
    .sort((a, b) => a.rnk - b.rnk)
    .map((r) => ({ ...r, label: `#${r.rnk} ${r.tierName}` }))
  return (
    <ResponsiveContainer width="100%" height={Math.max(height, data.length * 52)}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 64, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--line)" strokeDasharray="3 4" horizontal={false} />
        <XAxis type="number" tickFormatter={compactRs} {...axis} />
        <YAxis
          type="category"
          dataKey="label"
          width={140}
          {...axis}
          tick={{ fill: 'var(--ink)', fontSize: 12 }}
        />
        {tip((v) => formatPrice(v))}
        <Bar dataKey="revenue" name="Revenue" radius={[0, 6, 6, 0]} {...anim}>
          {data.map((r) => (
            <Cell key={r.tierKey} fill={TIERS[r.tierKey].color} />
          ))}
          <LabelList
            dataKey="revenue"
            position="right"
            formatter={(v) => compactRs(Number(v))}
            style={{ fill: 'var(--ink-dim)', fontSize: 11 }}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Report 4: day-over-day change in tickets (LAG), green up and red down. */
export function TrendChart({
  rows,
  height = 300,
}: {
  rows: z.infer<typeof TrendRow>[]
  height?: number
}) {
  const anim = useAnim()
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        {grid}
        <XAxis dataKey="day" tickFormatter={shortDay} minTickGap={24} {...axis} />
        <YAxis tickFormatter={compactN} width={48} {...axis} />
        <ReferenceLine y={0} stroke="var(--ink-dim)" strokeOpacity={0.5} />
        {tip((v) => (v > 0 ? '+' : '') + v.toLocaleString('en-PK'))}
        <Bar dataKey="delta" name="Change vs day before" radius={[3, 3, 3, 3]} {...anim}>
          {rows.map((r) => (
            <Cell
              key={r.day}
              fill={r.delta > 0 ? 'var(--ok)' : r.delta < 0 ? 'var(--err)' : 'var(--line)'}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

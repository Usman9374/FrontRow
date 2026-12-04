// /studio/reports — the four analytics reports from the course brief. Each card shows the
// chart, one line on what it shows and the Oracle window-function query behind it.

import { useMemo, useState } from 'react'
import { useReport, useStudioEvents } from '@/api/studio'
import { Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { Container, PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { EmptyState, ErrorState } from '@/components/States'
import { Tabs } from '@/components/Tabs'
import { ChartCard } from '@/features/analytics/ChartCard'
import {
  MovingAvgChart,
  RunningTotalChart,
  TierRankChart,
  TrendChart,
} from '@/features/analytics/charts'
import { StudioNav } from '@/features/studio/StudioNav'
import { formatPrice } from '@/lib/format'
import { Icon } from '@/components/Icon'
import type { Report } from '@/api/schemas'
import type { UseQueryResult } from '@tanstack/react-query'

function Body<T extends Report>({
  q,
  render,
  height = 300,
}: {
  q: UseQueryResult<Report>
  render: (r: T) => React.ReactNode
  height?: number
}) {
  if (q.isError) return <ErrorState title="Couldn’t load this report" body={q.error.message} />
  // No data yet, or the previous selection's data shown while the new one loads.
  if (!q.data || q.isPlaceholderData) return <Skeleton className="w-full" style={{ height }} />
  if (q.data.rows.length === 0)
    return (
      <EmptyState
        icon="chart"
        title="No sales yet"
        body="This report fills in once tickets sell."
      />
    )
  return <>{render(q.data as T)}</>
}

export function ReportsPage() {
  const events = useStudioEvents()
  const listed = useMemo(
    () =>
      (events.data?.items ?? [])
        .filter((e) => e.status === 'PUBLISHED' || e.status === 'COMPLETED')
        .sort((a, b) => b.revenue - a.revenue),
    [events.data],
  )
  const [picked, setPicked] = useState<number | null>(null)
  const eventId = picked ?? listed[0]?.id ?? null
  const [days, setDays] = useState(30)

  const running = useReport('running-total')
  const moving = useReport('moving-avg', { days })
  const rank = useReport('tier-rank', eventId ? { eventId } : {})
  const trend = useReport('trend', eventId ? { eventId, days } : { days })

  // Running total: the top 5 events by revenue keep the chart readable.
  const top = new Set(listed.slice(0, 5).map((e) => e.id))
  const picker = (
    <Select
      className="w-full sm:w-72"
      aria-label="Event"
      value={eventId ? String(eventId) : undefined}
      onValueChange={(v) => setPicked(Number(v))}
      options={listed.map((e) => ({ value: String(e.id), label: e.title }))}
      placeholder="Pick an event"
    />
  )

  return (
    <Container className="pb-16">
      <PageHeader
        eyebrow="Organizer studio · analytics"
        title="Reports"
        body="Four reports built on Oracle window functions. The data here is shaped exactly like the query output, so the real backend drops in."
        actions={
          <Tabs
            value={String(days)}
            onValueChange={(v) => setDays(Number(v))}
            items={[
              { value: '14', label: '14 days' },
              { value: '30', label: '30 days' },
              { value: '60', label: '60 days' },
            ]}
          />
        }
      />
      <StudioNav />

      {events.isError ? (
        <ErrorState
          title="Couldn’t load your events"
          body={events.error.message}
          action={<Button onClick={() => void events.refetch()}>Try again</Button>}
        />
      ) : events.data && listed.length === 0 ? (
        <EmptyState
          icon="chart"
          title="No published events yet"
          body="Reports appear once one of your events is approved and selling."
        />
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          <ChartCard
            eyebrow="Report 1 · running total"
            title="Cumulative revenue per event (whole sale window)"
            shows="How each event’s revenue built up day by day since sales opened. Steeper = selling faster."
            sql={running.data?.sql}
          >
            <Body<Extract<Report, { type: 'running-total' }>>
              q={running}
              render={(r) => <RunningTotalChart rows={r.rows.filter((x) => top.has(x.eventId))} />}
            />
          </ChartCard>

          <ChartCard
            eyebrow="Report 2 · moving window"
            title="Tickets per day, 7-day moving average"
            shows="Daily tickets across all your events, smoothed over the last 7 days to show the real trend under weekday noise."
            sql={moving.data?.sql}
          >
            <Body<Extract<Report, { type: 'moving-avg' }>>
              q={moving}
              render={(r) => <MovingAvgChart rows={r.rows} />}
            />
          </ChartCard>

          <ChartCard
            eyebrow="Report 3 · partitioned ranking"
            title="Top tiers by revenue (all time)"
            shows="Tiers ranked by revenue within the chosen event (RANK partitioned by event). Ties share a rank."
            sql={rank.data?.sql}
            actions={picker}
          >
            <Body<Extract<Report, { type: 'tier-rank' }>>
              q={rank}
              render={(r) => {
                const rows = r.rows.filter((x) => x.eventId === eventId)
                return (
                  <>
                    <TierRankChart rows={rows} />
                    <p className="mt-3 text-xs text-ink-dim">
                      Total {formatPrice(rows.reduce((n, x) => n + x.revenue, 0))} from{' '}
                      {rows.reduce((n, x) => n + x.tickets, 0).toLocaleString('en-PK')} tickets.
                    </p>
                  </>
                )
              }}
            />
          </ChartCard>

          <ChartCard
            eyebrow="Report 4 · LAG trend"
            title="Day-over-day change in bookings"
            shows="Tickets sold each day minus the day before (LAG) for the chosen event. Green days beat the day before."
            sql={trend.data?.sql}
            actions={picker}
          >
            <Body<Extract<Report, { type: 'trend' }>>
              q={trend}
              render={(r) => {
                const rows = r.rows.filter((x) => x.eventId === eventId)
                const last = rows[rows.length - 1]
                return (
                  <>
                    {last && (
                      <p className="mb-3 flex items-center gap-2 text-sm">
                        <span
                          className={
                            last.direction === 'UP'
                              ? 'text-ok'
                              : last.direction === 'DOWN'
                                ? 'text-err'
                                : 'text-ink-dim'
                          }
                        >
                          <Icon
                            name={
                              last.direction === 'DOWN'
                                ? 'trend-down'
                                : last.direction === 'UP'
                                  ? 'trend-up'
                                  : 'trend-flat'
                            }
                            size={18}
                          />
                        </span>
                        <span>
                          Latest day:{' '}
                          <span className="mono">{last.tickets.toLocaleString('en-PK')}</span>{' '}
                          tickets,{' '}
                          <span className="mono">
                            {last.delta > 0 ? '+' : ''}
                            {last.delta.toLocaleString('en-PK')}
                          </span>{' '}
                          vs the day before.
                        </span>
                      </p>
                    )}
                    <TrendChart rows={rows} />
                  </>
                )
              }}
            />
          </ChartCard>
        </div>
      )}
    </Container>
  )
}

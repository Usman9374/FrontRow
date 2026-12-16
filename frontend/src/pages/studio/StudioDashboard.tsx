// /studio — the organizer dashboard: stat boxes with % change, sales over time and the
// next events on sale.

import { Link } from 'react-router'
import { useStudioStats } from '@/api/studio'
import { Badge, Skeleton } from '@/components/Badge'
import { buttonClass } from '@/components/buttonStyles'
import { Icon } from '@/components/Icon'
import { Container, PageHeader } from '@/components/PageHeader'
import { Stat } from '@/components/Stat'
import { ErrorState } from '@/components/States'
import { Tabs } from '@/components/Tabs'
import { ROLE_LABEL, useSession } from '@/features/auth/session'
import { ChartCard } from '@/features/analytics/ChartCard'
import { SalesAreaChart } from '@/features/analytics/charts'
import { compactRs } from '@/features/analytics/format'
import { OnboardingCard } from '@/features/studio/Onboarding'
import { StudioNav } from '@/features/studio/StudioNav'
import { formatDate, formatTime } from '@/lib/format'
import { Stagger, StaggerItem } from '@/motion/primitives'
import { useState } from 'react'

export function StudioDashboard() {
  const user = useSession((s) => s.user)!
  const [days, setDays] = useState(30)
  const stats = useStudioStats(days)
  const d = stats.data

  return (
    <Container className="pb-16">
      <PageHeader
        eyebrow={user.role === 'ADMIN' ? 'Organizer studio · all organizers' : 'Organizer studio'}
        title="Your events at a glance"
        body="Sales, occupancy and check-ins across your events."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="brand" dot>
              {ROLE_LABEL[user.role]} · {user.fullName}
            </Badge>
            <Link to="/studio/events/new" className={buttonClass('primary')}>
              <Icon name="plus" size={16} /> New event
            </Link>
          </div>
        }
      />
      <StudioNav />
      {user.role === 'ORGANIZER' && <OnboardingCard compact />}

      {stats.isError ? (
        <ErrorState
          body={stats.error.message}
          action={
            <button className={buttonClass('outline')} onClick={() => void stats.refetch()}>
              Try again
            </button>
          }
        />
      ) : (
        <>
          <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {d
              ? [
                  <Stat
                    key="t"
                    label="Tickets sold"
                    icon="ticket"
                    value={d.stats.ticketsSold.value}
                    changePct={d.stats.ticketsSold.changePct}
                    hint={`vs previous ${days} days`}
                  />,
                  <Stat
                    key="r"
                    label="Revenue"
                    icon="chart"
                    value={d.stats.revenue.value}
                    format={compactRs}
                    changePct={d.stats.revenue.changePct}
                    hint={`vs previous ${days} days`}
                  />,
                  <Stat
                    key="o"
                    label="Occupancy (on sale)"
                    icon="stadium"
                    value={d.stats.occupancyPct.value}
                    format={(n) => `${n.toFixed(1)}%`}
                    changePct={d.stats.occupancyPct.changePct}
                    changeUnit=" pts"
                    hint={`since ${days} days ago`}
                  />,
                  <Stat
                    key="c"
                    label="Checked in"
                    icon="scan"
                    value={d.stats.checkIns.value}
                    changePct={d.stats.checkIns.changePct}
                    hint={`vs previous ${days} days`}
                  />,
                ].map((el, i) => (
                  <StaggerItem key={i} index={i}>
                    {el}
                  </StaggerItem>
                ))
              : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[134px]" />)}
          </Stagger>

          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <ChartCard
              eyebrow="Sales"
              title={`Revenue and tickets, last ${days} days`}
              shows="Daily revenue (area) and tickets sold (line) across your published events."
              actions={
                <Tabs
                  value={String(days)}
                  onValueChange={(v) => setDays(Number(v))}
                  items={[
                    { value: '7', label: '7d' },
                    { value: '30', label: '30d' },
                    { value: '90', label: '90d' },
                  ]}
                />
              }
            >
              {d ? (
                <SalesAreaChart key={days} data={d.daily} height={280} />
              ) : (
                <Skeleton className="h-[280px] w-full" />
              )}
            </ChartCard>

            <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
              <header className="mb-3 flex items-center justify-between">
                <h2 className="text-lg font-semibold">Coming up</h2>
                <Link to="/studio/events" className="text-sm text-ink-dim hover:text-ink">
                  All events →
                </Link>
              </header>
              {!d ? (
                <div className="space-y-2">
                  {Array.from({ length: 4 }, (_, i) => (
                    <Skeleton key={i} className="h-16" />
                  ))}
                </div>
              ) : d.upcoming.length === 0 ? (
                <p className="py-8 text-center text-sm text-ink-dim">
                  Nothing on sale yet. Create an event to get started.
                </p>
              ) : (
                <ul className="divide-y divide-line">
                  {d.upcoming.map((e) => {
                    const pct = e.capacity ? Math.round((e.ticketsSold / e.capacity) * 100) : 0
                    return (
                      <li key={e.id} className="py-3">
                        <Link to={`/studio/events/${e.id}`} className="group block">
                          <div className="flex items-baseline justify-between gap-3">
                            <p className="truncate font-medium group-hover:text-brand">{e.title}</p>
                            <span className="mono shrink-0 text-xs text-ink-dim">{pct}%</span>
                          </div>
                          <p className="text-xs text-ink-dim">
                            {formatDate(e.startsAt)} · {formatTime(e.startsAt)} · {e.venueName}
                          </p>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
                            <div
                              className="h-full rounded-full bg-brand transition-[width] duration-700"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {[
              {
                to: '/studio/reports',
                icon: 'trend-up' as const,
                title: 'Reports',
                body: 'The four window-function reports.',
              },
              {
                to: '/studio/events',
                icon: 'calendar' as const,
                title: 'My events',
                body: 'Drafts, approvals and attendee lists.',
              },
              {
                to: '/studio/events/new',
                icon: 'plus' as const,
                title: 'New event',
                body: 'Pick a venue template and set prices.',
              },
            ].map((l) => (
              <Link
                key={l.to}
                to={l.to}
                className="group flex items-start gap-3 rounded-[var(--radius-card)] border border-line bg-surface p-4 transition-colors hover:border-ink-dim"
              >
                <span className="grid size-10 place-items-center rounded-xl bg-surface-2 text-brand">
                  <Icon name={l.icon} size={18} />
                </span>
                <span>
                  <span className="block font-medium group-hover:text-brand">{l.title}</span>
                  <span className="text-sm text-ink-dim">{l.body}</span>
                </span>
              </Link>
            ))}
          </div>
        </>
      )}
    </Container>
  )
}

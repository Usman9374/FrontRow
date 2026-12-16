// The new-host checklist: profile, venue (if they run one), first event, payout account.
// A full card on /studio/onboarding; a slim one on the dashboard until it's all done.

import { Link } from 'react-router'
import { useOrganizerProfile } from '@/api/studio'
import { Skeleton } from '@/components/Badge'
import { buttonClass } from '@/components/buttonStyles'
import { Icon } from '@/components/Icon'
import { cn } from '@/lib/cn'

export function OnboardingCard({ compact = false }: { compact?: boolean }) {
  const p = useOrganizerProfile()
  if (p.isLoading) return compact ? null : <Skeleton className="h-64" />
  if (!p.data) return null
  const d = p.data
  const steps = [
    {
      done: d.steps.profile,
      title: 'Finish your profile',
      body: 'Phone, city and a short bio, so buyers know who is hosting.',
      to: '/studio/profile',
      cta: 'Edit profile',
    },
    ...(d.ownsVenue
      ? [
          {
            done: d.steps.venue,
            title: 'Build your venue',
            body: 'Pick a template (stadium, arena, theatre, ground or hall), shape the stands and add facilities. You can reuse it for every event.',
            to: '/studio/events/new?venue=new',
            cta: 'Build a venue',
          },
        ]
      : []),
    {
      done: d.steps.event,
      title: 'Create your first event',
      body: 'Basics, schedule, venue, ticket tiers, policies and photos. Save a draft any time.',
      to: '/studio/events/new',
      cta: 'New event',
    },
    {
      done: d.steps.payout,
      title: 'Add a payout account',
      body: 'Where your ticket money goes, 3 days after each event.',
      to: '/studio/profile#payout',
      cta: 'Add account',
    },
  ]
  const left = steps.filter((s) => !s.done).length
  if (compact && left === 0) return null

  return (
    <section
      className={cn(
        'rounded-[var(--radius-card)] border border-line bg-surface',
        compact ? 'mb-8 p-5' : 'p-6 sm:p-8',
      )}
    >
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className={cn('font-semibold', compact ? 'text-lg' : 'text-2xl')}>
            {left === 0 ? 'You’re all set' : `Get ${d.orgName} ready to sell`}
          </h2>
          <p className="text-sm text-ink-dim">
            {steps.length - left} of {steps.length} done
          </p>
        </div>
        <div className="h-2 w-40 overflow-hidden rounded-full bg-surface-3">
          <div
            className="h-full rounded-full bg-brand transition-[width]"
            style={{ width: `${((steps.length - left) / steps.length) * 100}%` }}
          />
        </div>
      </header>
      <ol className={cn('grid gap-3', compact ? 'md:grid-cols-4' : '')}>
        {steps.map((s, i) => (
          <li
            key={s.title}
            className={cn(
              'flex gap-3 rounded-2xl border p-4',
              s.done ? 'border-ok/30 bg-ok/6' : 'border-line bg-surface-2',
            )}
          >
            <span
              className={cn(
                'grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold',
                s.done ? 'bg-ok text-white' : 'bg-surface-3 text-ink-dim',
              )}
            >
              {s.done ? <Icon name="check" size={14} /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{s.title}</p>
              {!compact && <p className="mt-0.5 text-sm text-ink-dim">{s.body}</p>}
              {!s.done && (
                <Link
                  to={s.to}
                  className={cn(buttonClass(compact ? 'ghost' : 'outline', 'sm'), 'mt-2 -ml-1')}
                >
                  {s.cta} <Icon name="chevron-right" size={14} />
                </Link>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

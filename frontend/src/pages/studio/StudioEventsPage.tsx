// /studio/events — the organizer's events: search, status tabs, submit drafts for approval.

import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { StudioEvent } from '@/api/schemas'
import { useStudioEvents, useSubmitEvent } from '@/api/studio'
import { ApiError } from '@/api/client'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonStyles'
import { DataTable, type Column } from '@/components/DataTable'
import { Poster } from '@/components/EventCard'
import { Icon } from '@/components/Icon'
import { Input } from '@/components/Input'
import { Container, PageHeader } from '@/components/PageHeader'
import { ErrorState } from '@/components/States'
import { Tabs } from '@/components/Tabs'
import { toast } from '@/components/toasts'
import { StatusBadge } from '@/features/studio/StatusBadge'
import { StudioNav } from '@/features/studio/StudioNav'
import { formatDate, formatPrice } from '@/lib/format'

const STATUSES = [
  { value: '', label: 'All' },
  { value: 'DRAFT', label: 'Drafts' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'REJECTED', label: 'Changes requested' },
  { value: 'PUBLISHED', label: 'On sale' },
  { value: 'COMPLETED', label: 'Completed' },
]

export function StudioEventsPage() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const status = params.get('status') ?? ''
  const [text, setText] = useState(q)
  const events = useStudioEvents({ q: q || undefined, status: status || undefined })
  const submit = useSubmitEvent()

  const set = (k: string, v: string) =>
    setParams(
      (p) => {
        if (v) p.set(k, v)
        else p.delete(k)
        return p
      },
      { replace: true },
    )

  const onSubmit = (e: StudioEvent) =>
    submit.mutate(e.id, {
      onSuccess: () => toast.ok('Sent for approval', `${e.title} is waiting for an admin.`),
      onError: (err) =>
        toast.err('Couldn’t submit', err instanceof ApiError ? err.message : undefined),
    })

  const columns: Column<StudioEvent>[] = [
    {
      key: 'event',
      header: 'Event',
      cell: (e) => (
        <div className="flex min-w-0 items-center gap-3">
          <div className="hidden size-11 shrink-0 overflow-hidden rounded-lg sm:block">
            <Poster hue={e.posterHue} category={e.category} image={e.posterUrl} compact />
          </div>
          <div className="min-w-0 text-left">
            <p className="truncate font-medium">{e.title}</p>
            <p className="truncate text-xs text-ink-dim">
              {e.venueName} · {e.city}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      cell: (e) => <span className="whitespace-nowrap">{formatDate(e.startsAt)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (e) => (
        <div className="flex flex-col items-end gap-1 md:items-start">
          <StatusBadge event={e} />
          {e.rejectReason && <span className="max-w-56 text-xs text-err">{e.rejectReason}</span>}
        </div>
      ),
    },
    {
      key: 'sold',
      header: 'Sold',
      align: 'right',
      cell: (e) => (
        <span className="mono whitespace-nowrap">
          {e.ticketsSold.toLocaleString('en-PK')}
          <span className="text-ink-dim"> / {e.capacity.toLocaleString('en-PK')}</span>
        </span>
      ),
    },
    {
      key: 'rev',
      header: 'Revenue',
      align: 'right',
      hideOnMobile: true,
      cell: (e) => <span className="mono">{formatPrice(e.revenue)}</span>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      cell: (e) => (
        <div className="flex justify-end gap-1.5">
          {e.status === 'DRAFT' && (
            <Button
              size="sm"
              variant="secondary"
              loading={submit.isPending && submit.variables === e.id}
              onClick={() => onSubmit(e)}
            >
              <Icon name="send" size={14} /> Submit
            </Button>
          )}
          {(e.status === 'PUBLISHED' || e.status === 'COMPLETED') && (
            <Link to={`/studio/events/${e.id}/bookings`} className={buttonClass('ghost', 'sm')}>
              <Icon name="users" size={14} /> Attendees
            </Link>
          )}
          {e.status !== 'COMPLETED' && e.status !== 'CANCELLED' && (
            <Link
              to={`/studio/events/${e.id}/edit`}
              className={buttonClass('ghost', 'sm')}
              aria-label={`Edit ${e.title}`}
            >
              <Icon name="edit" size={14} /> Edit
            </Link>
          )}
        </div>
      ),
    },
  ]

  return (
    <Container className="pb-16">
      <PageHeader
        eyebrow="Organizer studio"
        title="My events"
        body="Create a draft, submit it for approval, and it goes on sale once an admin approves it."
        actions={
          <Link to="/studio/events/new" className={buttonClass('primary')}>
            <Icon name="plus" size={16} /> New event
          </Link>
        }
      />
      <StudioNav />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <form
          className="w-full lg:w-80"
          onSubmit={(ev) => {
            ev.preventDefault()
            set('q', text.trim())
          }}
        >
          <Input
            aria-label="Search events"
            placeholder="Search title, venue or city"
            value={text}
            onChange={(ev) => {
              setText(ev.target.value)
              if (ev.target.value === '') set('q', '')
            }}
            leading={<Icon name="search" size={16} />}
          />
        </form>
        <div className="overflow-x-auto">
          <Tabs value={status} onValueChange={(v) => set('status', v)} items={STATUSES} />
        </div>
      </div>

      {events.isError ? (
        <ErrorState body={events.error.message} />
      ) : (
        <DataTable
          rows={events.data?.items}
          columns={columns}
          rowKey={(e) => e.id}
          loading={events.isFetching}
          empty={{
            icon: 'calendar',
            title: q || status ? 'No events match' : 'No events yet',
            body:
              q || status
                ? 'Try another search or status.'
                : 'Create your first event to get started.',
          }}
        />
      )}
    </Container>
  )
}

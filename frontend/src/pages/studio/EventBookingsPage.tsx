// /studio/events/:id/bookings — bookings and attendees for one event: search, filter by
// status and tier, page through, export the filtered list as CSV.

import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import type { AttendeeRow } from '@/api/schemas'
import { studioApi, useAttendees, useStudioEvent } from '@/api/studio'
import { ApiError } from '@/api/client'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { Icon } from '@/components/Icon'
import { Input } from '@/components/Input'
import { Container, PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { Stat } from '@/components/Stat'
import { ErrorState } from '@/components/States'
import { TierChip } from '@/components/TierChip'
import { toast } from '@/components/toasts'
import { StatusBadge } from '@/features/studio/StatusBadge'
import { StudioNav } from '@/features/studio/StudioNav'
import { downloadCsv, toCsv } from '@/lib/csv'
import { formatDate, formatPrice, formatRs, formatTime } from '@/lib/format'

const PAGE = 50

/** The most rows one CSV export asks for. */
const EXPORT_CAP = 20_000

/** `2026-12-04 19:30` in the viewer's time zone (spreadsheets read it as a date). */
const localStamp = (iso: string) => {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function EventBookingsPage({
  embedded = false,
  onOpen,
}: {
  /** Inside the event hub: no page header, and rows open the booking drawer. */
  embedded?: boolean
  onOpen?: (bookingId: number) => void
} = {}) {
  const id = Number(useParams().id)
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const status = params.get('status') ?? 'all'
  const tier = params.get('tier') ?? 'all'
  const page = Number(params.get('page') ?? 1)
  const [text, setText] = useState(q)
  const [exporting, setExporting] = useState(false)

  const event = useStudioEvent(id)
  const filters = {
    q: q || undefined,
    status: status === 'all' ? undefined : status,
    tier: tier === 'all' ? undefined : tier,
  }
  const list = useAttendees(id, { ...filters, page, pageSize: PAGE })

  const set = (k: string, v: string) =>
    setParams(
      (p) => {
        if (v && v !== 'all') p.set(k, v)
        else p.delete(k)
        if (k !== 'page') p.delete('page')
        return p
      },
      { replace: true },
    )

  const exportCsv = async () => {
    setExporting(true)
    try {
      const all = await studioApi.attendees(id, { ...filters, page: 1, pageSize: EXPORT_CAP })
      const csv = toCsv(all.items, [
        { header: 'Booking ref', value: (r) => r.ref },
        { header: 'Name', value: (r) => r.name },
        { header: 'Email', value: (r) => r.email },
        { header: 'Tier', value: (r) => r.tierName },
        { header: 'Tickets', value: (r) => r.qty },
        { header: 'Total (Rs)', value: (r) => Math.round(r.total / 100) },
        { header: 'Status', value: (r) => r.status },
        { header: 'Checked in', value: (r) => r.checkedIn },
        { header: 'Booked at', value: (r) => localStamp(r.createdAt) },
      ])
      const slug = (event.data?.title ?? `event-${id}`)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
      downloadCsv(`${slug}-attendees.csv`, csv)
      if (all.total > all.items.length)
        toast.info(
          'CSV exported (first rows only)',
          `${all.items.length.toLocaleString('en-PK')} of ${all.total.toLocaleString('en-PK')} rows. Narrow the filters to export the rest.`,
        )
      else toast.ok('CSV exported', `${all.items.length.toLocaleString('en-PK')} rows.`)
    } catch (e) {
      toast.err('Export failed', e instanceof ApiError ? e.message : undefined)
    } finally {
      setExporting(false)
    }
  }

  const columns: Column<AttendeeRow>[] = [
    {
      key: 'name',
      header: 'Attendee',
      cell: (r) => (
        <div className="min-w-0 text-left">
          <p className="truncate font-medium">
            {r.name}
            {!r.synthetic && (
              <Badge tone="brand" className="ml-2 align-middle">
                live
              </Badge>
            )}
          </p>
          <p className="truncate text-xs text-ink-dim">{r.email}</p>
        </div>
      ),
    },
    {
      key: 'ref',
      header: 'Booking',
      hideOnMobile: true,
      cell: (r) => <span className="mono text-xs">{r.ref}</span>,
    },
    { key: 'tier', header: 'Tier', cell: (r) => <TierChip tier={r.tierKey} label={r.tierName} /> },
    {
      key: 'qty',
      header: 'Tickets',
      align: 'right',
      cell: (r) => <span className="mono">{r.qty}</span>,
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      cell: (r) => <span className="mono">{formatPrice(r.total)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) =>
        r.status === 'CANCELLED' ? (
          <Badge tone="err">Cancelled</Badge>
        ) : r.status === 'REFUNDED' ? (
          <Badge tone="err">Refunded</Badge>
        ) : r.source === 'COMP' ? (
          <Badge tone="brand">Guest list</Badge>
        ) : r.refundedAmount ? (
          <Badge tone="warn">Part refund</Badge>
        ) : r.checkedIn > 0 ? (
          <Badge tone="ok" dot>
            In {r.checkedIn}/{r.qty}
          </Badge>
        ) : (
          <Badge tone="neutral">Confirmed</Badge>
        ),
    },
    {
      key: 'at',
      header: 'Booked',
      hideOnMobile: true,
      cell: (r) => (
        <span className="text-xs whitespace-nowrap text-ink-dim">
          {formatDate(r.createdAt)} · {formatTime(r.createdAt)}
        </span>
      ),
    },
    ...(onOpen
      ? [
          {
            key: 'manage',
            header: '',
            align: 'right' as const,
            cell: (r: AttendeeRow) =>
              r.id ? (
                <Button size="sm" variant="outline" onClick={() => onOpen(r.id!)}>
                  Manage
                </Button>
              ) : (
                <span
                  className="text-xs text-ink-dim"
                  title="Sales history imported with the event"
                >
                  history
                </span>
              ),
          },
        ]
      : []),
  ]

  const e = event.data
  const s = list.data?.summary
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE)) : 1

  if (event.isError)
    return (
      <Container className="py-16">
        <ErrorState body={event.error.message} />
      </Container>
    )

  const exportButton = (
    <Button
      variant="outline"
      loading={exporting}
      onClick={() => void exportCsv()}
      disabled={!list.data?.total}
    >
      <Icon name="download" size={16} /> Export CSV
    </Button>
  )

  const body = (
    <>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {s ? (
          <>
            <Stat label="Bookings" icon="list" value={s.bookings} />
            <Stat label="Tickets" icon="ticket" value={s.tickets} />
            <Stat label="Revenue (net)" icon="chart" value={s.revenue} format={formatRs} />
            <Stat label="Checked in" icon="scan" value={s.checkedIn} />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[110px]" />)
        )}
      </div>
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-end">
        <form
          className="w-full md:w-80"
          onSubmit={(ev) => {
            ev.preventDefault()
            set('q', text.trim())
          }}
        >
          <Input
            label="Search"
            placeholder="Name, email or booking ref"
            value={text}
            onChange={(ev) => {
              setText(ev.target.value)
              if (ev.target.value === '') set('q', '')
            }}
            leading={<Icon name="search" size={16} />}
          />
        </form>
        <Select
          className="md:w-44"
          label="Status"
          value={status}
          onValueChange={(v) => set('status', v)}
          options={[
            { value: 'all', label: 'Any status' },
            { value: 'CONFIRMED', label: 'Confirmed' },
            { value: 'CANCELLED', label: 'Cancelled' },
            { value: 'REFUNDED', label: 'Refunded' },
          ]}
        />
        <Select
          className="md:w-52"
          label="Tier"
          value={tier}
          onValueChange={(v) => set('tier', v)}
          options={[
            { value: 'all', label: 'Every tier' },
            ...(e?.tiers ?? []).map((t) => ({ value: t.tierKey, label: t.name })),
          ]}
        />
        {list.data && (
          <p className="text-sm text-ink-dim md:ml-auto md:pb-2.5">
            {list.data.total.toLocaleString('en-PK')} {list.data.total === 1 ? 'row' : 'rows'}
          </p>
        )}
      </div>

      {list.isError ? (
        <ErrorState body={list.error.message} />
      ) : (
        <DataTable
          rows={list.data?.items}
          columns={columns}
          rowKey={(r) => `${r.ref}-${r.tierKey}`}
          loading={list.isFetching}
          empty={{
            icon: 'users',
            title: 'No bookings match',
            body: 'Try another search or filter.',
          }}
        />
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => set('page', String(page - 1))}
          >
            Previous
          </Button>
          <span className="mono px-2 text-sm text-ink-dim">
            {page} / {pages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pages}
            onClick={() => set('page', String(page + 1))}
          >
            Next
          </Button>
        </nav>
      )}
    </>
  )

  if (embedded)
    return (
      <div>
        <div className="mb-4 flex justify-end">{exportButton}</div>
        {body}
      </div>
    )

  return (
    <Container className="pb-16">
      <PageHeader
        eyebrow={
          <Link to="/studio/events" className="hover:underline">
            ← My events
          </Link>
        }
        title={e ? e.title : <Skeleton className="h-12 w-80" />}
        body={
          e
            ? `${formatDate(e.startsAt)} · ${formatTime(e.startsAt)} · ${e.venueName}, ${e.city}`
            : undefined
        }
        actions={
          <div className="flex items-center gap-3">
            {e && <StatusBadge event={e} />}
            <Link to={`/studio/events/${id}`} className="text-sm text-brand hover:underline">
              Manage event
            </Link>
            {exportButton}
          </div>
        }
      />
      <StudioNav />

      {body}
    </Container>
  )
}

// /admin — platform overview, users and roles, the event approval queue and the audit log.
// /admin/users, /admin/events and /admin/audit open the matching tab.

import { useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { ApiError } from '@/api/client'
import {
  useAdminEvents,
  useAdminStats,
  useAdminUsers,
  useAudit,
  usePatchUser,
  useReviewEvent,
} from '@/api/admin'
import { useVenueLayout } from '@/api/studio'
import {
  AGE_LABEL,
  EVENT_TYPE_LABEL,
  REFUND_LABEL,
  type AdminUser,
  type AuditRow,
  type Role,
  type StudioEvent,
} from '@/api/schemas'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonStyles'
import { DataTable, type Column } from '@/components/DataTable'
import { Dialog } from '@/components/Dialog'
import { Poster } from '@/components/EventCard'
import { Icon } from '@/components/Icon'
import { FieldError, Input, Label } from '@/components/Input'
import { Container, PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { Stat } from '@/components/Stat'
import { EmptyState, ErrorState } from '@/components/States'
import { Tabs } from '@/components/Tabs'
import { toast } from '@/components/toasts'
import { ROLE_LABEL, useSession } from '@/features/auth/session'
import { ChartCard } from '@/features/analytics/ChartCard'
import { SalesAreaChart } from '@/features/analytics/charts'
import { compactRs } from '@/features/analytics/format'
import { VenuePreview } from '@/features/venue/VenuePreview'
import { cn } from '@/lib/cn'
import { formatDate, formatPrice, formatTime } from '@/lib/format'
import { useDebounced } from '@/lib/useDebounced'

const TABS = ['overview', 'users', 'approvals', 'audit'] as const
type Tab = (typeof TABS)[number]
const PATH_TAB: Record<string, Tab> = {
  '/admin/users': 'users',
  '/admin/events': 'approvals',
  '/admin/audit': 'audit',
}

export function AdminPage() {
  const { pathname } = useLocation()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const fromQuery = params.get('tab') as Tab | null
  const tab: Tab =
    fromQuery && TABS.includes(fromQuery) ? fromQuery : (PATH_TAB[pathname] ?? 'overview')
  const pending = useAdminEvents('PENDING')

  const go = (t: string) => {
    if (pathname !== '/admin') navigate(`/admin?tab=${t}`, { replace: true })
    else setParams(t === 'overview' ? {} : { tab: t }, { replace: true })
  }

  return (
    <Container className="pb-16">
      <PageHeader
        eyebrow="Admin"
        title="Platform overview"
        body="Users, roles, event approvals and the audit trail."
      />
      <div className="-mt-2 mb-8 overflow-x-auto">
        <Tabs
          value={tab}
          onValueChange={go}
          items={[
            { value: 'overview', label: 'Overview' },
            { value: 'users', label: 'Users' },
            {
              value: 'approvals',
              label: (
                <span className="inline-flex items-center gap-2">
                  Approvals
                  {!!pending.data?.items.length && (
                    <span className="mono grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1 text-[11px] text-brand-ink">
                      {pending.data.items.length}
                    </span>
                  )}
                </span>
              ),
            },
            { value: 'audit', label: 'Audit log' },
          ]}
        />
      </div>
      {tab === 'overview' && <Overview onTab={go} />}
      {tab === 'users' && <Users />}
      {tab === 'approvals' && <Approvals />}
      {tab === 'audit' && <Audit />}
    </Container>
  )
}

function Overview({ onTab }: { onTab: (t: Tab) => void }) {
  const stats = useAdminStats()
  const d = stats.data
  if (stats.isError) return <ErrorState body={stats.error.message} />
  const users = d ? Object.values(d.usersByRole).reduce((n, x) => n + x, 0) : 0
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {d ? (
          <>
            <Stat label="Active users" icon="users" value={users} />
            <Stat label="Published events" icon="calendar" value={d.events.published} />
            <Stat label="Revenue, 30 days" icon="chart" value={d.revenue30d} format={compactRs} />
            <Stat label="Check-ins today" icon="scan" value={d.checkInsToday} />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[110px]" />)
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <ChartCard
          eyebrow="Platform"
          title="Sales, last 30 days"
          shows="Revenue and tickets across every organizer’s events."
        >
          {d ? <SalesAreaChart data={d.daily} /> : <Skeleton className="h-[260px]" />}
        </ChartCard>
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => onTab('approvals')}
            className="flex w-full items-center justify-between rounded-[var(--radius-card)] border border-line bg-surface p-5 text-left transition-colors hover:border-ink-dim"
          >
            <span>
              <span className="block text-sm text-ink-dim">Waiting for approval</span>
              <span className="mono text-3xl font-semibold">{d?.events.pending ?? '–'}</span>
            </span>
            <Icon name="chevron-right" />
          </button>
          <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
            <p className="mb-3 text-sm text-ink-dim">Active users by role</p>
            <ul className="space-y-2 text-sm">
              {d &&
                (Object.entries(d.usersByRole) as [Role, number][]).map(([r, n]) => (
                  <li key={r} className="flex justify-between">
                    <span>{ROLE_LABEL[r]}</span>
                    <span className="mono">{n}</span>
                  </li>
                ))}
              {d && d.disabledUsers > 0 && (
                <li className="flex justify-between text-ink-dim">
                  <span>Deactivated</span>
                  <span className="mono">{d.disabledUsers}</span>
                </li>
              )}
            </ul>
          </div>
          <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
            <p className="text-sm text-ink-dim">Bookings today</p>
            <p className="mono text-2xl font-semibold">
              {d?.bookingsToday.toLocaleString('en-PK') ?? '–'}
            </p>
            <p className="mt-1 text-xs text-ink-dim">
              {d ? `${d.ticketsSold30d.toLocaleString('en-PK')} tickets in 30 days` : ''}
            </p>
          </div>
          <Link to="/dev/retry-lab" className={buttonClass('outline', 'md', 'w-full')}>
            <Icon name="sparkle" size={16} /> Open the Retry Lab (T09–T11)
          </Link>
        </div>
      </div>
    </div>
  )
}

const ROLES: Role[] = ['CUSTOMER', 'ORGANIZER', 'STAFF', 'ADMIN']

function Users() {
  const me = useSession((s) => s.user)!
  const [q, setQ] = useState('')
  const [role, setRole] = useState('all')
  const search = useDebounced(q.trim())
  const users = useAdminUsers({ q: search || undefined, role: role === 'all' ? undefined : role })
  const patch = usePatchUser()
  const [confirm, setConfirm] = useState<AdminUser | null>(null)

  const change = (
    u: AdminUser,
    p: { role?: Role; status?: 'ACTIVE' | 'DISABLED' },
    done?: () => void,
  ) =>
    patch.mutate(
      { id: u.id, patch: p },
      {
        onSuccess: (r) => {
          toast.ok(
            'User updated',
            `${r.fullName} is now ${ROLE_LABEL[r.role].toLowerCase()}, ${r.status.toLowerCase()}.`,
          )
          done?.()
        },
        onError: (e) =>
          toast.err('Couldn’t update the user', e instanceof ApiError ? e.message : undefined),
      },
    )

  const columns: Column<AdminUser>[] = [
    {
      key: 'name',
      header: 'User',
      cell: (u) => (
        <div className="min-w-0 text-left">
          <p className="truncate font-medium">
            {u.fullName} {u.id === me.id && <span className="text-xs text-ink-dim">(you)</span>}
          </p>
          <p className="truncate text-xs text-ink-dim">
            {u.email}
            {u.orgName && <span className="text-ink"> · {u.orgName}</span>}
          </p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      cell: (u) =>
        u.id === me.id ? (
          <Badge tone="brand">{ROLE_LABEL[u.role]}</Badge>
        ) : (
          <Select
            className="w-40"
            aria-label={`Role for ${u.fullName}`}
            value={u.role}
            onValueChange={(v) => v !== u.role && change(u, { role: v as Role })}
            options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
          />
        ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (u) => (
        <Badge tone={u.status === 'ACTIVE' ? 'ok' : 'err'} dot>
          {u.status === 'ACTIVE' ? 'Active' : 'Deactivated'}
        </Badge>
      ),
    },
    {
      key: 'b',
      header: 'Bookings',
      align: 'right',
      hideOnMobile: true,
      cell: (u) => <span className="mono">{u.bookings}</span>,
    },
    {
      key: 'e',
      header: 'Events',
      align: 'right',
      hideOnMobile: true,
      cell: (u) => <span className="mono">{u.events}</span>,
    },
    {
      key: 'act',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      cell: (u) =>
        u.id === me.id ? null : u.status === 'ACTIVE' ? (
          <Button size="sm" variant="ghost" onClick={() => setConfirm(u)}>
            Deactivate
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => change(u, { status: 'ACTIVE' })}>
            Reactivate
          </Button>
        ),
    },
  ]

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <Input
          className="sm:w-80"
          label="Search"
          placeholder="Name or email"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          leading={<Icon name="search" size={16} />}
        />
        <Select
          className="sm:w-48"
          label="Role"
          value={role}
          onValueChange={setRole}
          options={[
            { value: 'all', label: 'Every role' },
            ...ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] })),
          ]}
        />
      </div>
      {users.isError ? (
        <ErrorState body={users.error.message} />
      ) : (
        <DataTable
          rows={users.data?.items}
          columns={columns}
          rowKey={(u) => u.id}
          loading={users.isFetching}
          empty={{ icon: 'users', title: 'No users match' }}
        />
      )}
      <Dialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Deactivate ${confirm?.fullName ?? ''}?`}
        description="They are signed out everywhere and can’t log in until you reactivate them. Their bookings and events stay."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={patch.isPending}
              onClick={() =>
                confirm && change(confirm, { status: 'DISABLED' }, () => setConfirm(null))
              }
            >
              Deactivate
            </Button>
          </>
        }
      />
    </>
  )
}

function Approvals() {
  const events = useAdminEvents('PENDING')
  if (events.isError) return <ErrorState body={events.error.message} />
  if (!events.data)
    return (
      <div className="space-y-4">
        {Array.from({ length: 2 }, (_, i) => (
          <Skeleton key={i} className="h-56" />
        ))}
      </div>
    )
  if (events.data.items.length === 0)
    return (
      <EmptyState
        icon="shield"
        title="Nothing waiting"
        body="Events organizers submit for approval show up here."
      />
    )
  return (
    <div className="space-y-4">
      {events.data.items.map((e) => (
        <ApprovalCard key={e.id} event={e} />
      ))}
    </div>
  )
}

function ApprovalCard({ event: e }: { event: StudioEvent }) {
  const layout = useVenueLayout(e.venueId)
  const review = useReviewEvent()
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string>()

  const decide = (approve: boolean) =>
    review.mutate(
      { id: e.id, approve, reason },
      {
        onSuccess: () => {
          toast.ok(approve ? 'Approved and published' : 'Sent back to the organizer', e.title)
          setRejecting(false)
        },
        onError: (err) => {
          if (err instanceof ApiError && err.field === 'reason') setError(err.message)
          else
            toast.err(
              'Couldn’t update the event',
              err instanceof ApiError ? err.message : undefined,
            )
        },
      },
    )

  return (
    <article className="grid gap-5 rounded-[var(--radius-card)] border border-line bg-surface p-5 md:grid-cols-[180px_minmax(0,1fr)_200px]">
      <div className="aspect-[4/3] overflow-hidden rounded-2xl md:aspect-square">
        <Poster hue={e.posterHue} category={e.category} image={e.posterUrl} />
      </div>
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="warn" dot>
            Pending approval
          </Badge>
          <span className="text-xs text-ink-dim">by {e.organizerName}</span>
        </div>
        <h3 className="text-xl font-semibold">{e.title}</h3>
        <p className="text-sm text-ink-dim">{e.subtitle}</p>
        <p className="line-clamp-3 text-sm">{e.description}</p>
        {e.details && (
          <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
            {[
              EVENT_TYPE_LABEL[e.details.eventType],
              AGE_LABEL[e.details.ageLimit],
              REFUND_LABEL[e.details.refundPolicy],
              e.details.lineup.length ? `${e.details.lineup.length} in lineup` : null,
              e.details.sessions.length ? `${e.details.sessions.length} days` : null,
              e.details.faqs.length ? `${e.details.faqs.length} FAQs` : null,
              e.tiers.some((t) => t.cap) ? 'capped tiers' : null,
            ]
              .filter(Boolean)
              .map((x) => (
                <span key={x} className="rounded-full bg-surface-2 px-2 py-0.5 text-ink-dim">
                  {x}
                </span>
              ))}
          </div>
        )}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 pt-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-ink-dim">When</dt>
            <dd>
              {formatDate(e.startsAt)} · {formatTime(e.startsAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-dim">Venue</dt>
            <dd className="truncate">
              {e.venueName}, {e.city}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-dim">Capacity</dt>
            <dd className="mono">{e.capacity.toLocaleString('en-PK')}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-dim">Sales</dt>
            <dd>
              {formatDate(e.saleStart)} → {formatDate(e.saleEnd)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-dim">Prices</dt>
            <dd className="mono">
              {formatPrice(e.priceFrom)}–{formatPrice(e.priceTo)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-dim">Max per order</dt>
            <dd className="mono">{e.maxPerOrder}</dd>
          </div>
        </dl>
      </div>
      <div className="flex flex-col gap-3">
        <div className="aspect-square rounded-2xl bg-surface-2 p-2">
          {layout.data ? (
            <VenuePreview layout={layout.data} />
          ) : (
            <Skeleton className="h-full w-full" />
          )}
        </div>
        <Button
          loading={review.isPending && review.variables?.approve}
          disabled={review.isPending}
          onClick={() => decide(true)}
        >
          <Icon name="check" size={16} /> Approve & publish
        </Button>
        <Button variant="outline" disabled={review.isPending} onClick={() => setRejecting(true)}>
          Request changes
        </Button>
      </div>

      <Dialog
        open={rejecting}
        onOpenChange={setRejecting}
        title="Send it back with a reason"
        description="The event returns to the organizer’s drafts with your note."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejecting(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={review.isPending && !review.variables?.approve}
              onClick={() => decide(false)}
            >
              Send back
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`reason-${e.id}`}>Reason</Label>
          <textarea
            id={`reason-${e.id}`}
            rows={3}
            value={reason}
            onChange={(ev) => {
              setReason(ev.target.value)
              setError(undefined)
            }}
            placeholder="e.g. The poster is too dark and the VIP price looks wrong."
            className={cn(
              'rounded-xl border bg-surface-2 px-3.5 py-2.5 text-sm outline-none focus:border-brand',
              error ? 'border-err' : 'border-line',
            )}
          />
          <FieldError message={error} />
        </div>
      </Dialog>
    </article>
  )
}

const ACTIONS = [
  { value: 'all', label: 'Every action' },
  { value: 'BOOKING', label: 'Bookings' },
  { value: 'HOLD', label: 'Holds' },
  { value: 'IDEMPOTEN', label: 'Idempotency' },
  { value: 'EVENT', label: 'Events' },
  { value: 'CHECK_IN', label: 'Check-ins' },
  { value: 'USER', label: 'Users' },
]

function Audit() {
  const [action, setAction] = useState('all')
  const [crid, setCrid] = useState('')
  const [q, setQ] = useState('')
  const cridSearch = useDebounced(crid.trim())
  const search = useDebounced(q.trim())
  const audit = useAudit({
    action: action === 'all' ? undefined : action,
    clientRequestId: cridSearch || undefined,
    q: search || undefined,
    limit: 200,
  })

  const tone = (a: string) =>
    a.endsWith('CONFIRMED') || a.endsWith('ACCEPTED') || a.endsWith('APPROVED')
      ? 'ok'
      : a.includes('FAILED') || a.includes('CONFLICT') || a.endsWith('REJECTED')
        ? 'err'
        : a.includes('DUPLICATE') || a.includes('REPLAY') || a.includes('EXPIRED')
          ? 'warn'
          : 'neutral'

  const columns: Column<AuditRow>[] = [
    {
      key: 'when',
      header: 'When',
      cell: (r) => (
        <span className="text-xs whitespace-nowrap text-ink-dim">
          {formatDate(r.createdAt)} · {formatTime(r.createdAt)}
        </span>
      ),
    },
    { key: 'who', header: 'Who', cell: (r) => r.actorName },
    { key: 'what', header: 'What', cell: (r) => <Badge tone={tone(r.action)}>{r.action}</Badge> },
    {
      key: 'entity',
      header: 'Entity',
      hideOnMobile: true,
      cell: (r) => (
        <span className="mono text-xs">
          {r.entity}
          {r.entityId ? ` #${r.entityId}` : ''}
        </span>
      ),
    },
    {
      key: 'crid',
      header: 'client_request_id',
      cell: (r) =>
        r.clientRequestId ? (
          <button
            type="button"
            className="mono text-xs text-ink-dim hover:text-brand"
            title="Filter by this id"
            onClick={() => setCrid(r.clientRequestId!)}
          >
            {r.clientRequestId.slice(0, 8)}…
          </button>
        ) : (
          <span className="text-ink-dim">–</span>
        ),
    },
    {
      key: 'details',
      header: 'Details',
      cell: (r) => <span className="line-clamp-2 max-w-md text-xs text-ink-dim">{r.details}</span>,
    },
  ]

  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)]">
        <Select label="Action" value={action} onValueChange={setAction} options={ACTIONS} />
        <Input
          label="client_request_id"
          className="mono"
          placeholder="Paste a request id"
          value={crid}
          onChange={(e) => setCrid(e.target.value)}
        />
        <Input
          label="Search"
          placeholder="Actor, details, entity id"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          leading={<Icon name="search" size={16} />}
        />
      </div>
      {audit.isError ? (
        <ErrorState body={audit.error.message} />
      ) : (
        <DataTable
          rows={audit.data?.items}
          columns={columns}
          rowKey={(r) => r.id}
          loading={audit.isFetching}
          empty={{
            icon: 'list',
            title: 'No audit rows match',
            body: 'Rows appear as people book, scan and approve.',
          }}
        />
      )}
    </>
  )
}

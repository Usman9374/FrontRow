// /studio/events/:id — everything an organizer does with one event after creating it:
// sales by tier, bookings (refund, resend, check in), promo codes, the guest list and
// blocked seats, announcements to ticket holders, the payout, and pause / duplicate / cancel.

import { zodResolver } from '@hookform/resolvers/zod'
import { useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiError } from '@/api/client'
import {
  AnnouncementBody,
  CompBody,
  PromoBody,
  REFUND_LABEL,
  type EventOverview,
  type ManagedBooking,
} from '@/api/schemas'
import { organizerApi, useEventOverview, useManagedBooking, useOrganizerAction } from '@/api/studio'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonStyles'
import { Dialog, Drawer } from '@/components/Dialog'
import { Icon } from '@/components/Icon'
import { Input } from '@/components/Input'
import { Container, PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { EmptyState, ErrorState } from '@/components/States'
import { Tabs } from '@/components/Tabs'
import { TierChip } from '@/components/TierChip'
import { toast } from '@/components/toasts'
import { StatusBadge } from '@/features/studio/StatusBadge'
import { StudioNav } from '@/features/studio/StudioNav'
import { cn } from '@/lib/cn'
import { formatDate, formatRs, formatTime } from '@/lib/format'
import { EventBookingsPage } from './EventBookingsPage'

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'bookings', label: 'Bookings' },
  { value: 'promos', label: 'Promo codes' },
  { value: 'guests', label: 'Guest list & seats' },
  { value: 'messages', label: 'Announcements' },
  { value: 'payout', label: 'Payout' },
]

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.')

function Card({
  title,
  aside,
  children,
  className,
}: {
  title?: ReactNode
  aside?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cn('rounded-[var(--radius-card)] border border-line bg-surface p-5', className)}
    >
      {(title || aside) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-semibold">{title}</h2>}
          {aside}
        </header>
      )}
      {children}
    </section>
  )
}

export function EventManagePage() {
  const id = Number(useParams().id)
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') ?? 'overview'
  const o = useEventOverview(id)
  const [openBooking, setOpenBooking] = useState<number | null>(null)

  if (o.isError)
    return (
      <Container className="py-16">
        <ErrorState title="Couldn’t open this event" body={o.error.message} />
      </Container>
    )
  const d = o.data
  const e = d?.event

  return (
    <Container className="pb-16">
      <PageHeader
        eyebrow={
          <Link to="/studio/events" className="hover:underline">
            ← My events
          </Link>
        }
        title={e ? e.title : <Skeleton className="h-12 w-96" />}
        actions={e && d && <HeaderActions overview={d} />}
      />
      {e && (
        <div className="-mt-3 mb-5 flex flex-wrap items-center gap-2 text-sm text-ink-dim">
          <StatusBadge event={e} />
          {e.salesPaused && (
            <Badge tone="warn" dot>
              Sales paused
            </Badge>
          )}
          <span>
            {formatDate(e.startsAt)} · {formatTime(e.startsAt)} · {e.venueName}, {e.city}
          </span>
          {(e.status === 'PUBLISHED' || e.status === 'COMPLETED') && (
            <Link to={`/events/${e.id}`} className="text-brand hover:underline">
              View public page
            </Link>
          )}
        </div>
      )}
      <StudioNav />
      {e?.status === 'CANCELLED' && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-err/30 bg-err/8 p-4 text-sm">
          <Icon name="alert" size={18} className="mt-0.5 shrink-0 text-err" />
          <div>
            <p className="font-medium">This event was cancelled</p>
            <p className="text-ink-dim">{e.cancelReason}</p>
          </div>
        </div>
      )}

      <div className="mb-6 overflow-x-auto">
        <Tabs
          value={tab}
          onValueChange={(v) => setParams({ tab: v }, { replace: true })}
          items={TABS}
        />
      </div>

      {!d ? (
        <Skeleton className="h-96" />
      ) : tab === 'overview' ? (
        <OverviewTab d={d} />
      ) : tab === 'bookings' ? (
        <EventBookingsPage embedded onOpen={setOpenBooking} />
      ) : tab === 'promos' ? (
        <PromosTab d={d} />
      ) : tab === 'guests' ? (
        <GuestsTab d={d} />
      ) : tab === 'messages' ? (
        <MessagesTab d={d} />
      ) : (
        <PayoutTab d={d} />
      )}

      <BookingDrawer id={openBooking} onClose={() => setOpenBooking(null)} />
    </Container>
  )
}

// ── Header: edit, pause, duplicate, cancel ──────────────────────────────────────────

function HeaderActions({ overview }: { overview: EventOverview }) {
  const e = overview.event
  const navigate = useNavigate()
  const pause = useOrganizerAction((p: boolean) => organizerApi.pause(e.id, p))
  const dup = useOrganizerAction(() => organizerApi.duplicate(e.id))
  const [cancelOpen, setCancelOpen] = useState(false)
  const live = e.status === 'PUBLISHED'
  const editable = e.status !== 'CANCELLED' && e.status !== 'COMPLETED'

  return (
    <div className="flex flex-wrap items-center gap-2">
      {editable && (
        <Link to={`/studio/events/${e.id}/edit`} className={buttonClass('outline')}>
          <Icon name="edit" size={16} /> Edit
        </Link>
      )}
      {live && (
        <Button
          variant="outline"
          loading={pause.isPending}
          onClick={async () => {
            try {
              await pause.mutateAsync(!e.salesPaused)
              toast.ok(
                e.salesPaused ? 'Sales resumed' : 'Sales paused',
                e.salesPaused
                  ? 'Buyers can pick seats again.'
                  : 'Nobody can start a new checkout until you resume.',
              )
            } catch (x) {
              toast.err('Couldn’t change sales', errMsg(x))
            }
          }}
        >
          <Icon name={e.salesPaused ? 'send' : 'clock'} size={16} />
          {e.salesPaused ? 'Resume sales' : 'Pause sales'}
        </Button>
      )}
      <Button
        variant="outline"
        loading={dup.isPending}
        onClick={async () => {
          try {
            const copy = await dup.mutateAsync(undefined)
            toast.ok('Copied as a draft', 'Check the dates, then submit it.')
            navigate(`/studio/events/${copy.id}/edit`)
          } catch (x) {
            toast.err('Couldn’t duplicate', errMsg(x))
          }
        }}
      >
        <Icon name="plus" size={16} /> Duplicate
      </Button>
      {(live || e.status === 'PENDING' || e.status === 'DRAFT') && (
        <Button variant="danger" onClick={() => setCancelOpen(true)}>
          Cancel event
        </Button>
      )}
      <CancelEventDialog open={cancelOpen} onClose={() => setCancelOpen(false)} o={overview} />
    </div>
  )
}

function CancelEventDialog({
  open,
  onClose,
  o,
}: {
  open: boolean
  onClose: () => void
  o: EventOverview
}) {
  const e = o.event
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState('')
  const cancel = useOrganizerAction(() => organizerApi.cancel(e.id, { reason }))
  const tickets = o.tiers.reduce((n, t) => n + t.sold + t.comps, 0)
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && onClose()}
      title="Cancel this event?"
      description="This can’t be undone. Every booking is refunded in full, every ticket stops working, and ticket holders get a message."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep the event
          </Button>
          <Button
            variant="danger"
            loading={cancel.isPending}
            disabled={reason.trim().length < 10 || confirm !== 'CANCEL'}
            onClick={async () => {
              try {
                await cancel.mutateAsync(undefined)
                toast.ok('Event cancelled', 'Everyone has been refunded.')
                onClose()
              } catch (x) {
                toast.err('Couldn’t cancel', errMsg(x))
              }
            }}
          >
            Cancel and refund everyone
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 rounded-2xl bg-surface-2 p-4 text-sm">
          <div>
            <p className="text-ink-dim">Tickets affected</p>
            <p className="mono text-lg font-semibold">{tickets.toLocaleString('en-PK')}</p>
          </div>
          <div>
            <p className="text-ink-dim">To refund</p>
            <p className="mono text-lg font-semibold">{formatRs(e.revenue)}</p>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="cancel-reason" className="text-sm font-medium">
            Reason (sent to ticket holders)
          </label>
          <textarea
            id="cancel-reason"
            rows={3}
            value={reason}
            onChange={(x) => setReason(x.target.value)}
            placeholder="Heavy rain is forecast and the ground is waterlogged…"
            className="rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-brand"
          />
          <p className="text-xs text-ink-dim">At least 10 characters.</p>
        </div>
        <Input
          label="Type CANCEL to confirm"
          value={confirm}
          onChange={(x) => setConfirm(x.target.value.toUpperCase())}
          className="mono"
        />
      </div>
    </Dialog>
  )
}

// ── Overview ────────────────────────────────────────────────────────────────────────

function OverviewTab({ d }: { d: EventOverview }) {
  const e = d.event
  const sold = d.tiers.reduce((n, t) => n + t.sold, 0)
  const comps = d.tiers.reduce((n, t) => n + t.comps, 0)
  const occupancy = e.capacity ? Math.round(((sold + comps) / e.capacity) * 1000) / 10 : 0
  const det = e.details
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {(
          [
            ['Tickets sold', sold.toLocaleString('en-PK')],
            ['Revenue (net)', formatRs(e.revenue)],
            ['Refunded', formatRs(e.refunded ?? 0)],
            ['Guest list', comps.toLocaleString('en-PK')],
            ['Occupancy', `${occupancy}%`],
          ] as const
        ).map(([label, v]) => (
          <div
            key={label}
            className="rounded-[var(--radius-card)] border border-line bg-surface p-5"
          >
            <p className="text-sm text-ink-dim">{label}</p>
            <p className="mono mt-2 text-2xl font-semibold">{v}</p>
          </div>
        ))}
      </div>

      <Card title="Sales by tier">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs text-ink-dim">
              <tr className="border-b border-line">
                <th className="py-2 font-medium">Tier</th>
                <th className="py-2 text-right font-medium">Price</th>
                <th className="py-2 font-medium">Sold / available</th>
                <th className="py-2 text-right font-medium">Guests</th>
                <th className="py-2 text-right font-medium">Blocked</th>
                <th className="py-2 text-right font-medium">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {d.tiers.map((t) => {
                const limit = t.cap ?? t.capacity
                const pct = limit ? Math.min(100, ((t.sold + t.comps) / limit) * 100) : 0
                return (
                  <tr key={t.tierKey} className="border-b border-line last:border-0">
                    <td className="py-3">
                      <TierChip tier={t.tierKey} label={t.name} />
                    </td>
                    <td className="mono py-3 text-right">{formatRs(t.price)}</td>
                    <td className="py-3 pl-6">
                      <div className="flex items-center gap-3">
                        <div className="h-2 w-40 overflow-hidden rounded-full bg-surface-3">
                          <div
                            className="h-full rounded-full bg-brand"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="mono text-xs text-ink-dim">
                          {(t.sold + t.comps).toLocaleString('en-PK')} /{' '}
                          {limit.toLocaleString('en-PK')}
                          {t.cap && ' (capped)'}
                        </span>
                      </div>
                    </td>
                    <td className="mono py-3 text-right">{t.comps}</td>
                    <td className="mono py-3 text-right">{t.blocked}</td>
                    <td className="mono py-3 text-right">{formatRs(t.revenue)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {det && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card title="Policies">
            <dl className="space-y-2 text-sm">
              <Row k="Refunds" v={REFUND_LABEL[det.refundPolicy]} />
              <Row k="Service fee" v={det.feeMode === 'PASS' ? 'Paid by buyer' : 'You absorb it'} />
              <Row k="Max per order" v={String(e.maxPerOrder)} />
              <Row
                k="Early-bird"
                v={
                  det.earlyBird
                    ? `${det.earlyBird.pct}% off until ${formatDate(det.earlyBird.endsAt)}`
                    : 'None'
                }
              />
            </dl>
          </Card>
          <Card title="Schedule">
            <dl className="space-y-2 text-sm">
              <Row k="Gates open" v={det.doorsAt ? formatTime(det.doorsAt) : '—'} />
              <Row k="Starts" v={`${formatDate(e.startsAt)} ${formatTime(e.startsAt)}`} />
              <Row k="Sales close" v={`${formatDate(e.saleEnd)} ${formatTime(e.saleEnd)}`} />
              {det.sessions.length > 0 && <Row k="Days" v={String(det.sessions.length)} />}
            </dl>
          </Card>
          <Card title="Lineup">
            {det.lineup.length ? (
              <ul className="space-y-1.5 text-sm">
                {det.lineup.map((p) => (
                  <li key={p.name} className="flex justify-between gap-2">
                    <span className={p.headliner ? 'font-semibold' : ''}>{p.name}</span>
                    <span className="text-ink-dim">{p.role}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-dim">No lineup added.</p>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between gap-3">
    <dt className="text-ink-dim">{k}</dt>
    <dd className="text-right">{v}</dd>
  </div>
)

// ── One booking: details, refund, resend, check in ──────────────────────────────────

function BookingDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const b = useManagedBooking(id)
  return (
    <Drawer
      open={id !== null}
      onOpenChange={(v) => !v && onClose()}
      title={b.data ? b.data.ref : 'Booking'}
      description={b.data ? `${b.data.attendee.fullName} · ${b.data.attendee.email}` : undefined}
    >
      {b.isError ? (
        <p className="text-sm text-err">{b.error.message}</p>
      ) : !b.data ? (
        <Skeleton className="h-64" />
      ) : (
        <BookingDetail b={b.data} onDone={onClose} />
      )}
    </Drawer>
  )
}

function BookingDetail({ b, onDone }: { b: ManagedBooking; onDone: () => void }) {
  const left = b.total - b.refundedAmount
  const [mode, setMode] = useState<'full' | 'part'>('full')
  const [amount, setAmount] = useState(String(Math.round(left / 100)))
  const [reason, setReason] = useState('')
  const refund = useOrganizerAction(() =>
    organizerApi.refund(b.id, {
      amount: b.source === 'COMP' ? 1 : mode === 'full' ? left : Math.round(Number(amount) * 100),
      reason,
      full: mode === 'full',
    }),
  )
  const resend = useOrganizerAction(() => organizerApi.resend(b.id))
  const checkIn = useOrganizerAction(() => organizerApi.checkIn(b.id))
  const active = b.status === 'CONFIRMED'
  const used = b.tickets.some((t) => t.status === 'USED')

  return (
    <div className="space-y-6 text-sm">
      <div className="flex flex-wrap gap-2">
        <Badge tone={b.status === 'CONFIRMED' ? 'ok' : 'err'}>{b.status.toLowerCase()}</Badge>
        {b.source === 'COMP' && (
          <Badge tone="brand">Guest list{b.note ? ` · ${b.note}` : ''}</Badge>
        )}
        {b.promoCode && <Badge>{b.promoCode}</Badge>}
      </div>
      <dl className="space-y-1.5">
        <Row k="Booked" v={`${formatDate(b.createdAt)} ${formatTime(b.createdAt)}`} />
        <Row k="Phone" v={b.attendee.phone} />
        <Row k="Subtotal" v={formatRs(b.subtotal)} />
        {b.discount > 0 && <Row k="Discount" v={`−${formatRs(b.discount)}`} />}
        <Row k="Paid" v={formatRs(b.total)} />
        {b.refundedAmount > 0 && <Row k="Refunded" v={`−${formatRs(b.refundedAmount)}`} />}
      </dl>

      <div>
        <p className="mb-2 font-medium">Tickets</p>
        <ul className="space-y-2">
          {b.tickets.map((t) => (
            <li key={t.code} className="rounded-xl border border-line p-3">
              <div className="flex justify-between gap-2">
                <span className="mono text-xs">{t.code}</span>
                <Badge tone={t.status === 'VALID' ? 'ok' : t.status === 'USED' ? 'brand' : 'err'}>
                  {t.status === 'USED' && t.usedAt
                    ? `In ${formatTime(t.usedAt)}`
                    : t.status.toLowerCase()}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-ink-dim">
                {t.tierName} · {t.seat}
              </p>
            </li>
          ))}
        </ul>
      </div>

      {b.refunds.length > 0 && (
        <div>
          <p className="mb-2 font-medium">Refund history</p>
          <ul className="space-y-1.5">
            {b.refunds.map((r) => (
              <li key={r.id} className="flex justify-between gap-2 text-xs">
                <span>
                  {formatDate(r.createdAt)} · {r.reason} ({r.byName})
                </span>
                <span className="mono">{formatRs(r.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {active && (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              loading={resend.isPending}
              onClick={async () => {
                const r = await resend
                  .mutateAsync(undefined)
                  .catch((x) => toast.err('Failed', errMsg(x)))
                if (r) toast.ok('Tickets re-sent', b.attendee.email)
              }}
            >
              <Icon name="send" size={14} /> Resend tickets
            </Button>
            {b.tickets.some((t) => t.status === 'VALID') && (
              <Button
                size="sm"
                variant="outline"
                loading={checkIn.isPending}
                onClick={async () => {
                  try {
                    await checkIn.mutateAsync(undefined)
                    toast.ok('Checked in', b.attendee.fullName)
                  } catch (x) {
                    toast.err('Couldn’t check in', errMsg(x))
                  }
                }}
              >
                <Icon name="scan" size={14} /> Check in by hand
              </Button>
            )}
          </div>

          <div className="space-y-3 rounded-2xl border border-line bg-surface-2 p-4">
            <p className="font-medium">{b.source === 'COMP' ? 'Void guest tickets' : 'Refund'}</p>
            {b.source !== 'COMP' && (
              <Tabs
                value={mode}
                onValueChange={(v) => setMode(v as 'full' | 'part')}
                items={[
                  { value: 'full', label: `Full · ${formatRs(left)}` },
                  { value: 'part', label: 'Partial' },
                ]}
              />
            )}
            {mode === 'part' && b.source !== 'COMP' && (
              <Input
                label="Amount (Rs)"
                type="number"
                min={1}
                max={Math.round(left / 100)}
                value={amount}
                onChange={(x) => setAmount(x.target.value)}
                hint="Tickets stay valid; only money goes back."
                className="mono"
              />
            )}
            {mode === 'full' && (
              <p className="text-xs text-ink-dim">
                {used
                  ? 'A ticket was already scanned, so only a partial refund is possible.'
                  : 'The tickets stop working and the seats go back on sale.'}
              </p>
            )}
            <Input
              label="Reason (shown to the customer)"
              value={reason}
              onChange={(x) => setReason(x.target.value)}
              placeholder="Seat view was blocked by a camera"
            />
            <Button
              variant="danger"
              size="sm"
              loading={refund.isPending}
              disabled={reason.trim().length < 3 || (mode === 'full' && used)}
              onClick={async () => {
                try {
                  await refund.mutateAsync(undefined)
                  toast.ok(
                    b.source === 'COMP' ? 'Guest tickets voided' : 'Refund sent',
                    b.attendee.fullName,
                  )
                  if (mode === 'full') onDone()
                } catch (x) {
                  toast.err('Refund failed', errMsg(x))
                }
              }}
            >
              {b.source === 'COMP'
                ? 'Void tickets'
                : mode === 'full'
                  ? 'Refund in full'
                  : 'Send partial refund'}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

// ── Promo codes ─────────────────────────────────────────────────────────────────────

function PromosTab({ d }: { d: EventOverview }) {
  const e = d.event
  const set = useOrganizerAction((a: { id: number; active: boolean }) =>
    organizerApi.setPromo(a.id, a.active),
  )
  const create = useOrganizerAction((b: PromoBody) => organizerApi.createPromo(e.id, b))
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const local = (x: Date) =>
    `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PromoBody>({
    resolver: zodResolver(PromoBody),
    defaultValues: {
      code: '',
      kind: 'PERCENT',
      amount: 10,
      usageLimit: 100,
      validFrom: local(now),
      validTo: local(new Date(e.saleEnd)),
    },
  })
  const kind = watch('kind')

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Card title="Codes for this event">
        {d.promos.length === 0 ? (
          <EmptyState
            icon="sparkle"
            title="No promo codes yet"
            body="Make one for fans, students or sponsors."
          />
        ) : (
          <ul className="divide-y divide-line">
            {d.promos.map((p) => {
              const expired = new Date(p.validTo) < now
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                  <span className="mono rounded-lg bg-surface-2 px-2 py-1 text-sm font-semibold">
                    {p.code}
                  </span>
                  <span className="text-sm">
                    {p.kind === 'PERCENT' ? `${p.amount}% off` : `${formatRs(p.amount)} off`}
                  </span>
                  <span className="text-xs text-ink-dim">
                    {p.usedCount}/{p.usageLimit} used · {formatRs(p.discountGiven)} given · until{' '}
                    {formatDate(p.validTo)}
                  </span>
                  <span className="ml-auto flex items-center gap-2">
                    {expired ? (
                      <Badge>Expired</Badge>
                    ) : p.usedCount >= p.usageLimit ? (
                      <Badge tone="warn">Used up</Badge>
                    ) : p.active ? (
                      <Badge tone="ok">Active</Badge>
                    ) : (
                      <Badge tone="warn">Paused</Badge>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        set
                          .mutateAsync({ id: p.id, active: !p.active })
                          .then(() => toast.ok(p.active ? 'Code paused' : 'Code active', p.code))
                          .catch((x) => toast.err('Failed', errMsg(x)))
                      }
                    >
                      {p.active ? 'Pause' : 'Resume'}
                    </Button>
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
      <Card title="New code">
        <form
          noValidate
          className="space-y-3"
          onSubmit={handleSubmit(async (v) => {
            try {
              await create.mutateAsync({
                ...v,
                amount: v.kind === 'FIXED' ? Math.round(v.amount * 100) : v.amount,
                validFrom: new Date(v.validFrom).toISOString(),
                validTo: new Date(v.validTo).toISOString(),
              })
              toast.ok('Promo code created', v.code)
              reset()
            } catch (x) {
              if (x instanceof ApiError && x.field)
                setError(x.field as 'code', { type: 'server', message: x.message })
              else toast.err('Couldn’t create', errMsg(x))
            }
          })}
        >
          <Input
            label="Code"
            placeholder="FANS20"
            className="mono uppercase"
            error={errors.code?.message}
            {...register('code')}
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Type"
              value={kind}
              onValueChange={(v) => setValue('kind', v as 'PERCENT' | 'FIXED')}
              options={[
                { value: 'PERCENT', label: '% off' },
                { value: 'FIXED', label: 'Rs off' },
              ]}
            />
            <Input
              label={kind === 'PERCENT' ? 'Percent' : 'Rupees'}
              type="number"
              error={errors.amount?.message}
              {...register('amount', { valueAsNumber: true })}
            />
          </div>
          <Input
            label="Uses"
            type="number"
            error={errors.usageLimit?.message}
            {...register('usageLimit', { valueAsNumber: true })}
          />
          <Input
            type="datetime-local"
            label="Starts"
            error={errors.validFrom?.message}
            {...register('validFrom')}
          />
          <Input
            type="datetime-local"
            label="Ends"
            error={errors.validTo?.message}
            {...register('validTo')}
          />
          <Button type="submit" className="w-full" loading={isSubmitting}>
            Create code
          </Button>
        </form>
      </Card>
    </div>
  )
}

// ── Guest list and blocked seats ────────────────────────────────────────────────────

function GuestsTab({ d }: { d: EventOverview }) {
  const e = d.event
  const live = e.status === 'PUBLISHED'
  const comp = useOrganizerAction((b: CompBody) => organizerApi.comp(e.id, b))
  const block = useOrganizerAction((b: { label: string; zoneId: string; count: number }) =>
    organizerApi.block(e.id, b),
  )
  const unblock = useOrganizerAction((id: number) => organizerApi.unblock(id))
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CompBody>({
    resolver: zodResolver(CompBody),
    defaultValues: { name: '', email: '', tierKey: e.tiers[0]?.tierKey ?? 'vip', qty: 2, note: '' },
  })
  const tierKey = watch('tierKey')
  const seated = d.zones.filter((z) => !z.standing && z.free > 0)
  const [zoneId, setZoneId] = useState(seated[0]?.id ?? '')
  const [label, setLabel] = useState('')
  const [count, setCount] = useState('10')

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Add guests">
        {!live ? (
          <p className="text-sm text-ink-dim">
            Guest tickets can be added once the event is on sale.
          </p>
        ) : (
          <form
            noValidate
            className="space-y-3"
            onSubmit={handleSubmit(async (v) => {
              try {
                await comp.mutateAsync(v)
                toast.ok('Guest tickets issued', `${v.qty} for ${v.name}`)
                reset({ ...v, name: '', email: '', note: '' })
              } catch (x) {
                toast.err('Couldn’t add guests', errMsg(x))
              }
            })}
          >
            <p className="text-sm text-ink-dim">
              Free tickets for press, sponsors, artists or family. They count toward capacity but
              not revenue, and scan at the gate like any ticket.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Guest name" error={errors.name?.message} {...register('name')} />
              <Input
                label="Email"
                type="email"
                error={errors.email?.message}
                {...register('email')}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                label="Tier"
                value={tierKey}
                onValueChange={(v) => setValue('tierKey', v as CompBody['tierKey'])}
                options={e.tiers.map((t) => ({ value: t.tierKey, label: t.name }))}
              />
              <Input
                label="Tickets"
                type="number"
                error={errors.qty?.message}
                {...register('qty', { valueAsNumber: true })}
              />
              <Input label="Note" placeholder="Press" {...register('note')} />
            </div>
            <Button type="submit" loading={isSubmitting}>
              <Icon name="ticket" size={16} /> Issue tickets
            </Button>
          </form>
        )}
      </Card>

      <Card title="Block seats">
        <p className="mb-3 text-sm text-ink-dim">
          Take seats off sale for cameras, sound desks or sponsors. They show as blocked on the map
          until you release them.
        </p>
        {live && seated.length > 0 && (
          <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_1fr_90px_auto] sm:items-end">
            <Select
              label="Section"
              value={zoneId}
              onValueChange={setZoneId}
              options={seated.map((z) => ({ value: z.id, label: `${z.name} (${z.free} free)` }))}
            />
            <Input
              label="For"
              placeholder="Broadcast"
              value={label}
              onChange={(x) => setLabel(x.target.value)}
            />
            <Input
              label="Seats"
              type="number"
              value={count}
              onChange={(x) => setCount(x.target.value)}
            />
            <Button
              loading={block.isPending}
              disabled={label.trim().length < 2}
              onClick={async () => {
                try {
                  await block.mutateAsync({ label, zoneId, count: Number(count) })
                  toast.ok(
                    'Seats blocked',
                    `${count} in ${d.zones.find((z) => z.id === zoneId)?.name}`,
                  )
                  setLabel('')
                } catch (x) {
                  toast.err('Couldn’t block', errMsg(x))
                }
              }}
            >
              Block
            </Button>
          </div>
        )}
        {d.blocks.length === 0 ? (
          <p className="text-sm text-ink-dim">No seats blocked.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {d.blocks.map((b) => (
              <li key={b.id} className="flex items-center gap-3 py-2.5">
                <span className="font-medium">{b.label}</span>
                <span className="text-ink-dim">
                  {b.seats} seats · {b.zoneName}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() =>
                    unblock
                      .mutateAsync(b.id)
                      .then(() => toast.ok('Seats released', `${b.seats} back on sale`))
                      .catch((x) => toast.err('Failed', errMsg(x)))
                  }
                >
                  Release
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

// ── Announcements ───────────────────────────────────────────────────────────────────

function MessagesTab({ d }: { d: EventOverview }) {
  const send = useOrganizerAction((b: AnnouncementBody) => organizerApi.announce(d.event.id, b))
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<AnnouncementBody>({
    resolver: zodResolver(AnnouncementBody),
    defaultValues: { title: '', body: '' },
  })
  return (
    <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      <Card title="Message ticket holders">
        <form
          noValidate
          className="space-y-3"
          onSubmit={handleSubmit(async (v) => {
            try {
              const a = await send.mutateAsync(v)
              toast.ok('Announcement sent', `To ${a.sentTo.toLocaleString('en-PK')} ticket holders`)
              reset()
            } catch (x) {
              toast.err('Couldn’t send', errMsg(x))
            }
          })}
        >
          <Input
            label="Subject"
            placeholder="Gates open at 5 pm"
            error={errors.title?.message}
            {...register('title')}
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ann-body" className="text-sm font-medium">
              Message
            </label>
            <textarea
              id="ann-body"
              rows={6}
              className="rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-brand"
              {...register('body')}
            />
            {errors.body && <p className="text-sm text-err">{errors.body.message}</p>}
          </div>
          <p className="text-xs text-ink-dim">
            Shows in each ticket holder’s FrontRow inbox and on their booking.
          </p>
          <Button type="submit" loading={isSubmitting} className="w-full">
            <Icon name="send" size={16} /> Send
          </Button>
        </form>
      </Card>
      <Card title="Sent">
        {d.announcements.length === 0 ? (
          <EmptyState icon="bell" title="Nothing sent yet" />
        ) : (
          <ul className="space-y-4">
            {d.announcements.map((a) => (
              <li key={a.id} className="rounded-2xl border border-line p-4">
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="font-semibold">{a.title}</p>
                  <span className="text-xs text-ink-dim">
                    {formatDate(a.createdAt)} · to {a.sentTo.toLocaleString('en-PK')}
                  </span>
                </div>
                <p className="mt-1 text-sm whitespace-pre-line text-ink-dim">{a.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

// ── Payout ──────────────────────────────────────────────────────────────────────────

function PayoutTab({ d }: { d: EventOverview }) {
  const p = d.payout
  const lines: [string, number, string?][] = [
    ['Gross ticket sales', p.gross],
    ['Refunds', -p.refunds],
    ['Platform fee (5%)', -p.platformFee, p.platformFee ? 'You absorb it' : 'Paid by buyers'],
    ['Card processing (2.5%)', -p.processingFee],
  ]
  return (
    <Card title="Payout for this event" className="max-w-2xl">
      <dl className="divide-y divide-line text-sm">
        {lines.map(([k, v, note]) => (
          <div key={k} className="flex justify-between gap-4 py-2.5">
            <dt>
              {k}
              {note && <span className="ml-2 text-xs text-ink-dim">{note}</span>}
            </dt>
            <dd className={cn('mono', v < 0 && 'text-err')}>
              {v < 0 ? `−${formatRs(-v)}` : formatRs(v)}
            </dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 py-3 text-base font-semibold">
          <dt>You receive</dt>
          <dd className="mono">{formatRs(p.net)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-sm text-ink-dim">
        {p.status === 'PAID'
          ? `Paid on ${p.payDate ? formatDate(p.payDate) : ''}.`
          : p.status === 'SCHEDULED'
            ? `Scheduled for ${p.payDate ? formatDate(p.payDate) : ''}, 3 days after the event.`
            : 'Nothing to pay out.'}{' '}
        <Link to="/studio/payouts" className="text-brand hover:underline">
          All payouts
        </Link>
      </p>
    </Card>
  )
}

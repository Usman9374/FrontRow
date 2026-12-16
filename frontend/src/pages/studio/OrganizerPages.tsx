// Organizer pages outside a single event: onboarding, profile + payout account, venues,
// payouts, and the public "Hosted by" page customers see.

import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router'
import { ApiError } from '@/api/client'
import {
  Facility,
  FACILITY_LABEL,
  ORGANIZER_TYPE_LABEL,
  OrganizerProfileBody,
  OrganizerType,
  type StudioVenue,
  type VenueInfo,
} from '@/api/schemas'
import {
  organizerApi,
  useOrganizerAction,
  useOrganizerPage,
  useOrganizerProfile,
  usePayouts,
  useStudioVenues,
} from '@/api/studio'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonStyles'
import { Dialog } from '@/components/Dialog'
import { EventCard } from '@/components/EventCard'
import { Icon } from '@/components/Icon'
import { Input } from '@/components/Input'
import { Container, PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { EmptyState, ErrorState } from '@/components/States'
import { toast } from '@/components/toasts'
import { useSession } from '@/features/auth/session'
import { OnboardingCard } from '@/features/studio/Onboarding'
import { StudioNav } from '@/features/studio/StudioNav'
import { cn } from '@/lib/cn'
import { formatDate, formatRs } from '@/lib/format'

const textArea =
  'rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-sm outline-none placeholder:text-ink-dim/70 focus:border-brand'

export function OnboardingPage() {
  const user = useSession((s) => s.user)!
  return (
    <Container size="3xl" className="pb-16">
      <PageHeader eyebrow="Welcome to FrontRow" title={`Hi ${user.fullName.split(' ')[0]}`} />
      <OnboardingCard />
      <p className="mt-6 text-center text-sm text-ink-dim">
        You can skip this and come back later from the{' '}
        <Link to="/studio" className="text-brand hover:underline">
          studio dashboard
        </Link>
        .
      </p>
    </Container>
  )
}

// ── Profile ─────────────────────────────────────────────────────────────────────────

export function OrganizerProfilePage() {
  const p = useOrganizerProfile()
  if (p.isError)
    return (
      <Container className="py-16">
        <ErrorState body={p.error.message} />
      </Container>
    )
  if (!p.data)
    return (
      <Container className="space-y-4 py-10">
        <Skeleton className="h-14 w-80" />
        <Skeleton className="h-96" />
      </Container>
    )
  return <ProfileForm key={p.dataUpdatedAt} initial={p.data} />
}

function ProfileForm({
  initial,
}: {
  initial: NonNullable<ReturnType<typeof useOrganizerProfile>['data']>
}) {
  const save = useOrganizerAction(organizerApi.saveProfile)
  const signIn = useSession((s) => s.signIn)
  const user = useSession((s) => s.user)!
  const token = useSession((s) => s.token)
  const [payoutOn, setPayoutOn] = useState(initial.payout !== null)
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<OrganizerProfileBody>({
    resolver: zodResolver(OrganizerProfileBody),
    defaultValues: {
      orgName: initial.orgName,
      orgType: initial.orgType,
      phone: initial.phone,
      city: initial.city,
      website: initial.website,
      bio: initial.bio,
      ownsVenue: initial.ownsVenue,
      logoUrl: initial.logoUrl,
      payout: initial.payout,
    },
  })
  const logo = watch('logoUrl')
  const orgType = watch('orgType')

  useEffect(() => {
    if (location.hash === '#payout') document.getElementById('payout')?.scrollIntoView()
  }, [])

  const onLogo = (file?: File) => {
    if (!file) return
    if (file.size > 250_000) return toast.err('Logo too large', 'Use an image under 250 KB.')
    const r = new FileReader()
    r.onload = () => setValue('logoUrl', String(r.result), { shouldDirty: true })
    r.readAsDataURL(file)
  }

  const submit = handleSubmit(async (v) => {
    try {
      const body = { ...v, payout: payoutOn ? v.payout : null }
      const saved = await save.mutateAsync(body)
      signIn({ ...user, orgName: saved.orgName }, token ?? undefined)
      toast.ok('Profile saved', saved.orgName)
    } catch (e) {
      if (e instanceof ApiError && e.field)
        setError(e.field as 'orgName', { type: 'server', message: e.message })
      else toast.err('Couldn’t save', e instanceof Error ? e.message : 'Try again.')
    }
  })

  return (
    <Container className="pb-16">
      <PageHeader eyebrow="Organizer studio" title="Your profile" />
      <StudioNav />
      <form onSubmit={submit} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <section className="space-y-4 rounded-[var(--radius-card)] border border-line bg-surface p-6">
            <h2 className="text-lg font-semibold">Organization</h2>
            <Input
              label="Organization or brand name"
              error={errors.orgName?.message}
              {...register('orgName')}
            />
            <Select
              label="Type"
              value={orgType}
              onValueChange={(v) =>
                setValue('orgType', OrganizerType.parse(v), { shouldDirty: true })
              }
              options={OrganizerType.options.map((o) => ({
                value: o,
                label: ORGANIZER_TYPE_LABEL[o],
              }))}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Phone" error={errors.phone?.message} {...register('phone')} />
              <Input label="City" error={errors.city?.message} {...register('city')} />
            </div>
            <Input
              label="Website or Instagram"
              error={errors.website?.message}
              {...register('website')}
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="bio" className="text-sm font-medium">
                Bio
              </label>
              <textarea id="bio" rows={4} className={textArea} {...register('bio')} />
              {errors.bio && <p className="text-sm text-err">{errors.bio.message}</p>}
            </div>
            <label className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--brand)]"
                {...register('ownsVenue')}
              />
              I own or run a venue
            </label>
          </section>

          <section
            id="payout"
            className="space-y-4 rounded-[var(--radius-card)] border border-line bg-surface p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">Payout account</h2>
                <p className="text-sm text-ink-dim">
                  Ticket money is paid here 3 days after each event, minus fees.
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={payoutOn}
                  onChange={(e) => {
                    setPayoutOn(e.target.checked)
                    if (e.target.checked && !watch('payout'))
                      setValue(
                        'payout',
                        { bank: '', accountTitle: '', last4: '' },
                        { shouldDirty: true },
                      )
                    if (!e.target.checked) setValue('payout', null, { shouldDirty: true })
                  }}
                  className="size-4 accent-[var(--brand)]"
                />
                Add an account
              </label>
            </div>
            {payoutOn && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Input
                  label="Bank"
                  placeholder="Meezan Bank"
                  error={errors.payout?.bank?.message}
                  {...register('payout.bank')}
                />
                <Input
                  label="Account title"
                  error={errors.payout?.accountTitle?.message}
                  {...register('payout.accountTitle')}
                />
                <Input
                  label="IBAN, last 4 digits"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="1234"
                  className="mono"
                  error={errors.payout?.last4?.message}
                  {...register('payout.last4')}
                />
                <p className="text-xs text-ink-dim sm:col-span-3">
                  This demo only keeps the last 4 digits. Never type a full account number here.
                </p>
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6 text-center">
            <div className="mx-auto grid size-24 place-items-center overflow-hidden rounded-full bg-deep text-2xl font-bold text-deep-ink">
              {logo ? (
                <img src={logo} alt="" className="size-full object-cover" />
              ) : (
                initial.orgName.slice(0, 2).toUpperCase()
              )}
            </div>
            <label className={cn(buttonClass('outline', 'sm'), 'mt-4 cursor-pointer')}>
              {logo ? 'Change logo' : 'Upload logo'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => onLogo(e.target.files?.[0])}
              />
            </label>
            <p className="mt-3 text-xs text-ink-dim">
              Member since {formatDate(initial.createdAt)}
            </p>
            <Link
              to={`/organizers/${initial.userId}`}
              className="mt-2 inline-block text-sm text-brand hover:underline"
            >
              View public page
            </Link>
          </section>
          <Button
            type="submit"
            size="lg"
            className="w-full"
            loading={isSubmitting}
            disabled={!isDirty}
          >
            Save profile
          </Button>
        </aside>
      </form>
    </Container>
  )
}

// ── Venues ──────────────────────────────────────────────────────────────────────────

export function StudioVenuesPage() {
  const user = useSession((s) => s.user)!
  const venues = useStudioVenues()
  const [edit, setEdit] = useState<StudioVenue | null>(null)
  const mine = venues.data?.items.filter((v) => v.ownerId === user.id) ?? []
  const shared = venues.data?.items.filter((v) => v.ownerId !== user.id) ?? []

  return (
    <Container className="pb-16">
      <PageHeader
        eyebrow="Organizer studio"
        title="Venues"
        actions={
          <Link to="/studio/events/new?venue=new" className={buttonClass('primary')}>
            <Icon name="plus" size={16} /> Build a venue
          </Link>
        }
      />
      <StudioNav />
      {venues.isError ? (
        <ErrorState body={venues.error.message} />
      ) : !venues.data ? (
        <Skeleton className="h-72" />
      ) : (
        <div className="space-y-10">
          <section>
            <h2 className="mb-1 text-lg font-semibold">Your venues</h2>
            <p className="mb-4 text-sm text-ink-dim">
              Venues you built or run. Edit their details here; the seat map is set when you build
              it with an event.
            </p>
            {mine.length === 0 ? (
              <EmptyState
                icon="stadium"
                title="No venues of your own yet"
                body="Run a stadium, hall or ground? Build its seat map once and reuse it for every event."
                action={
                  <Link to="/studio/events/new?venue=new" className={buttonClass('outline')}>
                    Build a venue
                  </Link>
                }
              />
            ) : (
              <VenueGrid items={mine} onEdit={setEdit} />
            )}
          </section>
          <section>
            <h2 className="mb-4 text-lg font-semibold">Shared venues</h2>
            <VenueGrid items={shared} />
          </section>
        </div>
      )}
      {edit && <VenueDialog venue={edit} onClose={() => setEdit(null)} />}
    </Container>
  )
}

function VenueGrid({ items, onEdit }: { items: StudioVenue[]; onEdit?: (v: StudioVenue) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((v) => (
        <article
          key={v.id}
          className="rounded-[var(--radius-card)] border border-line bg-surface p-5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold">{v.name}</h3>
              <p className="text-sm text-ink-dim">
                {v.city} · <span className="capitalize">{v.kind}</span>
              </p>
            </div>
            <Badge tone="brand">{v.capacity.toLocaleString('en-PK')}</Badge>
          </div>
          {v.info?.address && <p className="mt-3 text-sm">{v.info.address}</p>}
          {v.info && v.info.facilities.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1">
              {v.info.facilities.map((f) => (
                <span
                  key={f}
                  className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-ink-dim"
                >
                  {FACILITY_LABEL[f]}
                </span>
              ))}
            </div>
          )}
          <div className="mt-4 flex items-center justify-between text-xs text-ink-dim">
            <span>{v.events ?? 0} events</span>
            {onEdit && (
              <Button size="sm" variant="outline" onClick={() => onEdit(v)}>
                <Icon name="edit" size={14} /> Edit details
              </Button>
            )}
          </div>
        </article>
      ))}
    </div>
  )
}

function VenueDialog({ venue, onClose }: { venue: StudioVenue; onClose: () => void }) {
  const save = useOrganizerAction((b: { name: string; city: string; info: VenueInfo }) =>
    organizerApi.saveVenue(venue.id, b),
  )
  const [name, setName] = useState(venue.name)
  const [city, setCity] = useState(venue.city)
  const [info, setInfo] = useState<VenueInfo>(
    venue.info ?? { address: '', facilities: [], gates: '', transport: '' },
  )
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Venue details"
      className="w-[min(92vw,640px)]"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={async () => {
              try {
                await save.mutateAsync({ name, city, info })
                toast.ok('Venue saved', name)
                onClose()
              } catch (e) {
                toast.err('Couldn’t save', e instanceof Error ? e.message : 'Try again.')
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="City" value={city} onChange={(e) => setCity(e.target.value)} />
        </div>
        <VenueInfoFields value={info} onChange={setInfo} />
      </div>
    </Dialog>
  )
}

/** Address, facilities, gates and transport: used here and in the event wizard. */
export function VenueInfoFields({
  value,
  onChange,
  errors,
}: {
  value: VenueInfo
  onChange: (v: VenueInfo) => void
  errors?: Partial<Record<keyof VenueInfo, string>>
}) {
  return (
    <div className="space-y-4">
      <Input
        label="Address"
        placeholder="Street, area, city"
        value={value.address}
        error={errors?.address}
        onChange={(e) => onChange({ ...value, address: e.target.value })}
      />
      <div>
        <p className="mb-2 text-sm font-medium">Facilities</p>
        <div className="flex flex-wrap gap-1.5">
          {Facility.options.map((f) => {
            const on = value.facilities.includes(f)
            return (
              <button
                key={f}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  onChange({
                    ...value,
                    facilities: on
                      ? value.facilities.filter((x) => x !== f)
                      : [...value.facilities, f],
                  })
                }
                className={cn(
                  'h-8 rounded-full border px-3 text-xs transition-colors',
                  on
                    ? 'border-brand bg-brand/10 text-brand'
                    : 'border-line text-ink-dim hover:text-ink',
                )}
              >
                {on && '✓ '}
                {FACILITY_LABEL[f]}
              </button>
            )
          })}
        </div>
      </div>
      <Input
        label="Entry gates"
        placeholder="Gates 1–4 for the north stands…"
        value={value.gates}
        error={errors?.gates}
        onChange={(e) => onChange({ ...value, gates: e.target.value })}
      />
      <Input
        label="Getting there"
        placeholder="Nearest metro stop, parking, ride-hail drop-off…"
        value={value.transport}
        error={errors?.transport}
        onChange={(e) => onChange({ ...value, transport: e.target.value })}
      />
    </div>
  )
}

// ── Payouts ─────────────────────────────────────────────────────────────────────────

const PAYOUT_TONE = { PAID: 'ok', SCHEDULED: 'warn', NONE: 'neutral' } as const

export function PayoutsPage() {
  const p = usePayouts()
  const d = p.data
  return (
    <Container className="pb-16">
      <PageHeader eyebrow="Organizer studio" title="Payouts" />
      <StudioNav />
      {p.isError ? (
        <ErrorState body={p.error.message} />
      ) : !d ? (
        <Skeleton className="h-96" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ['Gross sales', d.totals.gross],
                ['Net after fees', d.totals.net],
                ['Paid out', d.totals.paid],
                ['Scheduled', d.totals.scheduled],
              ] as const
            ).map(([label, n]) => (
              <div
                key={label}
                className="rounded-[var(--radius-card)] border border-line bg-surface p-5"
              >
                <p className="text-sm text-ink-dim">{label}</p>
                <p className="mono mt-2 text-2xl font-semibold">{formatRs(n)}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-ink-dim">
            <Icon name="lock" size={16} />
            {d.account ? (
              <>
                Paid to {d.account.bank} · {d.account.accountTitle} · ••••{d.account.last4}
              </>
            ) : (
              <>
                No payout account yet.{' '}
                <Link to="/studio/profile#payout" className="text-brand hover:underline">
                  Add one
                </Link>
              </>
            )}
            <span className="ml-auto text-xs">
              Fees: 5% platform (charged to buyers unless you absorb it) + 2.5% card processing.
            </span>
          </div>

          <div className="mt-6 overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="text-left text-xs text-ink-dim">
                <tr className="border-b border-line">
                  <th className="p-3 font-medium">Event</th>
                  <th className="p-3 font-medium">Tickets</th>
                  <th className="p-3 text-right font-medium">Gross</th>
                  <th className="p-3 text-right font-medium">Refunds</th>
                  <th className="p-3 text-right font-medium">Fees</th>
                  <th className="p-3 text-right font-medium">Net</th>
                  <th className="p-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((r) => (
                  <tr key={r.eventId} className="border-b border-line last:border-0">
                    <td className="p-3">
                      <Link
                        to={`/studio/events/${r.eventId}`}
                        className="font-medium hover:underline"
                      >
                        {r.eventTitle}
                      </Link>
                      <p className="text-xs text-ink-dim">{formatDate(r.startsAt)}</p>
                    </td>
                    <td className="mono p-3">{r.tickets.toLocaleString('en-PK')}</td>
                    <td className="mono p-3 text-right">{formatRs(r.gross)}</td>
                    <td className="mono p-3 text-right text-err">
                      {r.refunds ? `−${formatRs(r.refunds)}` : '—'}
                    </td>
                    <td className="mono p-3 text-right text-ink-dim">
                      −{formatRs(r.platformFee + r.processingFee)}
                    </td>
                    <td className="mono p-3 text-right font-semibold">{formatRs(r.net)}</td>
                    <td className="p-3">
                      <Badge tone={PAYOUT_TONE[r.status]}>
                        {r.status === 'NONE'
                          ? r.eventStatus === 'CANCELLED'
                            ? 'Cancelled'
                            : 'Nothing to pay'
                          : r.status === 'PAID'
                            ? `Paid ${r.payDate ? formatDate(r.payDate) : ''}`
                            : `Due ${r.payDate ? formatDate(r.payDate) : ''}`}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Container>
  )
}

// ── Public organizer page ───────────────────────────────────────────────────────────

export function OrganizerPublicPage() {
  const id = Number(useParams().id)
  const o = useOrganizerPage(id)
  if (o.isError)
    return (
      <Container className="py-16">
        <ErrorState title="Organizer not found" body={o.error.message} />
      </Container>
    )
  const d = o.data
  return (
    <Container className="pb-16">
      {!d ? (
        <Skeleton className="mt-8 h-48" />
      ) : (
        <>
          <section className="mt-6 flex flex-col gap-6 rounded-[var(--radius-panel)] border border-line bg-surface p-6 sm:flex-row sm:items-center sm:p-8">
            <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-full bg-deep text-3xl font-bold text-deep-ink">
              {d.logoUrl ? (
                <img src={d.logoUrl} alt="" className="size-full object-cover" />
              ) : (
                d.orgName.slice(0, 2).toUpperCase()
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="eyebrow">{ORGANIZER_TYPE_LABEL[d.orgType]}</p>
              <h1 className="display mt-1 text-4xl">{d.orgName}</h1>
              {d.bio && <p className="mt-2 max-w-2xl text-ink-dim">{d.bio}</p>}
              <div className="mt-3 flex flex-wrap gap-3 text-sm text-ink-dim">
                {d.city && (
                  <span className="inline-flex items-center gap-1">
                    <Icon name="pin" size={14} /> {d.city}
                  </span>
                )}
                <span>On FrontRow since {new Date(d.since).getFullYear()}</span>
                {d.website && <span>{d.website}</span>}
              </div>
            </div>
            <div className="flex gap-6 sm:flex-col sm:gap-2 sm:text-right">
              <div>
                <p className="mono text-2xl font-semibold">{d.eventsHosted}</p>
                <p className="text-xs text-ink-dim">events hosted</p>
              </div>
              <div>
                <p className="mono text-2xl font-semibold">
                  {d.ticketsSold.toLocaleString('en-PK')}
                </p>
                <p className="text-xs text-ink-dim">tickets sold</p>
              </div>
            </div>
          </section>
          <h2 className="mt-10 mb-4 text-xl font-semibold">Upcoming</h2>
          {d.upcoming.length === 0 ? (
            <EmptyState icon="calendar" title="Nothing on sale right now" />
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {d.upcoming.map((e) => (
                <EventCard key={e.id} event={e} />
              ))}
            </div>
          )}
          {d.past.length > 0 && (
            <>
              <h2 className="mt-10 mb-4 text-xl font-semibold">Past events</h2>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {d.past.map((e) => (
                  <EventCard key={e.id} event={e} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Container>
  )
}

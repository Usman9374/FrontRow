// /studio/events/new and /studio/events/:id/edit — the add/edit form from the course brief.
// It validates with the same zod schema as the server (EventFormBody); server errors with a
// `field` land on that field. Dates are local datetime-local strings and prices are rupees
// in the form; they become ISO strings and paisa when sent.

import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Controller, useForm, useWatch, type Path } from 'react-hook-form'
import { Link, useBlocker, useNavigate, useParams } from 'react-router'
import { ApiError } from '@/api/client'
import {
  Category,
  EventFormBody,
  POSTER_MAX_CHARS,
  type StudioEvent,
  type VenueKind,
} from '@/api/schemas'
import {
  studioApi,
  useSaveEvent,
  useStudioEvent,
  useStudioVenues,
  useVenueLayout,
} from '@/api/studio'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { CATEGORY } from '@/components/categories'
import { Dialog } from '@/components/Dialog'
import { Poster } from '@/components/EventCard'
import { Icon } from '@/components/Icon'
import { FieldError, Input, Label } from '@/components/Input'
import { Container, PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { ErrorState } from '@/components/States'
import { Tabs } from '@/components/Tabs'
import { TIER_ORDER, TIERS, type TierKey } from '@/components/tiers'
import { toast } from '@/components/toasts'
import { MAX_PER_ORDER } from '@/features/booking/rules'
import { StatusBadge } from '@/features/studio/StatusBadge'
import { DEFAULT_PARAMS, generateLayout, layoutStats } from '@/features/venue/generators'
import { ParamControl } from '@/features/venue/params/ParamControl'
import { clampParams, VENUE_FIELDS } from '@/features/venue/params/fields'
import { VenuePreview } from '@/features/venue/VenuePreview'
import { useQueryClient } from '@tanstack/react-query'
import { cn } from '@/lib/cn'

type FormValues = EventFormBody

/** The form edits prices in rupees (the API takes paisa), so it caps them in rupees too. */
const MAX_PRICE_RS = 1_000_000
const FormSchema = EventFormBody.superRefine((v, ctx) => {
  v.tiers.forEach((t, i) => {
    if (t.price > MAX_PRICE_RS)
      ctx.addIssue({
        code: 'custom',
        path: ['tiers', i, 'price'],
        message: `Keep it at Rs ${MAX_PRICE_RS.toLocaleString('en-PK')} or less.`,
      })
  })
})

const KINDS: VenueKind[] = ['stadium', 'arena', 'theatre', 'ground', 'hall']

/** Suggested starting prices in rupees; organizers change them. */
const SUGGESTED_PRICE: Record<TierKey, number> = {
  vip: 10000,
  premium: 5000,
  enclosure: 3000,
  standard: 1500,
  general: 800,
  ga: 2000,
}

/** ISO → the value a datetime-local input wants, in local time. */
function toLocalInput(d: Date | string) {
  const x = typeof d === 'string' ? new Date(d) : d
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`
}

function blankForm(): FormValues {
  const start = new Date()
  start.setDate(start.getDate() + 30)
  start.setHours(19, 0, 0, 0)
  const now = new Date()
  now.setMinutes(0, 0, 0)
  return {
    title: '',
    subtitle: '',
    description: '',
    category: 'concert',
    startsAt: toLocalInput(start),
    endsAt: toLocalInput(new Date(start.getTime() + 3 * 3_600_000)),
    saleStart: toLocalInput(now),
    saleEnd: toLocalInput(new Date(start.getTime() - 3_600_000)),
    maxPerOrder: MAX_PER_ORDER,
    posterHue: Math.floor(Math.random() * 360),
    posterUrl: null,
    venue: { mode: 'existing', venueId: 0 },
    tiers: [],
  }
}

function fromEvent(e: StudioEvent): FormValues {
  return {
    title: e.title,
    subtitle: e.subtitle,
    description: e.description,
    category: e.category,
    startsAt: toLocalInput(e.startsAt),
    endsAt: toLocalInput(e.endsAt),
    saleStart: toLocalInput(e.saleStart),
    saleEnd: toLocalInput(e.saleEnd),
    maxPerOrder: e.maxPerOrder,
    posterHue: e.posterHue,
    posterUrl: e.posterUrl ?? null,
    venue: { mode: 'existing', venueId: e.venueId },
    tiers: e.tiers.map((t) => ({
      tierKey: t.tierKey,
      name: t.name,
      price: Math.round(t.price / 100),
    })),
  }
}

/** What goes on the wire: ISO dates and paisa. */
function toBody(v: FormValues): EventFormBody {
  const iso = (s: string) => new Date(s).toISOString()
  return {
    ...v,
    startsAt: iso(v.startsAt),
    endsAt: iso(v.endsAt),
    saleStart: iso(v.saleStart),
    saleEnd: iso(v.saleEnd),
    tiers: v.tiers.map((t) => ({ ...t, price: Math.round(t.price * 100) })),
  }
}

function Section({
  title,
  body,
  children,
  aside,
}: {
  title: string
  body?: string
  children: ReactNode
  aside?: ReactNode
}) {
  return (
    <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5 sm:p-6">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          {body && <p className="mt-1 text-sm text-ink-dim">{body}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  )
}

export function EventFormPage() {
  const params = useParams()
  const id = params.id ? Number(params.id) : null
  const existing = useStudioEvent(id)

  if (id !== null && existing.isError)
    return (
      <Container className="py-16">
        <ErrorState title="Couldn’t open this event" body={existing.error.message} />
      </Container>
    )
  // Wait for a fresh copy: a cached one may be from before the last save.
  if (id !== null && (!existing.data || !existing.isFetchedAfterMount))
    return (
      <Container className="space-y-4 py-10">
        <Skeleton className="h-14 w-96" />
        <Skeleton className="h-72" />
        <Skeleton className="h-72" />
      </Container>
    )
  return <EventForm key={id ?? 'new'} event={existing.data ?? null} />
}

function EventForm({ event }: { event: StudioEvent | null }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const save = useSaveEvent(event?.id ?? null)
  const venues = useStudioVenues()
  const [submitting, setSubmitting] = useState(false)
  const [action, setAction] = useState<'stay' | 'submit'>('stay')
  const locked = event?.venueLocked ?? false

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    getValues,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: event ? fromEvent(event) : blankForm(),
    mode: 'onTouched',
  })

  const venue = useWatch({ control, name: 'venue' })
  const tiers = useWatch({ control, name: 'tiers' })
  const hue = useWatch({ control, name: 'posterHue' })
  const posterUrl = useWatch({ control, name: 'posterUrl' })
  const category = useWatch({ control, name: 'category' })
  const title = useWatch({ control, name: 'title' })

  // Pick the first venue once the list arrives, for a new event.
  useEffect(() => {
    const first = venues.data?.items[0]
    if (!event && first && venue.mode === 'existing' && venue.venueId === 0)
      setValue('venue', { mode: 'existing', venueId: first.id }, { shouldDirty: false })
  }, [event, venues.data, venue, setValue])

  // The layout to preview: generated here for a custom venue, fetched for an existing one.
  const customParams = venue.mode === 'custom' ? venue.params : null
  const customKind = venue.mode === 'custom' ? venue.kind : null
  const customLayout = useMemo(() => {
    if (!customKind) return null
    try {
      return generateLayout(customKind, clampParams(customKind, customParams), {
        id: 'preview',
        name: 'Preview',
      })
    } catch {
      return null
    }
  }, [customKind, customParams])
  const fetched = useVenueLayout(venue.mode === 'existing' ? venue.venueId : null)
  const layout = customLayout ?? (venue.mode === 'existing' ? fetched.data : null) ?? null
  const stats = layout ? layoutStats(layout) : null

  // Tier rows follow the venue: one per tier the layout uses. Names and prices are kept.
  const tierKeys = useMemo(() => {
    if (!layout) return null
    const keys = new Set(layout.zones.map((z) => z.tier))
    return TIER_ORDER.filter((k) => keys.has(k))
  }, [layout])
  useEffect(() => {
    if (!tierKeys || locked) return
    const cur = getValues('tiers')
    const same = cur.length === tierKeys.length && cur.every((t, i) => t.tierKey === tierKeys[i])
    if (same) return
    setValue(
      'tiers',
      tierKeys.map(
        (k) =>
          cur.find((t) => t.tierKey === k) ?? {
            tierKey: k,
            name: TIERS[k].label,
            price: SUGGESTED_PRICE[k],
          },
      ),
      { shouldDirty: cur.length > 0 },
    )
  }, [tierKeys, locked, getValues, setValue])

  // Leaving with unsaved changes asks first.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && !submitting && currentLocation.pathname !== nextLocation.pathname,
  )

  const onPoster = (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/'))
      return toast.err('That isn’t an image', 'Use a JPG, PNG or WebP file.')
    if (file.size > 1_000_000) return toast.err('Poster too large', 'Use an image under 1 MB.')
    const reader = new FileReader()
    reader.onload = () => {
      const url = String(reader.result)
      if (url.length > POSTER_MAX_CHARS)
        return toast.err('Poster too large', 'Use an image under 1 MB.')
      setValue('posterUrl', url, { shouldDirty: true, shouldValidate: true })
    }
    reader.readAsDataURL(file)
  }

  const run = (then: 'stay' | 'submit') =>
    handleSubmit(async (values) => {
      setSubmitting(true)
      let saved: StudioEvent | null = null
      try {
        saved = await save.mutateAsync(toBody(values))
        if (then === 'submit' && saved.status === 'DRAFT') {
          await studioApi.submit(saved.id)
          void qc.invalidateQueries({ queryKey: ['studio'] })
          void qc.invalidateQueries({ queryKey: ['admin'] })
          toast.ok(
            'Sent for approval',
            'An admin will review it. You’ll see the status in My events.',
          )
        } else toast.ok(event ? 'Changes saved' : 'Draft saved', saved.title)
        reset(values)
        navigate('/studio/events', { replace: !event })
      } catch (e) {
        if (saved && !event) {
          // The draft was created but sending it for approval failed. Carry on from the
          // saved draft, so trying again updates it instead of creating a second one.
          reset(values)
          toast.err(
            'Draft saved, but not sent for approval',
            e instanceof ApiError ? e.message : 'Try “Save & submit” again.',
          )
          navigate(`/studio/events/${saved.id}/edit`, { replace: true })
          return
        }
        if (e instanceof ApiError && e.field) {
          const field =
            e.field.startsWith('venue') && venue.mode === 'existing' ? 'venue.venueId' : e.field
          setError(
            field as Path<FormValues>,
            { type: 'server', message: e.message },
            { shouldFocus: true },
          )
          toast.err('Check the form', e.message)
        } else
          toast.err(
            'Couldn’t save',
            e instanceof ApiError ? e.message : 'Something went wrong. Try again.',
          )
        setSubmitting(false)
      }
    })

  const venueOptions = (venues.data?.items ?? []).map((v) => ({
    value: String(v.id),
    label: `${v.name} · ${v.city} (${v.capacity.toLocaleString('en-PK')})`,
  }))
  const customValues = (venue.mode === 'custom' ? venue.params : {}) as Record<string, unknown>
  const tierError = errors.tiers?.message ?? errors.tiers?.root?.message
  const venueError =
    errors.venue?.message ??
    (errors.venue as { venueId?: { message?: string } } | undefined)?.venueId?.message

  return (
    <Container className="pb-32">
      <PageHeader
        eyebrow={
          <Link to="/studio/events" className="hover:underline">
            ← My events
          </Link>
        }
        title={event ? 'Edit event' : 'New event'}
        body={
          event
            ? locked
              ? 'This event is on sale: the venue and tiers are fixed, but details, dates and prices can change.'
              : 'Change anything, then save. Drafts go on sale after an admin approves them.'
            : 'Fill in the details, pick a venue template, set prices, then submit it for approval.'
        }
        actions={event && <StatusBadge event={event} />}
      />

      {event?.rejectReason && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-err/30 bg-err/8 p-4 text-sm">
          <Icon name="alert" size={18} className="mt-0.5 shrink-0 text-err" />
          <div>
            <p className="font-medium">An admin asked for changes</p>
            <p className="text-ink-dim">{event.rejectReason}</p>
          </div>
        </div>
      )}

      <form
        id="event-form"
        noValidate
        onSubmit={(e) => {
          setAction('stay')
          void run('stay')(e)
        }}
        className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
      >
        <div className="min-w-0 space-y-6">
          <Section title="Details" body="What people see on the event page and in search.">
            <div className="grid gap-4">
              <Input
                label="Title"
                placeholder="Lahore Qalandars vs Karachi Kings"
                error={errors.title?.message}
                {...register('title')}
              />
              <Input
                label="Subtitle"
                placeholder="PSL Eliminator under lights"
                error={errors.subtitle?.message}
                {...register('subtitle')}
              />
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="description">Description</Label>
                <textarea
                  id="description"
                  rows={5}
                  aria-invalid={Boolean(errors.description)}
                  className={cn(
                    'rounded-xl border bg-surface-2 px-3.5 py-2.5 text-sm transition-colors outline-none placeholder:text-ink-dim focus:border-brand',
                    errors.description ? 'border-err' : 'border-line',
                  )}
                  placeholder="Line-up, timings, what to bring…"
                  {...register('description')}
                />
                <FieldError message={errors.description?.message} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Controller
                  control={control}
                  name="category"
                  render={({ field }) => (
                    <Select
                      label="Category"
                      value={field.value}
                      onValueChange={(v) => field.onChange(Category.parse(v))}
                      options={Category.options.map((c) => ({
                        value: c,
                        label: CATEGORY[c].label,
                      }))}
                    />
                  )}
                />
                <Controller
                  control={control}
                  name="maxPerOrder"
                  render={({ field }) => (
                    <Select
                      label="Max tickets per order"
                      value={String(field.value)}
                      onValueChange={(v) => field.onChange(Number(v))}
                      options={Array.from({ length: MAX_PER_ORDER }, (_, i) => ({
                        value: String(i + 1),
                        label: String(i + 1),
                      }))}
                    />
                  )}
                />
              </div>
            </div>
          </Section>

          <Section
            title="When"
            body="Times are in your local time zone. Sales must close before the event starts."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                type="datetime-local"
                label="Starts"
                error={errors.startsAt?.message}
                {...register('startsAt')}
              />
              <Input
                type="datetime-local"
                label="Ends"
                error={errors.endsAt?.message}
                {...register('endsAt')}
              />
              <Input
                type="datetime-local"
                label="Sales open"
                error={errors.saleStart?.message}
                {...register('saleStart')}
              />
              <Input
                type="datetime-local"
                label="Sales close"
                error={errors.saleEnd?.message}
                {...register('saleEnd')}
              />
            </div>
          </Section>

          <Section
            title="Venue"
            body={
              locked
                ? 'Fixed while the event is on sale.'
                : 'Use a saved venue, or build a new one from a template.'
            }
            aside={
              !locked && (
                <Tabs
                  value={venue.mode}
                  onValueChange={(m) =>
                    setValue(
                      'venue',
                      m === 'custom'
                        ? {
                            mode: 'custom',
                            kind: 'stadium',
                            name: '',
                            city: '',
                            params: structuredClone(DEFAULT_PARAMS.stadium) as unknown as Record<
                              string,
                              unknown
                            >,
                          }
                        : { mode: 'existing', venueId: venues.data?.items[0]?.id ?? 0 },
                      { shouldDirty: true },
                    )
                  }
                  items={[
                    { value: 'existing', label: 'Saved venue' },
                    { value: 'custom', label: 'New from template' },
                  ]}
                />
              )
            }
          >
            <fieldset disabled={locked} className="space-y-4">
              {venue.mode === 'existing' ? (
                <Select
                  label="Venue"
                  value={venue.venueId ? String(venue.venueId) : undefined}
                  onValueChange={(v) =>
                    setValue(
                      'venue',
                      { mode: 'existing', venueId: Number(v) },
                      { shouldDirty: true, shouldValidate: true },
                    )
                  }
                  options={venueOptions}
                  placeholder={venues.isLoading ? 'Loading venues…' : 'Pick a venue'}
                />
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Venue name"
                      placeholder="Expo Centre Hall 2"
                      error={
                        (errors.venue as { name?: { message?: string } } | undefined)?.name?.message
                      }
                      {...register('venue.name')}
                    />
                    <Input
                      label="City"
                      placeholder="Karachi"
                      error={
                        (errors.venue as { city?: { message?: string } } | undefined)?.city?.message
                      }
                      {...register('venue.city')}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-sm font-medium">Template</span>
                    <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1 sm:grid-cols-5">
                      {KINDS.map((k) => (
                        <button
                          key={k}
                          type="button"
                          aria-pressed={venue.kind === k}
                          onClick={() =>
                            setValue(
                              'venue',
                              {
                                ...venue,
                                kind: k,
                                params: structuredClone(DEFAULT_PARAMS[k]) as unknown as Record<
                                  string,
                                  unknown
                                >,
                              },
                              { shouldDirty: true },
                            )
                          }
                          className={cn(
                            'h-9 rounded-lg text-sm capitalize transition-colors',
                            venue.kind === k
                              ? 'bg-surface text-ink shadow-1'
                              : 'text-ink-dim hover:text-ink',
                          )}
                        >
                          {k}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    {VENUE_FIELDS[venue.kind].map((f) => (
                      <ParamControl
                        key={`${venue.kind}-${f.key}`}
                        field={f}
                        value={customValues[f.key]}
                        onChange={(v) =>
                          setValue(
                            'venue.params',
                            { ...customValues, [f.key]: v },
                            { shouldDirty: true },
                          )
                        }
                      />
                    ))}
                  </div>
                </>
              )}
              <FieldError message={venueError} />
            </fieldset>
          </Section>

          <Section
            title="Ticket tiers"
            body="One price per tier in this venue. The colours match the seat map."
          >
            {tiers.length === 0 ? (
              venues.isError || fetched.isError ? (
                <div className="flex flex-wrap items-center gap-3 text-sm text-err">
                  Couldn’t load the venue.
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void (venues.isError ? venues.refetch() : fetched.refetch())}
                  >
                    Try again
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-ink-dim">Pick a venue to set prices.</p>
              )
            ) : (
              <div className="space-y-3">
                {tiers.map((t, i) => (
                  <div
                    key={t.tierKey}
                    className="grid items-start gap-3 sm:grid-cols-[150px_minmax(0,1fr)_180px]"
                  >
                    <div className="flex h-10 items-center gap-2 text-sm sm:mt-[26px]">
                      <span
                        className="size-3 rounded-full"
                        style={{ background: TIERS[t.tierKey].color }}
                      />
                      {TIERS[t.tierKey].label}
                    </div>
                    <Input
                      label="Name shown to buyers"
                      disabled={locked}
                      error={errors.tiers?.[i]?.name?.message}
                      {...register(`tiers.${i}.name`)}
                    />
                    <Input
                      label="Price (Rs)"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      step={1}
                      className="mono"
                      error={errors.tiers?.[i]?.price?.message}
                      {...register(`tiers.${i}.price`, { valueAsNumber: true })}
                    />
                  </div>
                ))}
              </div>
            )}
            <FieldError message={tierError} />
          </Section>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">
          <Section title="Poster">
            <div className="relative aspect-[4/3] overflow-hidden rounded-2xl">
              <Poster hue={hue} category={category} image={posterUrl} />
              <p className="absolute right-3 bottom-3 left-3 line-clamp-2 text-lg font-bold text-white drop-shadow">
                {title || 'Your event'}
              </p>
            </div>
            <div className="mt-4 space-y-3">
              <label className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm text-ink-dim transition-colors hover:border-ink-dim hover:text-ink focus-within:ring-2 focus-within:ring-brand/60">
                <Icon name="plus" size={16} />{' '}
                {posterUrl ? 'Replace image' : 'Upload image (≤ 1 MB)'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    onPoster(e.target.files?.[0])
                    e.target.value = '' // so picking the same file again still fires
                  }}
                />
              </label>
              {posterUrl ? (
                <button
                  type="button"
                  className="text-xs text-ink-dim underline-offset-2 hover:text-ink hover:underline"
                  onClick={() => setValue('posterUrl', null, { shouldDirty: true })}
                >
                  Remove image and use the generated poster
                </button>
              ) : (
                <ParamControl
                  field={{ key: 'hue', label: 'Poster colour', type: 'range', min: 0, max: 359 }}
                  value={hue}
                  format={(n) => `${n}°`}
                  onChange={(v) => setValue('posterHue', Number(v), { shouldDirty: true })}
                />
              )}
              <FieldError message={errors.posterUrl?.message} />
            </div>
          </Section>

          <Section
            title="Venue preview"
            aside={
              stats && <Badge tone="brand">{stats.capacity.toLocaleString('en-PK')} capacity</Badge>
            }
          >
            <div className="aspect-square rounded-2xl bg-surface-2 p-3">
              {layout ? (
                <VenuePreview layout={layout} />
              ) : fetched.isError ? (
                <p className="grid h-full place-items-center text-sm text-ink-dim">
                  Preview unavailable
                </p>
              ) : (
                <Skeleton className="h-full w-full" />
              )}
            </div>
            {stats && (
              <p className="mt-3 text-xs text-ink-dim">
                {stats.zones} zones · {stats.seats.toLocaleString('en-PK')} seats ·{' '}
                {stats.standing.toLocaleString('en-PK')} standing
              </p>
            )}
          </Section>
        </aside>
      </form>

      {/* Portaled: the page transition's transform would otherwise pin it to the page, not the screen. */}
      {createPortal(
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-line bg-bg/85 backdrop-blur-xl md:bottom-0">
          <Container className="flex items-center justify-end gap-3 py-3">
            <p className="mr-auto hidden text-sm text-ink-dim sm:block">
              {isDirty ? 'Unsaved changes' : 'All changes saved'}
            </p>
            <Button
              type="submit"
              form="event-form"
              variant={event?.status === 'DRAFT' || !event ? 'outline' : 'primary'}
              loading={isSubmitting && action === 'stay'}
              disabled={isSubmitting}
            >
              {event && event.status !== 'DRAFT' ? 'Save changes' : 'Save draft'}
            </Button>
            {(!event || event.status === 'DRAFT') && (
              <Button
                type="button"
                loading={isSubmitting && action === 'submit'}
                disabled={isSubmitting}
                onClick={() => {
                  setAction('submit')
                  void run('submit')()
                }}
              >
                <Icon name="send" size={16} /> Save & submit
              </Button>
            )}
          </Container>
        </div>,
        document.body,
      )}

      <Dialog
        open={blocker.state === 'blocked'}
        onOpenChange={(o) => !o && blocker.reset?.()}
        title="Leave without saving?"
        description="Your changes to this event will be lost."
        footer={
          <>
            <Button variant="ghost" onClick={() => blocker.reset?.()}>
              Keep editing
            </Button>
            <Button variant="danger" onClick={() => blocker.proceed?.()}>
              Discard changes
            </Button>
          </>
        }
      />
    </Container>
  )
}

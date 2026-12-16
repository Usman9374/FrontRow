// /events — search and filter everything that's on. Every filter lives in the URL, so a
// refresh or a shared link shows exactly the same list.

import { isMac } from '@/components/paletteStore'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { useCities, useEvents, useEventsInfinite, type EventQuery } from '@/api/events'
import { Button } from '@/components/Button'
import { CATEGORY, CATEGORY_ORDER } from '@/components/categories'
import { EventCard, EventCardSkeleton, EventRowSkeleton } from '@/components/EventCard'
import { Drawer } from '@/components/Dialog'
import { Icon } from '@/components/Icon'
import { Input } from '@/components/Input'
import { Container } from '@/components/PageHeader'
import { DateStrip } from '@/ui/DateStrip'
import { Select } from '@/components/Select'
import { EmptyState, ErrorState } from '@/components/States'
import { HeartButton } from '@/features/favourites/HeartButton'
import { cn } from '@/lib/cn'
import { useSmoothScroll } from '@/lib/useSmoothScroll'
import { Stagger, StaggerItem } from '@/motion/primitives'
import { springSoft } from '@/motion/tokens'

const PAGE = 12
type Sort = NonNullable<EventQuery['sort']>

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const addDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d
}

const DATE_PRESETS = [
  { label: 'This week', from: () => iso(new Date()), to: () => iso(addDays(7)) },
  { label: 'Next 30 days', from: () => iso(new Date()), to: () => iso(addDays(30)) },
]
const PRICE_PRESETS = [
  { label: 'Under Rs 1,000', min: '', max: '1000' },
  { label: 'Rs 1,000 – 5,000', min: '1000', max: '5000' },
  { label: 'Rs 5,000+', min: '5000', max: '' },
]

/** Reads and writes the filters in the URL. Prices are rupees in the URL, paisa in the API. */
function useFilters() {
  const [params, setParams] = useSearchParams()
  const get = (k: string) => params.get(k) ?? ''
  const f = {
    q: get('q'),
    category: get('category'),
    city: get('city'),
    from: get('from'),
    to: get('to'),
    minPrice: get('minPrice'),
    maxPrice: get('maxPrice'),
    sort: (get('sort') || 'date') as Sort,
    view: (get('view') || 'grid') as 'grid' | 'list',
  }
  const set = (patch: Partial<Record<keyof typeof f, string>>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      const isDefault = (k === 'sort' && v === 'date') || (k === 'view' && v === 'grid')
      if (v && !isDefault) next.set(k, v)
      else next.delete(k)
    }
    setParams(next, { replace: true })
  }
  const clear = () => {
    const next = new URLSearchParams()
    if (f.view !== 'grid') next.set('view', f.view)
    setParams(next, { replace: true })
  }
  return { f, set, clear }
}

const rupees = (v: string) => (v && Number.isFinite(Number(v)) ? Number(v) * 100 : undefined)

export function DiscoverPage() {
  useSmoothScroll()
  const { f, set, clear } = useFilters()
  const [draft, setDraft] = useState(f.q)
  const [filtersOpen, setFiltersOpen] = useState(false)

  // Keep the box in step with the URL (back/forward, chips, Cmd+K) and search as you type.
  useEffect(() => setDraft((d) => (d.trim() === f.q ? d : f.q)), [f.q])
  useEffect(() => {
    if (draft.trim() === f.q) return
    const t = window.setTimeout(() => set({ q: draft.trim() }), 300)
    return () => clearTimeout(t)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  const query = {
    q: f.q,
    category: f.category,
    city: f.city,
    from: f.from,
    to: f.to,
    minPrice: rupees(f.minPrice),
    maxPrice: rupees(f.maxPrice),
    sort: f.sort,
    pageSize: PAGE,
  }
  const events = useEventsInfinite(query)
  const items = events.data?.pages.flatMap((p) => p.items) ?? []
  const total = events.data?.pages[0]?.total ?? 0

  // Load the next page when the sentinel scrolls into view (the button stays as a fallback).
  const sentinel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el || !events.hasNextPage) return
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && !events.isFetchingNextPage) events.fetchNextPage()
      },
      { rootMargin: '400px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [events.hasNextPage, events.isFetchingNextPage, events.fetchNextPage, events])

  const upcoming = useEvents({ sort: 'date', pageSize: 50 })
  const dayDates = upcoming.data?.items.map((e) => e.startsAt) ?? []
  const chips = activeChips(f, set)
  const list = f.view === 'list'

  return (
    <Container>
      <div className="flex flex-wrap items-end justify-between gap-3 pt-6 pb-5">
        <div>
          <p className="eyebrow mb-2">Discover</p>
          <h1 className="display text-[clamp(2.6rem,5vw,4rem)]">
            What’s <em className="text-brand">on</em>
          </h1>
        </div>
      </div>

      <div className="mb-4 rounded-[var(--radius-panel)] border border-line bg-surface p-3 shadow-1 sm:p-4">
        <CategoryStrip value={f.category} onChange={(c) => set({ category: c })} />
        <div className="my-3 h-px bg-line" />
        <DateStrip
          days={21}
          selected={f.from && f.from === f.to ? f.from : null}
          onSelect={(k) => set({ from: k ?? '', to: k ?? '' })}
          dates={dayDates}
        />
      </div>

      <form
        className="mb-6 flex flex-wrap items-start gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          set({ q: draft.trim() })
        }}
        role="search"
      >
        <div className="min-w-[220px] flex-1 [&_div]:rounded-full">
          <Input
            aria-label="Search events"
            placeholder="Search events, venues, cities…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            leading={<Icon name="search" size={18} />}
            trailing={
              <kbd className="mono hidden rounded-md border border-line px-1.5 py-0.5 text-[11px] text-ink-dim sm:inline">
                {isMac() ? '⌘K' : 'Ctrl K'}
              </kbd>
            }
          />
        </div>
        <Select
          className="w-[180px]"
          aria-label="Sort events"
          value={f.sort}
          onValueChange={(v) => set({ sort: v })}
          options={[
            { value: 'date', label: 'Soonest first' },
            { value: 'price', label: 'Lowest price' },
            { value: 'popular', label: 'Selling fastest' },
          ]}
        />
        <ViewToggle view={f.view} onChange={(v) => set({ view: v })} />
        <Button
          type="button"
          variant="outline"
          className="h-11 lg:hidden"
          onClick={() => setFiltersOpen(true)}
        >
          <Icon name="filter" size={18} /> Filters
          {chips.length > 0 && (
            <span className="mono rounded-full bg-brand px-1.5 text-xs text-brand-ink">
              {chips.length}
            </span>
          )}
        </Button>
      </form>

      <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="hidden lg:block" aria-label="Filters">
          <div className="sticky top-20 rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-1">
            <Filters f={f} set={set} />
          </div>
        </aside>

        <section aria-label="Results" className="min-w-0">
          <div className="mb-4 flex min-h-8 flex-wrap items-center gap-2">
            <p className="mr-2 text-sm text-ink-dim" aria-live="polite">
              {events.isPending ? (
                'Searching…'
              ) : (
                <>
                  <span className="mono text-ink">{total}</span> event{total === 1 ? '' : 's'}
                </>
              )}
            </p>
            <AnimatePresence initial={false}>
              {chips.map((c) => (
                <motion.button
                  key={c.key}
                  layout
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  transition={springSoft}
                  onClick={c.clear}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs transition-colors hover:border-brand/60"
                  aria-label={`Remove filter ${c.label}`}
                >
                  {c.label} <Icon name="x" size={12} />
                </motion.button>
              ))}
            </AnimatePresence>
            {chips.length > 1 && (
              <button
                onClick={() => {
                  setDraft('')
                  clear()
                }}
                className="text-xs text-brand hover:underline"
              >
                Clear all
              </button>
            )}
          </div>

          {events.isError ? (
            <ErrorState
              body={(events.error as Error).message}
              action={<Button onClick={() => events.refetch()}>Retry</Button>}
            />
          ) : events.isPending ? (
            <ResultsGrid list={list}>
              {Array.from({ length: 6 }, (_, i) =>
                list ? <EventRowSkeleton key={i} /> : <EventCardSkeleton key={i} />,
              )}
            </ResultsGrid>
          ) : items.length === 0 ? (
            <EmptyState
              icon="search"
              title="No events match"
              body="Try a different search or loosen the filters."
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setDraft('')
                    clear()
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <div className={cn('transition-opacity', events.isPlaceholderData && 'opacity-60')}>
              <Stagger
                key={`${JSON.stringify(query)}|${f.view}`}
                className={list ? 'grid gap-3' : 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3'}
              >
                {items.map((e, i) => (
                  <StaggerItem key={e.id} index={i % PAGE}>
                    <EventCard
                      event={e}
                      variant={list ? 'row' : 'grid'}
                      action={<HeartButton eventId={e.id} />}
                    />
                  </StaggerItem>
                ))}
              </Stagger>
              <div ref={sentinel} className="mt-8 flex justify-center">
                {events.hasNextPage ? (
                  <Button
                    variant="outline"
                    onClick={() => events.fetchNextPage()}
                    disabled={events.isFetchingNextPage}
                  >
                    {events.isFetchingNextPage ? 'Loading…' : 'Load more'}
                  </Button>
                ) : (
                  items.length > PAGE && <p className="text-sm text-ink-dim">That's everything.</p>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <Drawer
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        title="Filters"
        side="bottom"
        footer={
          <>
            <Button variant="ghost" onClick={clear}>
              Clear
            </Button>
            <Button className="ml-auto" onClick={() => setFiltersOpen(false)}>
              Show {total} event{total === 1 ? '' : 's'}
            </Button>
          </>
        }
      >
        <Filters f={f} set={set} />
      </Drawer>
    </Container>
  )
}

function ResultsGrid({ list, children }: { list: boolean; children: ReactNode }) {
  return (
    <div className={list ? 'grid gap-3' : 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3'}>
      {children}
    </div>
  )
}

function ViewToggle({
  view,
  onChange,
}: {
  view: 'grid' | 'list'
  onChange: (v: 'grid' | 'list') => void
}) {
  return (
    <div
      className="flex h-11 items-center rounded-full bg-surface-2 p-1"
      role="group"
      aria-label="Layout"
    >
      {(['grid', 'list'] as const).map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={view === v}
          aria-label={v === 'grid' ? 'Grid view' : 'List view'}
          className={cn(
            'relative grid h-full w-10 place-items-center rounded-full transition-colors',
            view === v ? 'text-ink' : 'text-ink-dim hover:text-ink',
          )}
        >
          {view === v && (
            <motion.span
              layoutId="view-pill"
              className="absolute inset-0 rounded-full bg-surface shadow-1"
              transition={springSoft}
            />
          )}
          <span className="relative">
            <Icon name={v} size={18} />
          </span>
        </button>
      ))}
    </div>
  )
}

type F = ReturnType<typeof useFilters>['f']
type SetF = ReturnType<typeof useFilters>['set']

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="eyebrow mb-3">{title}</legend>
      {children}
    </fieldset>
  )
}

function Pill({
  on,
  onClick,
  children,
}: {
  on: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        'rounded-full border px-3 py-1.5 text-sm transition-colors',
        on
          ? 'border-ink bg-deep text-deep-ink'
          : 'border-line bg-surface text-ink-dim hover:border-line-strong hover:text-ink',
      )}
    >
      {children}
    </button>
  )
}

function Filters({ f, set }: { f: F; set: SetF }) {
  const cities = useCities()
  const [min, setMin] = useState(f.minPrice)
  const [max, setMax] = useState(f.maxPrice)
  useEffect(() => setMin(f.minPrice), [f.minPrice])
  useEffect(() => setMax(f.maxPrice), [f.maxPrice])
  // Swap a reversed range instead of silently showing nothing.
  const commitPrice = () => {
    const lo = Number(min)
    const hi = Number(max)
    if (min && max && lo > hi) {
      setMin(max)
      setMax(min)
      set({ minPrice: max, maxPrice: min })
    } else set({ minPrice: min, maxPrice: max })
  }

  return (
    <div className="space-y-7">
      <FilterGroup title="City">
        <Select
          value={f.city || 'all'}
          onValueChange={(v) => set({ city: v === 'all' ? '' : v })}
          options={[
            { value: 'all', label: 'Any city' },
            ...(cities.data?.items ?? []).map((c) => ({ value: c, label: c })),
          ]}
        />
      </FilterGroup>

      <FilterGroup title="Dates">
        <div className="flex flex-wrap gap-2">
          {DATE_PRESETS.map((p) => {
            const on = f.from === p.from() && f.to === p.to()
            return (
              <Pill
                key={p.label}
                on={on}
                onClick={() => set(on ? { from: '', to: '' } : { from: p.from(), to: p.to() })}
              >
                {p.label}
              </Pill>
            )
          })}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="date"
            label="From"
            value={f.from}
            max={f.to || undefined}
            onChange={(e) => set({ from: e.target.value })}
          />
          <Input
            type="date"
            label="To"
            value={f.to}
            min={f.from || undefined}
            onChange={(e) => set({ to: e.target.value })}
          />
        </div>
      </FilterGroup>

      <FilterGroup title="Price (Rs)">
        <div className="flex flex-wrap gap-2">
          {PRICE_PRESETS.map((p) => {
            const on = f.minPrice === p.min && f.maxPrice === p.max
            return (
              <Pill
                key={p.label}
                on={on}
                onClick={() =>
                  set(on ? { minPrice: '', maxPrice: '' } : { minPrice: p.min, maxPrice: p.max })
                }
              >
                {p.label}
              </Pill>
            )
          })}
        </div>
        <form
          className="grid grid-cols-2 gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            commitPrice()
          }}
        >
          <Input
            inputMode="numeric"
            label="Min"
            placeholder="0"
            value={min}
            onChange={(e) => setMin(e.target.value.replace(/\D/g, ''))}
            onBlur={commitPrice}
          />
          <Input
            inputMode="numeric"
            label="Max"
            placeholder="Any"
            value={max}
            onChange={(e) => setMax(e.target.value.replace(/\D/g, ''))}
            onBlur={commitPrice}
          />
        </form>
      </FilterGroup>
    </div>
  )
}

function activeChips(f: F, set: SetF) {
  const fmtDay = (s: string) =>
    new Date(`${s}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  const chips: { key: string; label: string; clear: () => void }[] = []
  if (f.q) chips.push({ key: 'q', label: `“${f.q}”`, clear: () => set({ q: '' }) })
  if (f.category && f.category in CATEGORY)
    chips.push({
      key: 'category',
      label: CATEGORY[f.category as keyof typeof CATEGORY].label,
      clear: () => set({ category: '' }),
    })
  if (f.city) chips.push({ key: 'city', label: f.city, clear: () => set({ city: '' }) })
  if (f.from || f.to)
    chips.push({
      key: 'dates',
      label: `${f.from ? fmtDay(f.from) : 'Any'} – ${f.to ? fmtDay(f.to) : 'any'}`,
      clear: () => set({ from: '', to: '' }),
    })
  if (f.minPrice || f.maxPrice)
    chips.push({
      key: 'price',
      label: `Rs ${Number(f.minPrice || 0).toLocaleString()} – ${f.maxPrice ? `Rs ${Number(f.maxPrice).toLocaleString()}` : 'any'}`,
      clear: () => set({ minPrice: '', maxPrice: '' }),
    })
  return chips
}

/** Category tabs with icons, horizontally scrollable on phones. "All" clears. */
function CategoryStrip({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const items = [
    { key: '', label: 'All', icon: 'grid' as const },
    ...CATEGORY_ORDER.map((k) => ({ key: k, label: CATEGORY[k].label, icon: CATEGORY[k].icon })),
  ]
  return (
    <div
      className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1"
      role="tablist"
      aria-label="Category"
    >
      {items.map((c) => {
        const on = value === c.key
        return (
          <button
            key={c.key || 'all'}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(on && c.key ? '' : c.key)}
            className={cn(
              'relative inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors',
              on ? 'text-deep-ink' : 'text-ink-dim hover:bg-surface-2 hover:text-ink',
            )}
          >
            {on && (
              <motion.span
                layoutId="cat-pill"
                transition={springSoft}
                className="absolute inset-0 rounded-full bg-deep"
              />
            )}
            <Icon name={c.icon} size={16} className="relative" />
            <span className="relative">{c.label}</span>
          </button>
        )
      })}
    </div>
  )
}

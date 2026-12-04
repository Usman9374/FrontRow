import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useEvents } from '@/api/events'
import { Button } from '@/components/Button'
import { CATEGORY } from '@/components/categories'
import { EventCard, EventCardSkeleton } from '@/components/EventCard'
import { Icon } from '@/components/Icon'
import { Input } from '@/components/Input'
import { Container, PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { EmptyState, ErrorState } from '@/components/States'
import { Stagger, StaggerItem } from '@/motion/primitives'

/** Phase 1 version: search + category + sort in the URL. Full filters, Cmd+K etc. arrive in phase 3. */
export function DiscoverPage() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const category = params.get('category') ?? ''
  const sort = (params.get('sort') as 'date' | 'price' | 'popular') ?? 'date'
  const [draft, setDraft] = useState(q)

  const events = useEvents({ q, category, sort, pageSize: 24 })

  const update = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }

  return (
    <Container>
      <PageHeader
        eyebrow="Discover"
        title="What's on"
        body="Matches, concerts, plays and festivals across Pakistan."
      />
      <form
        className="mb-8 grid gap-3 sm:grid-cols-[1fr_200px_180px]"
        onSubmit={(e) => {
          e.preventDefault()
          update('q', draft.trim())
        }}
        role="search"
      >
        <Input
          aria-label="Search events"
          placeholder="Search events, venues, cities…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          leading={<Icon name="search" size={18} />}
        />
        <Select
          value={category || 'all'}
          onValueChange={(v) => update('category', v === 'all' ? '' : v)}
          options={[
            { value: 'all', label: 'All categories' },
            ...Object.entries(CATEGORY).map(([value, c]) => ({ value, label: c.label })),
          ]}
        />
        <Select
          value={sort}
          onValueChange={(v) => update('sort', v === 'date' ? '' : v)}
          options={[
            { value: 'date', label: 'Soonest first' },
            { value: 'price', label: 'Lowest price' },
            { value: 'popular', label: 'Selling fastest' },
          ]}
        />
      </form>

      {events.isError ? (
        <ErrorState
          body={(events.error as Error).message}
          action={<Button onClick={() => events.refetch()}>Retry</Button>}
        />
      ) : events.isPending ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <EventCardSkeleton key={i} />
          ))}
        </div>
      ) : events.data.items.length === 0 ? (
        <EmptyState
          icon="search"
          title="No events match"
          body="Try a different search or clear the filters."
          action={
            <Button
              variant="outline"
              onClick={() => {
                setDraft('')
                setParams({}, { replace: true })
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <>
          <p className="mb-4 text-sm text-ink-dim" aria-live="polite">
            <span className="mono text-ink">{events.data.total}</span> events
          </p>
          <Stagger
            key={`${q}|${category}|${sort}`}
            className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
          >
            {events.data.items.map((e, i) => (
              <StaggerItem key={e.id} index={i}>
                <EventCard event={e} />
              </StaggerItem>
            ))}
          </Stagger>
        </>
      )}
    </Container>
  )
}

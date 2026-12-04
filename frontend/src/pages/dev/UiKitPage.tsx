// /dev/ui: every core component in one place, for checking both themes and Motion off.

import { useState } from 'react'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { Dialog, Drawer } from '@/components/Dialog'
import { Input } from '@/components/Input'
import { Container, PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { EmptyState, ErrorState } from '@/components/States'
import { Tabs } from '@/components/Tabs'
import { TierChip } from '@/components/TierChip'
import { TIER_ORDER } from '@/components/tiers'
import { toast } from '@/components/toasts'
import { CountUp, Reveal } from '@/motion/primitives'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Reveal className="rounded-[var(--radius-card)] border border-line bg-surface p-6">
      <h2 className="mb-5 text-xl font-semibold">{title}</h2>
      {children}
    </Reveal>
  )
}

export function UiKitPage() {
  const [dialog, setDialog] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [tab, setTab] = useState('one')
  const [sel, setSel] = useState('standard')
  return (
    <Container>
      <PageHeader
        eyebrow="Dev"
        title="UI kit"
        body="Core components, tokens and motion primitives."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Buttons">
          <div className="flex flex-wrap gap-2">
            <Button>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Danger</Button>
            <Button loading>Loading</Button>
            <Button disabled>Disabled</Button>
          </div>
        </Section>
        <Section title="Inputs">
          <div className="grid gap-4">
            <Input label="Email" placeholder="you@example.com" hint="We never share it." />
            <Input label="Promo code" defaultValue="FRONTROW50" error="That code has expired." />
            <Select
              label="Tier"
              value={sel}
              onValueChange={setSel}
              options={TIER_ORDER.map((t) => ({ value: t, label: t }))}
            />
          </div>
        </Section>
        <Section title="Tiers, badges, numbers">
          <div className="flex flex-wrap gap-2">
            {TIER_ORDER.map((t) => (
              <TierChip key={t} tier={t} price="Rs 1,500" />
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge>Neutral</Badge>
            <Badge tone="brand">Brand</Badge>
            <Badge tone="ok" dot>
              Confirmed
            </Badge>
            <Badge tone="warn" dot>
              Held
            </Badge>
            <Badge tone="err" dot>
              Cancelled
            </Badge>
          </div>
          <p className="mono mt-6 text-4xl font-semibold">
            Rs <CountUp value={1245000} />
          </p>
        </Section>
        <Section title="Overlays and toasts">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setDialog(true)}>
              Dialog
            </Button>
            <Button variant="outline" onClick={() => setDrawer(true)}>
              Drawer
            </Button>
            <Button
              variant="outline"
              onClick={() => toast.ok('Seats held', 'B-14 and B-15 are yours for 10 minutes.')}
            >
              Success toast
            </Button>
            <Button
              variant="outline"
              onClick={() => toast.err('Seat taken', 'B-14 was just taken by someone else.')}
            >
              Error toast
            </Button>
          </div>
          <div className="mt-6">
            <Tabs
              value={tab}
              onValueChange={setTab}
              items={[
                {
                  value: 'one',
                  label: 'Overview',
                  content: (
                    <p className="text-sm text-ink-dim">The active pill slides between tabs.</p>
                  ),
                },
                {
                  value: 'two',
                  label: 'Seats',
                  content: <p className="text-sm text-ink-dim">Second tab.</p>,
                },
                {
                  value: 'three',
                  label: 'Reviews',
                  content: <p className="text-sm text-ink-dim">Third tab.</p>,
                },
              ]}
            />
          </div>
        </Section>
        <Section title="Skeletons">
          <div className="space-y-3">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-24 w-full" />
          </div>
        </Section>
        <div className="grid gap-6">
          <EmptyState
            title="Nothing here yet"
            body="Empty state with an action."
            action={<Button size="sm">Do something</Button>}
          />
          <ErrorState
            body="Error state for failed loads."
            action={
              <Button size="sm" variant="outline">
                Retry
              </Button>
            }
          />
        </div>
      </div>

      <Dialog
        open={dialog}
        onOpenChange={setDialog}
        title="Cancel this booking?"
        description="Your seats go back on sale straight away. This can't be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(false)}>
              Keep it
            </Button>
            <Button variant="danger" onClick={() => setDialog(false)}>
              Cancel booking
            </Button>
          </>
        }
      />
      <Drawer
        open={drawer}
        onOpenChange={setDrawer}
        title="Your selection"
        description="2 seats · Premium Stand"
        footer={
          <Button className="w-full" onClick={() => setDrawer(false)}>
            Hold seats
          </Button>
        }
      >
        <div className="space-y-3">
          <TierChip tier="premium" label="B-14" price="Rs 6,000" />
          <TierChip tier="premium" label="B-15" price="Rs 6,000" />
        </div>
      </Drawer>
    </Container>
  )
}

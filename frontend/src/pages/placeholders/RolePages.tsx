// Role homes for phase 1: real layouts with honest "coming in phase N" content,
// so guards and navigation can be demoed now. Each is replaced in its own phase.

import { useNavigate } from 'react-router'
import { Badge } from '@/components/Badge'
import { Button } from '@/components/Button'
import { Icon, type IconName } from '@/components/Icon'
import { Container, PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/States'
import { ROLE_LABEL, useSession } from '@/features/auth/session'
import { CountUp, Stagger, StaggerItem } from '@/motion/primitives'

function Stat({
  label,
  value,
  icon,
  prefix,
}: {
  label: string
  value: number
  icon: IconName
  prefix?: string
}) {
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
      <div className="flex items-center justify-between text-ink-dim">
        <span className="text-sm">{label}</span>
        <Icon name={icon} size={18} />
      </div>
      <p className="mono mt-4 truncate text-2xl font-semibold xl:text-3xl">
        {prefix}
        <CountUp value={value} />
      </p>
    </div>
  )
}

function Welcome() {
  const user = useSession((s) => s.user)!
  return (
    <Badge tone="brand" dot>
      {ROLE_LABEL[user.role]} · {user.fullName}
    </Badge>
  )
}

export function StudioPage() {
  return (
    <Container>
      <PageHeader
        eyebrow="Organizer studio"
        title="Your events at a glance"
        body="Sales, occupancy and check-ins across your events."
        actions={<Welcome />}
      />
      <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Tickets sold', value: 48210, icon: 'ticket' as const },
          { label: 'Revenue', value: 6145000, icon: 'chart' as const, prefix: 'Rs ' },
          { label: 'Avg occupancy %', value: 57, icon: 'stadium' as const },
          { label: 'Checked in', value: 12904, icon: 'scan' as const },
        ].map((s, i) => (
          <StaggerItem key={s.label} index={i}>
            <Stat {...s} />
          </StaggerItem>
        ))}
      </Stagger>
      <EmptyState
        className="mt-8"
        icon="chart"
        title="Dashboard charts arrive in phase 5"
        body="Sales charts, the four window-function reports and the event form plug in here."
      />
    </Container>
  )
}

export function GatePage() {
  return (
    <Container>
      <PageHeader
        eyebrow="Gate"
        title="Scan tickets"
        body="Pick an event, then scan QR codes or type a booking code."
        actions={<Welcome />}
      />
      <EmptyState
        icon="scan"
        title="The scanner arrives in phase 5"
        body="Camera scan, manual codes and the ACCEPTED / DUPLICATE / REJECTED sweep."
      />
    </Container>
  )
}

export function AdminPage() {
  return (
    <Container>
      <PageHeader
        eyebrow="Admin"
        title="Platform overview"
        body="Users, roles, event approvals and the audit trail."
        actions={<Welcome />}
      />
      <Stagger className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Users', value: 5, icon: 'user' as const },
          { label: 'Published events', value: 20, icon: 'calendar' as const },
          { label: 'Pending approvals', value: 0, icon: 'shield' as const },
        ].map((s, i) => (
          <StaggerItem key={s.label} index={i}>
            <Stat {...s} />
          </StaggerItem>
        ))}
      </Stagger>
      <EmptyState
        className="mt-8"
        icon="shield"
        title="Admin tools arrive in phase 5"
        body="Users table, approval queue and the audit-log viewer."
      />
    </Container>
  )
}

export function TicketsPage() {
  const navigate = useNavigate()
  return (
    <Container>
      <PageHeader eyebrow="Wallet" title="My tickets" actions={<Welcome />} />
      <EmptyState
        icon="ticket"
        title="No tickets yet"
        body="Booking opens in phase 4. Your QR tickets will live here."
        action={<Button onClick={() => navigate('/events')}>Find an event</Button>}
      />
    </Container>
  )
}

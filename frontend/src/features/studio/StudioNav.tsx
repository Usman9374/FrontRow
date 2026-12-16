import { NavLink } from 'react-router'
import { Icon, type IconName } from '@/components/Icon'
import { useSession } from '@/features/auth/session'
import { cn } from '@/lib/cn'

const LINKS: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: '/studio', label: 'Dashboard', icon: 'chart', end: true },
  { to: '/studio/events', label: 'My events', icon: 'calendar' },
  { to: '/studio/reports', label: 'Reports', icon: 'trend-up' },
  { to: '/studio/payouts', label: 'Payouts', icon: 'download' },
  { to: '/studio/venues', label: 'Venues', icon: 'stadium' },
  { to: '/studio/profile', label: 'Profile', icon: 'user' },
]

/** The studio's own sub-navigation, shown under each studio page header. */
export function StudioNav() {
  const role = useSession((s) => s.user?.role)
  const links = LINKS.filter((l) => role !== 'ADMIN' || l.to !== '/studio/profile')
  return (
    <nav
      aria-label="Studio"
      className="-mt-2 mb-8 flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1 sm:w-fit"
    >
      {links.map((l) => (
        <NavLink
          key={l.to}
          to={l.to}
          end={l.end}
          className={({ isActive }) =>
            cn(
              'inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm transition-colors',
              isActive ? 'bg-surface-2 text-ink shadow-1' : 'text-ink-dim hover:text-ink',
            )
          }
        >
          <Icon name={l.icon} size={16} />
          {l.label}
        </NavLink>
      ))}
    </nav>
  )
}

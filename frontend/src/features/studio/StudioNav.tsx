import { NavLink } from 'react-router'
import { Icon, type IconName } from '@/components/Icon'
import { cn } from '@/lib/cn'

const LINKS: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: '/studio', label: 'Dashboard', icon: 'chart', end: true },
  { to: '/studio/events', label: 'My events', icon: 'calendar' },
  { to: '/studio/reports', label: 'Reports', icon: 'trend-up' },
]

/** The studio's own sub-navigation, shown under each studio page header. */
export function StudioNav() {
  return (
    <nav
      aria-label="Studio"
      className="-mt-2 mb-8 flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1 sm:w-fit"
    >
      {LINKS.map((l) => (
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

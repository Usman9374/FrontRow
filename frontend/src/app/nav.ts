import type { Role } from '@/api/schemas'
import type { IconName } from '@/components/Icon'

export interface NavItem {
  to: string
  label: string
  icon: IconName
}

const discover: NavItem = { to: '/events', label: 'Discover', icon: 'compass' }

/** The nav changes per role. Guests (null) only see public pages. */
export const NAV: Record<Role | 'GUEST', NavItem[]> = {
  GUEST: [{ to: '/', label: 'Home', icon: 'home' }, discover],
  CUSTOMER: [
    discover,
    { to: '/me/tickets', label: 'My tickets', icon: 'ticket' },
    { to: '/me/favourites', label: 'Saved', icon: 'heart' },
  ],
  ORGANIZER: [
    { to: '/studio', label: 'Studio', icon: 'chart' },
    { to: '/studio/events', label: 'My events', icon: 'calendar' },
    { to: '/studio/reports', label: 'Reports', icon: 'trend-up' },
    discover,
  ],
  STAFF: [{ to: '/gate', label: 'Gate', icon: 'scan' }, discover],
  ADMIN: [
    { to: '/admin', label: 'Admin', icon: 'shield' },
    { to: '/studio', label: 'Studio', icon: 'chart' },
    { to: '/gate', label: 'Gate', icon: 'scan' },
    discover,
  ],
}

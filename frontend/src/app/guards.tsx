import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import type { Role } from '@/api/schemas'
import { useSession } from '@/features/auth/session'
import { ForbiddenPage } from '@/pages/errors/ForbiddenPage'

/**
 * Signed out → /login?next=…  |  wrong role → styled 403 (the course's "restricted action" test).
 */
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const user = useSession((s) => s.user)
  const location = useLocation()
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?next=${next}`} replace />
  }
  if (!roles.includes(user.role)) return <ForbiddenPage required={roles} />
  return <>{children}</>
}

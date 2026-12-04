import { useIsPresent } from 'motion/react'
import { useState, type ReactNode } from 'react'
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
  // Only someone who *arrives* signed out is sent to /login. If the user signs out while this
  // page is open, whoever signed them out decides where to go (home after "Sign out", /login
  // after a 401); redirecting here too would race that navigation. Same for a page that is
  // animating out.
  const [arrivedSignedIn] = useState(() => user !== null)
  const present = useIsPresent()
  if (!user && (arrivedSignedIn || !present)) return null
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?next=${next}`} replace />
  }
  if (!roles.includes(user.role)) return <ForbiddenPage required={roles} />
  return <>{children}</>
}

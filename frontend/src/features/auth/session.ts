import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { authApi } from '@/api/auth'
import { ApiError, setTokenGetter } from '@/api/client'
import type { Role, User } from '@/api/schemas'

interface SessionState {
  user: User | null
  token: string | null
  /** True once we've checked a stored token against /auth/me. */
  ready: boolean
  signIn: (user: User, token?: string) => void
  signOut: () => Promise<void>
  bootstrap: () => Promise<void>
}

export const useSession = create<SessionState>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      ready: false,
      signIn: (user, token) => set({ user, token: token ?? null, ready: true }),
      signOut: async () => {
        try {
          await authApi.logout()
        } catch {
          /* signing out locally is enough if the server is unreachable */
        }
        set({ user: null, token: null })
      },
      bootstrap: async () => {
        if (!get().token) {
          set({ ready: true, user: null })
          return
        }
        try {
          const { user } = await authApi.me()
          set({ user, ready: true })
        } catch (e) {
          // Expired/invalid token → signed out. Network errors keep the cached user.
          if (e instanceof ApiError && e.status === 401) set({ user: null, token: null })
          set({ ready: true })
        }
      },
    }),
    { name: 'frontrow.session', partialize: (s) => ({ user: s.user, token: s.token }) },
  ),
)

setTokenGetter(() => useSession.getState().token)

/** Where each role lands after signing in. */
export const ROLE_HOME: Record<Role, string> = {
  CUSTOMER: '/events',
  ORGANIZER: '/studio',
  STAFF: '/gate',
  ADMIN: '/admin',
}

export const ROLE_LABEL: Record<Role, string> = {
  CUSTOMER: 'Customer',
  ORGANIZER: 'Organizer',
  STAFF: 'Gate staff',
  ADMIN: 'Admin',
}

import type { ComponentType } from 'react'
import { createBrowserRouter } from 'react-router'
import type { Role } from '@/api/schemas'
import { RouteError } from '@/pages/errors/RouteError'
import { LoginPage, RegisterPage } from '@/pages/auth/AuthPages'
import { UiKitPage } from '@/pages/dev/UiKitPage'
import { DiscoverPage } from '@/pages/discover/DiscoverPage'
import { NotFoundPage } from '@/pages/errors/ForbiddenPage'
import { LandingPage } from '@/pages/landing/LandingPage'
import { EventPage } from '@/pages/event/EventPage'
import { FavouritesPage } from '@/pages/favourites/FavouritesPage'
import { RequireRole } from './guards'
import { RootLayout } from './RootLayout'

/** A lazily loaded page behind a role guard. */
function guarded<M>(roles: Role[], load: () => Promise<M>, pick: (m: M) => ComponentType) {
  return () =>
    load().then((m) => {
      const Page = pick(m)
      return {
        Component: () => (
          <RequireRole roles={roles}>
            <Page />
          </RequireRole>
        ),
      }
    })
}

const STUDIO: Role[] = ['ORGANIZER', 'ADMIN']
const studioRoutes = [
  {
    path: '/studio',
    lazy: guarded(
      STUDIO,
      () => import('@/pages/studio/StudioDashboard'),
      (m) => m.StudioDashboard,
    ),
  },
  {
    path: '/studio/reports',
    lazy: guarded(
      STUDIO,
      () => import('@/pages/studio/ReportsPage'),
      (m) => m.ReportsPage,
    ),
  },
  {
    path: '/studio/events',
    lazy: guarded(
      STUDIO,
      () => import('@/pages/studio/StudioEventsPage'),
      (m) => m.StudioEventsPage,
    ),
  },
  {
    path: '/studio/events/new',
    lazy: guarded(
      STUDIO,
      () => import('@/pages/studio/EventFormPage'),
      (m) => m.EventFormPage,
    ),
  },
  {
    path: '/studio/events/:id/edit',
    lazy: guarded(
      STUDIO,
      () => import('@/pages/studio/EventFormPage'),
      (m) => m.EventFormPage,
    ),
  },
  {
    path: '/studio/events/:id',
    lazy: guarded(
      STUDIO,
      () => import('@/pages/studio/EventManagePage'),
      (m) => m.EventManagePage,
    ),
  },
  {
    path: '/studio/onboarding',
    lazy: guarded(
      ['ORGANIZER'],
      () => import('@/pages/studio/OrganizerPages'),
      (m) => m.OnboardingPage,
    ),
  },
  {
    path: '/studio/profile',
    lazy: guarded(
      ['ORGANIZER'],
      () => import('@/pages/studio/OrganizerPages'),
      (m) => m.OrganizerProfilePage,
    ),
  },
  {
    path: '/studio/venues',
    lazy: guarded(
      STUDIO,
      () => import('@/pages/studio/OrganizerPages'),
      (m) => m.StudioVenuesPage,
    ),
  },
  {
    path: '/studio/payouts',
    lazy: guarded(
      STUDIO,
      () => import('@/pages/studio/OrganizerPages'),
      (m) => m.PayoutsPage,
    ),
  },
  {
    path: '/studio/events/:id/bookings',
    lazy: guarded(
      STUDIO,
      () => import('@/pages/studio/EventBookingsPage'),
      (m) => m.EventBookingsPage,
    ),
  },
]

const GATE: Role[] = ['STAFF', 'ADMIN']
const gate = guarded(
  GATE,
  () => import('@/pages/gate/GatePage'),
  (m) => m.GatePage,
)
const gateRoutes = [
  { path: '/gate', lazy: gate },
  { path: '/gate/:eventId', lazy: gate },
]

const admin = guarded(
  ['ADMIN'],
  () => import('@/pages/admin/AdminPage'),
  (m) => m.AdminPage,
)
const adminRoutes = ['/admin', '/admin/users', '/admin/events', '/admin/audit'].map((path) => ({
  path,
  lazy: admin,
}))

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    // A crash inside a page renders here, inside the layout, so the nav stays usable.
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { path: '/', element: <LandingPage /> },
          { path: '/events', element: <DiscoverPage /> },
          { path: '/events/:id', element: <EventPage /> },
          // The seat map (konva) is loaded only when a map page opens.
          {
            path: '/events/:id/seats',
            lazy: () => import('@/pages/seats/SeatsPage').then((m) => ({ Component: m.SeatsPage })),
          },
          {
            path: '/organizers/:id',
            lazy: () =>
              import('@/pages/studio/OrganizerPages').then((m) => ({
                Component: m.OrganizerPublicPage,
              })),
          },
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
          // Checkout and the wallet (QR codes) load on demand.
          {
            path: '/checkout/:holdId',
            lazy: () =>
              import('@/pages/checkout/CheckoutPage').then((m) => ({
                Component: () => (
                  <RequireRole roles={['CUSTOMER']}>
                    <m.CheckoutPage />
                  </RequireRole>
                ),
              })),
          },
          {
            path: '/me/tickets',
            lazy: () =>
              import('@/pages/tickets/WalletPage').then((m) => ({
                Component: () => (
                  <RequireRole roles={['CUSTOMER']}>
                    <m.WalletPage />
                  </RequireRole>
                ),
              })),
          },
          {
            path: '/me/tickets/:code',
            lazy: () =>
              import('@/pages/tickets/WalletPage').then((m) => ({
                Component: () => (
                  <RequireRole roles={['CUSTOMER']}>
                    <m.TicketDetailPage />
                  </RequireRole>
                ),
              })),
          },
          {
            path: '/me/bookings',
            lazy: () =>
              import('@/pages/bookings/BookingsPage').then((m) => ({
                Component: () => (
                  <RequireRole roles={['CUSTOMER']}>
                    <m.BookingsPage />
                  </RequireRole>
                ),
              })),
          },
          {
            path: '/me/favourites',
            element: (
              <RequireRole roles={['CUSTOMER']}>
                <FavouritesPage />
              </RequireRole>
            ),
          },
          // Studio pages (and recharts) load on demand.
          ...studioRoutes,
          ...gateRoutes,
          ...adminRoutes,
          { path: '/dev/ui', element: <UiKitPage /> },
          {
            path: '/dev/venues',
            lazy: () =>
              import('@/pages/dev/VenuePlaygroundPage').then((m) => ({
                Component: m.VenuePlaygroundPage,
              })),
          },
          {
            path: '/dev/retry-lab',
            lazy: () =>
              import('@/pages/dev/RetryLabPage').then((m) => ({
                Component: () => (
                  <RequireRole roles={['ADMIN']}>
                    <m.RetryLabPage />
                  </RequireRole>
                ),
              })),
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])

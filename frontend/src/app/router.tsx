import { createBrowserRouter } from 'react-router'
import { RouteError } from '@/pages/errors/RouteError'
import { LoginPage, RegisterPage } from '@/pages/auth/AuthPages'
import { UiKitPage } from '@/pages/dev/UiKitPage'
import { DiscoverPage } from '@/pages/discover/DiscoverPage'
import { NotFoundPage } from '@/pages/errors/ForbiddenPage'
import { LandingPage } from '@/pages/landing/LandingPage'
import { EventPage } from '@/pages/event/EventPage'
import { FavouritesPage } from '@/pages/favourites/FavouritesPage'
import { AdminPage, GatePage, StudioPage, TicketsPage } from '@/pages/placeholders/RolePages'
import { RequireRole } from './guards'
import { RootLayout } from './RootLayout'

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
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
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      {
        path: '/me/tickets',
        element: (
          <RequireRole roles={['CUSTOMER']}>
            <TicketsPage />
          </RequireRole>
        ),
      },
      {
        path: '/me/favourites',
        element: (
          <RequireRole roles={['CUSTOMER']}>
            <FavouritesPage />
          </RequireRole>
        ),
      },
      {
        path: '/studio',
        element: (
          <RequireRole roles={['ORGANIZER', 'ADMIN']}>
            <StudioPage />
          </RequireRole>
        ),
      },
      {
        path: '/gate',
        element: (
          <RequireRole roles={['STAFF', 'ADMIN']}>
            <GatePage />
          </RequireRole>
        ),
      },
      {
        path: '/admin',
        element: (
          <RequireRole roles={['ADMIN']}>
            <AdminPage />
          </RequireRole>
        ),
      },
      { path: '/dev/ui', element: <UiKitPage /> },
      {
        path: '/dev/venues',
        lazy: () =>
          import('@/pages/dev/VenuePlaygroundPage').then((m) => ({
            Component: m.VenuePlaygroundPage,
          })),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

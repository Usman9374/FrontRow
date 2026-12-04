import { createBrowserRouter } from 'react-router'
import { RouteError } from '@/pages/errors/RouteError'
import { LoginPage, RegisterPage } from '@/pages/auth/AuthPages'
import { UiKitPage } from '@/pages/dev/UiKitPage'
import { DiscoverPage } from '@/pages/discover/DiscoverPage'
import { NotFoundPage } from '@/pages/errors/ForbiddenPage'
import { LandingPage } from '@/pages/landing/LandingPage'
import {
  AdminPage,
  EventPage,
  GatePage,
  StudioPage,
  TicketsPage,
} from '@/pages/placeholders/RolePages'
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
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

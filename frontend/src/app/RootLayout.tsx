import * as Popover from '@radix-ui/react-popover'
import { AnimatePresence, motion } from 'motion/react'
import { Link, NavLink, ScrollRestoration, useLocation, useNavigate, useOutlet } from 'react-router'
import type { Role } from '@/api/schemas'
import { Button } from '@/components/Button'
import { CommandPalette } from '@/components/CommandPalette'
import { isMac, useCommandPalette } from '@/components/paletteStore'
import { Icon } from '@/components/Icon'
import { toast } from '@/components/toasts'
import { ROLE_LABEL, useSession } from '@/features/auth/session'
import { useSettings } from '@/features/settings/settings'
import { cn } from '@/lib/cn'
import { PageTransition } from '@/motion/primitives'
import { springSoft } from '@/motion/tokens'
import { NAV } from './nav'
import { resetClientState } from './queryClient'

export function Logo({ className }: { className?: string }) {
  return (
    <Link
      to="/"
      className={cn('group flex items-center gap-2.5', className)}
      aria-label="FrontRow home"
    >
      <svg
        viewBox="0 0 64 64"
        className="size-8 transition-transform duration-300 group-hover:rotate-[-8deg]"
      >
        <rect width="64" height="64" rx="16" fill="var(--surface-2)" />
        <path
          d="M12 44a20 20 0 0 1 40 0"
          fill="none"
          stroke="var(--brand)"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d="M21 44a11 11 0 0 1 22 0"
          fill="none"
          stroke="var(--tier-vip)"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <circle cx="32" cy="44" r="4" fill="var(--ink)" />
      </svg>
      <span className="font-display text-xl font-bold tracking-tight">
        Front<span className="text-brand">Row</span>
      </span>
    </Link>
  )
}

function ThemeToggle() {
  const { theme, toggleTheme } = useSettings()
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={theme}
          initial={{ rotate: -90, opacity: 0, scale: 0.6 }}
          animate={{ rotate: 0, opacity: 1, scale: 1 }}
          exit={{ rotate: 90, opacity: 0, scale: 0.6 }}
          transition={{ duration: 0.2 }}
          className="grid place-items-center"
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
        </motion.span>
      </AnimatePresence>
    </Button>
  )
}

function SearchButton() {
  const setOpen = useCommandPalette((s) => s.setOpen)
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="mr-1 hidden h-9 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm text-ink-dim transition-colors hover:border-ink-dim/50 hover:text-ink lg:flex"
        aria-label="Quick search"
      >
        <Icon name="search" size={16} /> Search
        <kbd className="mono ml-4 rounded-md border border-line px-1.5 text-[11px]">
          {isMac() ? '⌘K' : 'Ctrl K'}
        </kbd>
      </button>
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        onClick={() => setOpen(true)}
        aria-label="Quick search"
      >
        <Icon name="search" />
      </Button>
    </>
  )
}

function MotionToggle() {
  const { motionOff, setMotionOff } = useSettings()
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => {
        setMotionOff(!motionOff)
        toast.info(
          motionOff ? 'Motion on' : 'Motion off',
          motionOff ? undefined : 'Animations are now simple fades.',
        )
      }}
      aria-pressed={motionOff}
      aria-label={motionOff ? 'Turn motion on' : 'Turn motion off'}
      title={motionOff ? 'Motion off' : 'Motion on'}
    >
      <Icon name={motionOff ? 'motion-off' : 'motion'} />
    </Button>
  )
}

function UserMenu() {
  const { user, signOut } = useSession()
  const navigate = useNavigate()
  if (!user) {
    return (
      <div className="flex items-center gap-1.5">
        <Button variant="ghost" size="sm" onClick={() => navigate('/login')}>
          Sign in
        </Button>
        <Button size="sm" onClick={() => navigate('/register')} className="max-sm:hidden">
          Get started
        </Button>
      </div>
    )
  }
  const initials = user.fullName
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pr-3 pl-1 transition-colors hover:border-ink-dim/50"
          aria-label="Account menu"
        >
          <span className="grid size-7 place-items-center rounded-full bg-brand text-xs font-semibold text-brand-ink">
            {initials}
          </span>
          <span className="text-sm font-medium max-sm:hidden">{user.fullName.split(' ')[0]}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          className="z-50 w-64 rounded-2xl border border-line bg-surface p-2 shadow-3 data-[state=open]:animate-[pop-in_160ms_var(--ease-out)]"
        >
          <div className="px-3 py-2.5">
            <p className="font-medium">{user.fullName}</p>
            <p className="truncate text-sm text-ink-dim">{user.email}</p>
            <p className="mt-2 inline-flex rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-dim">
              {ROLE_LABEL[user.role]}
            </p>
          </div>
          <div className="my-1 h-px bg-line" />
          {accountLinks(user.role).map((l) => (
            <Popover.Close asChild key={l.to}>
              <Link
                to={l.to}
                className="flex w-full items-center rounded-xl px-3 py-2 text-sm text-ink-dim transition-colors hover:bg-surface-2 hover:text-ink"
              >
                {l.label}
              </Link>
            </Popover.Close>
          ))}
          <div className="my-1 h-px bg-line" />
          <Popover.Close asChild>
            <button
              onClick={async () => {
                // Leave the page first (and wait for it), so a guarded page doesn't bounce to
                // /login on the way out.
                await navigate('/')
                resetClientState()
                await signOut()
                toast.ok('Signed out', 'See you at the next event.')
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-ink-dim transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <Icon name="logout" size={18} /> Sign out
            </button>
          </Popover.Close>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function TopNav() {
  const user = useSession((s) => s.user)
  const items = NAV[user?.role ?? 'GUEST']
  return (
    <header className="glass sticky top-0 z-40 border-b border-line/70">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
        <Logo />
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {items.map((it) => (
            <NavLink
              key={it.to}
              to={it.to}
              end={it.to === '/'}
              className={({ isActive }) =>
                cn(
                  'relative rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive ? 'text-ink' : 'text-ink-dim hover:text-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="nav-pill"
                      className="absolute inset-0 rounded-lg bg-surface-2"
                      transition={springSoft}
                    />
                  )}
                  <span className="relative">{it.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <SearchButton />
          <MotionToggle />
          <ThemeToggle />
          <div className="ml-1.5">
            <UserMenu />
          </div>
        </div>
      </div>
    </header>
  )
}

function BottomBar() {
  const user = useSession((s) => s.user)
  const items = NAV[user?.role ?? 'GUEST']
  return (
    <nav
      aria-label="Main mobile"
      className="glass fixed inset-x-0 bottom-0 z-40 border-t border-line/70 pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="mx-auto flex max-w-md justify-around">
        {items.slice(0, 4).map((it) => (
          <li key={it.to}>
            <NavLink
              to={it.to}
              end={it.to === '/'}
              className={({ isActive }) =>
                cn(
                  'relative flex h-16 w-20 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors',
                  isActive ? 'text-brand' : 'text-ink-dim',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="bottom-pill"
                      className="absolute top-0 h-0.5 w-8 rounded-full bg-brand"
                      transition={springSoft}
                    />
                  )}
                  <Icon name={it.icon} size={22} />
                  {it.label}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'

/** Account links for the user menu and footer: what this role can actually open. */
function accountLinks(role: Role | null): { to: string; label: string }[] {
  switch (role) {
    case null:
      return [
        { to: '/login', label: 'Sign in' },
        { to: '/register', label: 'Create an account' },
      ]
    case 'CUSTOMER':
      return [
        { to: '/me/tickets', label: 'My tickets' },
        { to: '/me/bookings', label: 'Booking history' },
        { to: '/me/favourites', label: 'Saved events' },
      ]
    case 'ORGANIZER':
      return [
        { to: '/studio', label: 'Studio dashboard' },
        { to: '/studio/events', label: 'My events' },
        { to: '/studio/reports', label: 'Reports' },
      ]
    case 'STAFF':
      return [{ to: '/gate', label: 'Gate scanner' }]
    case 'ADMIN':
      return [
        { to: '/admin', label: 'Admin overview' },
        { to: '/admin/events', label: 'Event approvals' },
        { to: '/admin/audit', label: 'Audit log' },
      ]
  }
}

function Footer() {
  const role = useSession((s) => s.user?.role ?? null)
  const behind = [
    ...(USE_MOCKS || role === 'ADMIN'
      ? [
          { to: '/dev/venues', label: 'Venue playground' },
          { to: '/dev/ui', label: 'UI kit' },
        ]
      : []),
    ...(role === 'ADMIN' ? [{ to: '/dev/retry-lab', label: 'Retry Lab' }] : []),
  ]
  const cols = [
    {
      title: 'Explore',
      links: [
        { to: '/events', label: 'All events' },
        { to: '/events?category=cricket', label: 'Cricket' },
        { to: '/events?category=concert', label: 'Concerts' },
        { to: '/events?category=theatre', label: 'Theatre' },
      ],
    },
    { title: 'Your account', links: accountLinks(role) },
    ...(behind.length ? [{ title: 'Behind the scenes', links: behind }] : []),
  ]
  return (
    <footer className="mt-24 border-t border-line/70">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="space-y-3">
          <Logo />
          <p className="max-w-xs text-sm text-ink-dim">
            Pick your exact seat on a live venue map, hold it for ten minutes, walk in with a QR
            ticket.
          </p>
          <p className="mono text-xs text-ink-dim">IT433 semester project</p>
        </div>
        {cols.map((c) => (
          <div key={c.title}>
            <p className="mono mb-3 text-xs tracking-[0.18em] text-ink-dim uppercase">{c.title}</p>
            <ul className="space-y-2 text-sm">
              {c.links.map((l) => (
                <li key={l.to}>
                  <Link to={l.to} className="text-ink-dim transition-colors hover:text-ink">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </footer>
  )
}

export function RootLayout() {
  const location = useLocation()
  const outlet = useOutlet()
  return (
    <div className="flex min-h-dvh flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-brand-ink"
      >
        Skip to content
      </a>
      <TopNav />
      <main id="main" className="relative flex-1">
        {/* popLayout: the next page mounts while the old one leaves, so shared elements
            (the event poster) can morph from the card into the page header. */}
        <AnimatePresence mode="popLayout" initial={false}>
          <PageTransition key={location.pathname}>{outlet}</PageTransition>
        </AnimatePresence>
      </main>
      <Footer />
      <BottomBar />
      <CommandPalette />
      {/* New page → top; back → where you were. Keyed by path so filter changes
          (search params) don't jump the list back to the top. */}
      <ScrollRestoration getKey={(loc) => loc.pathname} />
    </div>
  )
}

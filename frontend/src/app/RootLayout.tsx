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
import { Bubble } from '@/ui/Bubble'
import { BrandMark, HALFTONE, Wordmark } from '@/ui/Brand'
import { useScrolled } from '@/ui/headless'
import { NAV } from './nav'
import { resetClientState } from './queryClient'

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <Link
      to="/"
      className={cn('group flex items-center gap-2', className)}
      aria-label="frontrow home"
    >
      <BrandMark className="transition-transform duration-300 group-hover:rotate-[-8deg]" />
      <span
        className={cn(
          'overflow-hidden transition-[max-width,opacity] duration-300',
          compact ? 'max-w-0 opacity-0 sm:max-w-32 sm:opacity-100' : 'max-w-32',
        )}
      >
        <Wordmark className="h-[19px]" />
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
        className="hidden h-10 items-center gap-2 rounded-full bg-surface-2 pr-2 pl-3.5 text-sm text-ink-dim transition-colors hover:text-ink lg:flex"
        aria-label="Quick search"
      >
        <Icon name="search" size={16} /> Search
        <kbd className="mono ml-6 rounded-full bg-surface px-2 py-0.5 text-[11px] shadow-1">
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
      <div className="flex items-center gap-1">
        <Button variant="ghost" onClick={() => navigate('/login')} className="h-10 px-4">
          Sign in
        </Button>
        <Button onClick={() => navigate('/register')} className="h-10 px-4 max-sm:hidden">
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
          className="ml-0.5 flex h-10 items-center gap-2 rounded-full bg-surface-2 pr-3.5 pl-1 transition-colors hover:bg-surface-3"
          aria-label="Account menu"
        >
          <span className="grid size-8 place-items-center rounded-full bg-deep text-xs font-semibold text-deep-ink">
            {initials}
          </span>
          <span className="text-sm font-medium max-sm:hidden">{user.fullName.split(' ')[0]}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={14}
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

/**
 * No header bar: the logo floats on its own, with two solid bubbles (nav, actions). They tighten
 * once you scroll. On phones the nav moves into one floating pill at the bottom.
 */
function BubbleNav() {
  const user = useSession((s) => s.user)
  const items = NAV[user?.role ?? 'GUEST']
  const scrolled = useScrolled(24)
  return (
    <div
      className={cn(
        'pointer-events-none fixed inset-x-0 top-0 z-40 transition-[padding] duration-300',
        scrolled ? 'pt-2.5' : 'pt-4',
      )}
    >
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 sm:px-6">
        <div className="pointer-events-auto flex h-12 items-center">
          <Logo compact={scrolled} />
        </div>
        <Bubble asChild className="pointer-events-auto h-12 p-1 max-md:hidden">
          <nav aria-label="Main" className="mx-auto">
            {items.map((it) => (
              <NavLink
                key={it.to}
                to={it.to}
                end={it.to === '/' || it.to === '/studio' || it.to === '/admin'}
                className={({ isActive }) =>
                  cn(
                    'relative flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors',
                    isActive ? 'text-deep-ink' : 'text-ink-dim hover:text-ink',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="nav-pill"
                        className="absolute inset-0 rounded-full bg-deep"
                        transition={springSoft}
                      />
                    )}
                    <Icon name={it.icon} size={16} className="relative" />
                    <span className="relative">{it.label}</span>
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </Bubble>
        <Bubble className="pointer-events-auto ml-auto h-12 gap-0.5 p-1 md:ml-0">
          <SearchButton />
          <MotionToggle />
          <ThemeToggle />
          <UserMenu />
        </Bubble>
      </div>
    </div>
  )
}

function BottomBar() {
  const user = useSession((s) => s.user)
  const items = NAV[user?.role ?? 'GUEST']
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden">
      <Bubble asChild className="pointer-events-auto h-14 gap-1 p-1.5">
        <nav aria-label="Main mobile">
          {items.slice(0, 4).map((it) => (
            <NavLink
              key={it.to}
              to={it.to}
              end={it.to === '/' || it.to === '/studio' || it.to === '/admin'}
              aria-label={it.label}
              className={({ isActive }) =>
                cn(
                  'relative flex h-11 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-medium transition-colors',
                  isActive ? 'text-deep-ink' : 'text-ink-dim',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="bottom-pill"
                      className="absolute inset-0 rounded-full bg-deep"
                      transition={springSoft}
                    />
                  )}
                  <Icon name={it.icon} size={19} className="relative" />
                  {isActive && <span className="relative">{it.label}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </Bubble>
    </div>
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
        { to: '/events?category=concert', label: 'Concerts' },
        { to: '/events?category=cricket', label: 'Cricket' },
        { to: '/events?category=nightlife', label: 'Nightlife' },
        { to: '/events?category=theatre', label: 'Theatre' },
        { to: '/events?category=food', label: 'Food & drink' },
      ],
    },
    { title: 'Your account', links: accountLinks(role) },
    ...(behind.length ? [{ title: 'Behind the scenes', links: behind }] : []),
  ]
  return (
    <footer className="mt-16 px-4 pb-6 sm:px-6">
      <div className="mx-auto max-w-7xl overflow-hidden rounded-[var(--radius-panel)] bg-[#0a0a0a] text-[#f4efe6]">
        {/* Brand banner: the halftone from the logo artwork, with the wordmark on it. */}
        <div className="relative h-40 sm:h-56">
          <img
            src={HALFTONE}
            alt=""
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover opacity-90"
          />
          <div className="absolute inset-0 bg-[linear-gradient(to_bottom,transparent_30%,#0a0a0a)]" />
          <div className="absolute inset-x-8 bottom-4 flex items-end justify-between gap-4 sm:inset-x-10">
            <Wordmark className="h-10 sm:h-16" />
            <p className="pb-1 text-sm opacity-70 max-sm:hidden">See you in the front row.</p>
          </div>
        </div>
        <div className="grid gap-8 p-8 pt-6 sm:p-10 sm:pt-6 md:grid-cols-3">
          {cols.map((c) => (
            <div key={c.title}>
              <p className="mono mb-3 text-[11px] tracking-[0.16em] uppercase opacity-50">
                {c.title}
              </p>
              <ul className="space-y-2 text-sm">
                {c.links.map((l) => (
                  <li key={l.to}>
                    <Link to={l.to} className="opacity-75 transition-opacity hover:opacity-100">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f4efe6]/10 px-8 py-4 text-xs opacity-50 sm:px-10">
          <span>© 2026 frontrow · IT433 semester project</span>
          <span>Event photos from Unsplash</span>
        </div>
      </div>
    </footer>
  )
}

export function RootLayout() {
  const location = useLocation()
  const outlet = useOutlet()
  return (
    <div className="flex min-h-dvh flex-col pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-brand-ink"
      >
        Skip to content
      </a>
      <BubbleNav />
      <main id="main" className="relative flex-1 pt-[76px]">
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

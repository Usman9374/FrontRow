import { zodResolver } from '@hookform/resolvers/zod'
import { motion, useIsPresent } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { useForm, type FieldValues, type Path, type UseFormSetError } from 'react-hook-form'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { authApi } from '@/api/auth'
import { ApiError } from '@/api/client'
import {
  LoginBody,
  ORGANIZER_TYPE_LABEL,
  OrganizerType,
  RegisterBody,
  type Role,
  type User,
} from '@/api/schemas'
import { Select } from '@/components/Select'
import { cn } from '@/lib/cn'
import { Button } from '@/components/Button'
import { Icon } from '@/components/Icon'
import { Input } from '@/components/Input'
import { toast } from '@/components/toasts'
import { ROLE_HOME, ROLE_LABEL, useSession } from '@/features/auth/session'
import { DEMO_PASSWORD, EASY_PASSWORD } from '@/mocks/demo'
import { photo } from '@/components/categories'
import { Photo } from '@/ui/Photo'
import { Reveal, Stagger, StaggerItem } from '@/motion/primitives'
import { Logo } from '@/app/RootLayout'
import { Wordmark } from '@/ui/Brand'

const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'

/** Server field errors go inline; everything else becomes a toast. */
function handleServerError<T extends FieldValues>(
  e: unknown,
  setError: UseFormSetError<T>,
  fields: string[],
) {
  if (e instanceof ApiError && e.field && fields.includes(e.field)) {
    setError(e.field as Path<T>, { type: 'server', message: e.message }, { shouldFocus: true })
    return
  }
  const message = e instanceof Error ? e.message : 'Please try again.'
  toast.err("Couldn't complete that", message)
}

/** Where to go after signing in: a safe same-site `?next=` path, else the role's home. */
function useNextPath() {
  const [params] = useSearchParams()
  return (role: Role) => {
    const next = params.get('next')
    const safe = next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')
    return safe ? next : ROLE_HOME[role]
  }
}

function useAfterAuth() {
  const navigate = useNavigate()
  const nextPath = useNextPath()
  const signIn = useSession((s) => s.signIn)
  return (user: User, token: string | undefined, verb: string, to?: string) => {
    // Move first: once signed in, the auth page redirects to the role's home on its own.
    if (to) navigate(to, { replace: true })
    signIn(user, token)
    toast.ok(
      `${verb}, ${user.fullName.split(' ')[0]}`,
      user.orgName
        ? `Signed in as ${user.orgName}.`
        : `Signed in as ${ROLE_LABEL[user.role].toLowerCase()}.`,
    )
    if (!to) navigate(nextPath(user.role), { replace: true })
  }
}

function AuthShell({
  title,
  subtitle,
  children,
  aside,
}: {
  title: string
  subtitle: ReactNode
  children: ReactNode
  aside?: ReactNode
}) {
  const user = useSession((s) => s.user)
  const nextPath = useNextPath()
  const { pathname } = useLocation()
  // Signed in already: leave the auth page. Only while the URL is still this page: during
  // the exit animation this component renders under the next URL, where it must not redirect.
  const onAuthPage = pathname === '/login' || pathname === '/register'
  const present = useIsPresent()
  if (user && onAuthPage && present) return <Navigate to={nextPath(user.role)} replace />
  return (
    <div className="mx-auto grid max-w-7xl gap-4 px-4 pb-6 sm:px-6 lg:min-h-[calc(100dvh-6rem)] lg:grid-cols-[1fr_480px]">
      <Reveal className="relative hidden overflow-hidden rounded-[var(--radius-panel)] shadow-2 lg:block">
        <Photo src={photo('hero-crowd')} className="absolute inset-0" eager />
        <div className="absolute inset-0 bg-[linear-gradient(to_top,rgb(22_42_44/0.9),rgb(22_42_44/0.2)_60%,transparent)]" />
        <div className="absolute inset-x-0 bottom-0 p-10 text-[#f4efe6]">
          <Wordmark className="mb-6 h-9" />
          <h1 className="display max-w-lg text-6xl text-balance">Best seat in the house.</h1>
          {aside}
        </div>
      </Reveal>
      <Reveal
        delay={0.05}
        y={24}
        className="self-start rounded-[var(--radius-panel)] border border-line bg-surface p-6 shadow-2 sm:p-8"
      >
        <Logo className="mb-8 lg:hidden" />
        <h2 className="text-3xl font-bold">{title}</h2>
        <p className="mt-2 text-sm text-ink-dim">{subtitle}</p>
        <div className="mt-8">{children}</div>
      </Reveal>
    </div>
  )
}

function PasswordInput(props: React.ComponentProps<typeof Input>) {
  const [show, setShow] = useState(false)
  return (
    <Input
      {...props}
      type={show ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="text-ink-dim transition-colors hover:text-ink"
          aria-label={show ? 'Hide password' : 'Show password'}
        >
          <Icon name={show ? 'eye-off' : 'eye'} size={18} />
        </button>
      }
    />
  )
}

const DEMO: { role: Role; name: string; email: string; password: string }[] = [
  { role: 'CUSTOMER', name: 'Muhammad Usman', email: 'usman@gmail.com', password: EASY_PASSWORD },
  {
    role: 'ORGANIZER',
    name: 'Zara Hussain',
    email: 'organizer@gmail.com',
    password: EASY_PASSWORD,
  },
  {
    role: 'ORGANIZER',
    name: 'Danish Mirza',
    email: 'venue@gmail.com',
    password: EASY_PASSWORD,
  },
  { role: 'STAFF', name: 'Ahmed Siddiqui', email: 'staff@gmail.com', password: EASY_PASSWORD },
  { role: 'ADMIN', name: 'Fatima Noor', email: 'admin@gmail.com', password: EASY_PASSWORD },
  {
    role: 'CUSTOMER',
    name: 'Ayesha Khan',
    email: 'customer@frontrow.test',
    password: DEMO_PASSWORD,
  },
  {
    role: 'ORGANIZER',
    name: 'Bilal Ahmed',
    email: 'organizer@frontrow.test',
    password: DEMO_PASSWORD,
  },
]

export function LoginPage() {
  const after = useAfterAuth()
  const [demoLoading, setDemoLoading] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginBody>({
    resolver: zodResolver(LoginBody),
    defaultValues: { email: '', password: '' },
  })

  const submit = async (data: LoginBody) => {
    try {
      const res = await authApi.login(data)
      after(res.user, res.token, 'Welcome back')
    } catch (e) {
      handleServerError(e, setError, ['email', 'password'])
    }
  }

  const demo = async (email: string, password: string) => {
    setValue('email', email)
    setValue('password', password)
    setDemoLoading(email)
    await submit({ email, password })
    setDemoLoading(null)
  }

  return (
    <AuthShell
      title="Sign in"
      subtitle={
        <>
          New here?{' '}
          <Link to="/register" className="font-medium text-brand hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit(submit)} noValidate className="flex flex-col gap-4">
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordInput
          label="Password"
          autoComplete="current-password"
          placeholder="••••••••"
          error={errors.password?.message}
          {...register('password')}
        />
        <Button
          type="submit"
          size="lg"
          loading={isSubmitting && !demoLoading}
          className="mt-2 w-full"
        >
          Sign in
        </Button>
      </form>

      {USE_MOCKS && (
        <div className="mt-8">
          <div className="flex items-center gap-3 text-xs text-ink-dim">
            <span className="h-px flex-1 bg-line" />
            Demo accounts
            <span className="h-px flex-1 bg-line" />
          </div>
          <Stagger className="mt-4 grid gap-1.5">
            {DEMO.map((d, i) => (
              <StaggerItem key={d.email} index={i}>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  disabled={!!demoLoading}
                  onClick={() => demo(d.email, d.password)}
                  className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface-2 px-3 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-surface-3 disabled:opacity-60"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-deep text-xs font-semibold text-deep-ink">
                    {d.name
                      .split(' ')
                      .map((p) => p[0])
                      .join('')}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {demoLoading === d.email ? 'Signing in…' : d.name}
                    </span>
                    <span className="block truncate text-xs text-ink-dim">
                      {d.email} · {d.password}
                    </span>
                  </span>
                  <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-ink-dim">
                    {ROLE_LABEL[d.role]}
                  </span>
                </motion.button>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      )}
    </AuthShell>
  )
}

const ACCOUNT_KINDS = [
  {
    value: 'CUSTOMER',
    title: 'Buy tickets',
    body: 'Find events, pick your seats and keep your tickets in one wallet.',
    icon: 'ticket',
  },
  {
    value: 'ORGANIZER',
    title: 'Host events',
    body: 'List matches, concerts, plays or workshops, sell tickets and manage bookings.',
    icon: 'stadium',
  },
] as const

export function RegisterPage() {
  const after = useAfterAuth()
  const [params] = useSearchParams()
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<RegisterBody>({
    resolver: zodResolver(RegisterBody),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      accountType: params.get('as') === 'host' ? 'ORGANIZER' : 'CUSTOMER',
      organizer: {
        orgName: '',
        orgType: 'PROMOTER',
        phone: '',
        city: '',
        website: '',
        bio: '',
        ownsVenue: false,
      },
    },
  })
  const kind = watch('accountType') ?? 'CUSTOMER'
  const host = kind === 'ORGANIZER'
  const orgType = watch('organizer.orgType')
  const oe = errors.organizer

  const submit = async (data: RegisterBody) => {
    try {
      const body = host ? data : { ...data, organizer: undefined }
      const res = await authApi.register(body)
      after(res.user, res.token, 'Welcome', host ? '/studio/onboarding' : undefined)
    } catch (e) {
      handleServerError(e, setError, [
        'fullName',
        'email',
        'password',
        'organizer.orgName',
        'organizer.phone',
        'organizer.city',
        'organizer.website',
        'organizer.bio',
      ])
    }
  }

  return (
    <AuthShell
      title={host ? 'Start hosting' : 'Create your account'}
      subtitle={
        <>
          Already have one?{' '}
          <Link to="/login" className="font-medium text-brand hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit(submit)} noValidate className="flex flex-col gap-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">I want to…</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {ACCOUNT_KINDS.map((k) => (
              <button
                key={k.value}
                type="button"
                aria-pressed={kind === k.value}
                onClick={() => setValue('accountType', k.value)}
                className={cn(
                  'flex flex-col items-start gap-1.5 rounded-2xl border p-3.5 text-left transition-colors',
                  kind === k.value
                    ? 'border-brand bg-brand/8 shadow-[0_0_0_3px_var(--brand-glow)]'
                    : 'border-line bg-surface-2 hover:border-line-strong',
                )}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <Icon name={k.icon} size={18} className={kind === k.value ? 'text-brand' : ''} />
                  {k.title}
                </span>
                <span className="text-xs text-ink-dim">{k.body}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <Input
          label="Full name"
          autoComplete="name"
          placeholder="Ayesha Khan"
          error={errors.fullName?.message}
          {...register('fullName')}
        />
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordInput
          label="Password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          hint="8+ characters, including a number."
          error={errors.password?.message}
          {...register('password')}
        />

        {host && (
          <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface-2 p-4">
            <p className="text-sm font-semibold">About your organization</p>
            <Input
              label="Organization or brand name"
              placeholder="Two Rivers Sports League"
              hint="Shown on your event pages as “Hosted by…”."
              error={oe?.orgName?.message}
              {...register('organizer.orgName')}
            />
            <Select
              label="What kind of host are you?"
              value={orgType}
              onValueChange={(v) => setValue('organizer.orgType', OrganizerType.parse(v))}
              options={OrganizerType.options.map((o) => ({
                value: o,
                label: ORGANIZER_TYPE_LABEL[o],
              }))}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Phone"
                inputMode="tel"
                placeholder="03001234567"
                error={oe?.phone?.message}
                {...register('organizer.phone')}
              />
              <Input
                label="City"
                placeholder="Lahore"
                error={oe?.city?.message}
                {...register('organizer.city')}
              />
            </div>
            <Input
              label="Website or Instagram (optional)"
              placeholder="example.com or @handle"
              error={oe?.website?.message}
              {...register('organizer.website')}
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="org-bio" className="text-sm font-medium">
                Short bio (optional)
              </label>
              <textarea
                id="org-bio"
                rows={3}
                placeholder="What kind of events do you run?"
                className="rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-sm outline-none placeholder:text-ink-dim/70 focus:border-brand"
                {...register('organizer.bio')}
              />
              {oe?.bio?.message && <p className="text-sm text-err">{oe.bio.message}</p>}
            </div>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--brand)]"
                {...register('organizer.ownsVenue')}
              />
              <span>
                <span className="font-medium">I own or run a venue</span>
                <span className="block text-xs text-ink-dim">
                  A stadium, arena, hall, theatre or ground. You can build its seat map in the
                  studio and reuse it for every event.
                </span>
              </span>
            </label>
          </div>
        )}

        <Button type="submit" size="lg" loading={isSubmitting} className="mt-2 w-full">
          {host ? 'Create host account' : 'Create account'}
        </Button>
        <p className="text-center text-xs text-ink-dim">
          {host
            ? 'Your account works right away. Each event is checked by an admin before it goes on sale.'
            : 'Want to sell tickets instead? Pick “Host events” above.'}
        </p>
      </form>
    </AuthShell>
  )
}

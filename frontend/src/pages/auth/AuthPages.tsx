import { zodResolver } from '@hookform/resolvers/zod'
import { motion, useIsPresent } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { useForm, type FieldValues, type Path, type UseFormSetError } from 'react-hook-form'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { authApi } from '@/api/auth'
import { ApiError } from '@/api/client'
import { LoginBody, RegisterBody, type Role, type User } from '@/api/schemas'
import { Button } from '@/components/Button'
import { Icon } from '@/components/Icon'
import { Input } from '@/components/Input'
import { toast } from '@/components/toasts'
import { ROLE_HOME, ROLE_LABEL, useSession } from '@/features/auth/session'
import { DEMO_PASSWORD } from '@/mocks/demo'
import { Reveal, Stagger, StaggerItem } from '@/motion/primitives'
import { Logo } from '@/app/RootLayout'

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
  return (user: User, token: string | undefined, verb: string) => {
    signIn(user, token)
    toast.ok(
      `${verb}, ${user.fullName.split(' ')[0]}`,
      `Signed in as ${ROLE_LABEL[user.role].toLowerCase()}.`,
    )
    navigate(nextPath(user.role), { replace: true })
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
    <div className="mx-auto grid min-h-[calc(100dvh-4rem)] max-w-6xl items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_440px]">
      <Reveal className="hidden lg:block">
        <p className="mono mb-4 text-xs tracking-[0.2em] text-brand uppercase">FrontRow</p>
        <h1 className="text-6xl leading-[0.95] font-bold text-balance">
          The best seat in the house is <span className="text-brand">one click</span> away.
        </h1>
        <p className="mt-6 max-w-md text-ink-dim">
          Customers book, organizers run events, staff scan at the gate and admins keep an eye on
          everything. One account, the right tools for your role.
        </p>
        {aside}
      </Reveal>
      <Reveal
        delay={0.05}
        y={24}
        className="rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-3 sm:p-8"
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

const DEMO: { role: Role; email: string; icon: 'ticket' | 'chart' | 'scan' | 'shield' }[] = [
  { role: 'CUSTOMER', email: 'customer@frontrow.test', icon: 'ticket' },
  { role: 'ORGANIZER', email: 'organizer@frontrow.test', icon: 'chart' },
  { role: 'STAFF', email: 'staff@frontrow.test', icon: 'scan' },
  { role: 'ADMIN', email: 'admin@frontrow.test', icon: 'shield' },
]

export function LoginPage() {
  const after = useAfterAuth()
  const [demoLoading, setDemoLoading] = useState<Role | null>(null)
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

  const demo = async (role: Role, email: string) => {
    setValue('email', email)
    setValue('password', DEMO_PASSWORD)
    setDemoLoading(role)
    await submit({ email, password: DEMO_PASSWORD })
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
          <Stagger className="mt-4 grid grid-cols-2 gap-2">
            {DEMO.map((d, i) => (
              <StaggerItem key={d.role} index={i}>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  disabled={!!demoLoading}
                  onClick={() => demo(d.role, d.email)}
                  className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-surface-2/50 px-3 py-2.5 text-left text-sm transition-colors hover:border-brand/50 hover:bg-surface-2 disabled:opacity-60"
                >
                  <Icon name={d.icon} size={18} className="shrink-0 text-brand" />
                  <span className="font-medium">
                    {demoLoading === d.role ? 'Signing in…' : ROLE_LABEL[d.role]}
                  </span>
                </motion.button>
              </StaggerItem>
            ))}
          </Stagger>
          <p className="mt-3 text-center text-xs text-ink-dim">
            Password for all: <span className="mono text-ink">{DEMO_PASSWORD}</span> · type{' '}
            <span className="mono text-ink">servererror</span> to simulate a 500
          </p>
        </div>
      )}
    </AuthShell>
  )
}

export function RegisterPage() {
  const after = useAfterAuth()
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterBody>({
    resolver: zodResolver(RegisterBody),
    defaultValues: { fullName: '', email: '', password: '' },
  })

  const submit = async (data: RegisterBody) => {
    try {
      const res = await authApi.register(data)
      after(res.user, res.token, 'Welcome')
    } catch (e) {
      handleServerError(e, setError, ['fullName', 'email', 'password'])
    }
  }

  return (
    <AuthShell
      title="Create your account"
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
        <Button type="submit" size="lg" loading={isSubmitting} className="mt-2 w-full">
          Create account
        </Button>
        <p className="text-center text-xs text-ink-dim">
          New accounts are customers. Organizer access is granted by an admin.
        </p>
      </form>
    </AuthShell>
  )
}

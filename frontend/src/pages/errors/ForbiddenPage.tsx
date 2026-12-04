import { motion } from 'motion/react'
import { useNavigate } from 'react-router'
import type { Role } from '@/api/schemas'
import { Button } from '@/components/Button'
import { Icon } from '@/components/Icon'
import { ROLE_HOME, ROLE_LABEL, useSession } from '@/features/auth/session'
import { springPop } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'

export function ErrorScreen({
  code,
  title,
  body,
  icon,
  tone,
  actions,
}: {
  code: string
  title: string
  body: React.ReactNode
  icon: 'lock' | 'compass'
  tone: 'err' | 'brand'
  actions: React.ReactNode
}) {
  const reduced = useReducedMotion()
  const color = tone === 'err' ? 'var(--err)' : 'var(--brand)'
  return (
    <div className="mx-auto flex min-h-[70dvh] max-w-xl flex-col items-center justify-center px-6 py-16 text-center">
      <motion.div
        initial={{ scale: reduced ? 1 : 0.6, opacity: 0, rotate: reduced ? 0 : -12 }}
        animate={{ scale: 1, opacity: 1, rotate: 0 }}
        transition={springPop}
        className="grid size-20 place-items-center rounded-3xl"
        style={{
          background: `color-mix(in oklab, ${color} 14%, transparent)`,
          color,
          boxShadow: `0 0 60px -10px ${color}`,
        }}
      >
        <Icon name={icon} size={36} />
      </motion.div>
      <p className="mono mt-8 text-sm tracking-[0.3em]" style={{ color }}>
        {code}
      </p>
      <h1 className="mt-3 text-4xl font-bold sm:text-5xl">{title}</h1>
      <div className="mt-4 text-ink-dim text-balance">{body}</div>
      <div className="mt-8 flex flex-wrap justify-center gap-3">{actions}</div>
    </div>
  )
}

export function ForbiddenPage({ required }: { required: Role[] }) {
  const user = useSession((s) => s.user)
  const navigate = useNavigate()
  return (
    <ErrorScreen
      code="403 · RESTRICTED"
      title="This area is off limits"
      icon="lock"
      tone="err"
      body={
        <>
          This page is for{' '}
          <strong className="text-ink">
            {required.map((r) => ROLE_LABEL[r].toLowerCase()).join(' or ')}
          </strong>{' '}
          accounts. You're signed in as{' '}
          <strong className="text-ink">
            {user ? ROLE_LABEL[user.role].toLowerCase() : 'a guest'}
          </strong>
          .
        </>
      }
      actions={
        <>
          <Button onClick={() => navigate(user ? ROLE_HOME[user.role] : '/')}>Go to my home</Button>
          <Button
            variant="outline"
            onClick={() =>
              // Opened directly (no page to go back to): go home instead.
              window.history.state?.idx > 0
                ? navigate(-1)
                : navigate(user ? ROLE_HOME[user.role] : '/')
            }
          >
            Go back
          </Button>
        </>
      }
    />
  )
}

export function NotFoundPage() {
  const navigate = useNavigate()
  return (
    <ErrorScreen
      code="404 · NOT FOUND"
      title="Wrong gate"
      icon="compass"
      tone="brand"
      body="We couldn't find that page. It may have moved, or the link is mistyped."
      actions={
        <>
          <Button onClick={() => navigate('/')}>Back to home</Button>
          <Button variant="outline" onClick={() => navigate('/events')}>
            Browse events
          </Button>
        </>
      }
    />
  )
}

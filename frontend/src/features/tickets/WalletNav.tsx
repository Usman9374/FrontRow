import { motion } from 'motion/react'
import { NavLink } from 'react-router'
import { cn } from '@/lib/cn'
import { springSoft } from '@/motion/tokens'

/** Tickets | Bookings, the two halves of the customer's wallet. */
export function WalletNav() {
  return (
    <nav aria-label="Wallet" className="inline-flex rounded-xl border border-line bg-surface p-1">
      {[
        { to: '/me/tickets', label: 'Tickets' },
        { to: '/me/bookings', label: 'Bookings' },
      ].map((l) => (
        <NavLink
          key={l.to}
          to={l.to}
          end
          className={({ isActive }) =>
            cn(
              'relative h-8 rounded-lg px-3.5 text-sm leading-8 font-medium transition-colors',
              isActive ? 'text-ink' : 'text-ink-dim hover:text-ink',
            )
          }
        >
          {({ isActive }) => (
            <>
              {isActive && (
                <motion.span
                  layoutId="wallet-nav"
                  className="absolute inset-0 rounded-lg bg-surface-2"
                  transition={springSoft}
                />
              )}
              <span className="relative">{l.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

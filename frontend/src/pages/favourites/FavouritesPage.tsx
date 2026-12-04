// /me/favourites — events the customer saved with the heart.

import { AnimatePresence, motion } from 'motion/react'
import { useNavigate } from 'react-router'
import { useFavourites } from '@/api/favourites'
import { Button } from '@/components/Button'
import { EventCard, EventCardSkeleton } from '@/components/EventCard'
import { Container, PageHeader } from '@/components/PageHeader'
import { EmptyState, ErrorState } from '@/components/States'
import { HeartButton } from '@/features/favourites/HeartButton'
import { springSoft } from '@/motion/tokens'

export function FavouritesPage() {
  const navigate = useNavigate()
  const favs = useFavourites()
  return (
    <Container>
      <PageHeader
        eyebrow="Saved"
        title="Events you saved"
        body="Tap the heart on any event to keep it here."
      />
      {favs.isError ? (
        <ErrorState
          body={(favs.error as Error).message}
          action={<Button onClick={() => favs.refetch()}>Retry</Button>}
        />
      ) : favs.isPending ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <EventCardSkeleton key={i} />
          ))}
        </div>
      ) : favs.data.items.length === 0 ? (
        <EmptyState
          icon="heart"
          title="Nothing saved yet"
          body="Find something you like and tap the heart."
          action={<Button onClick={() => navigate('/events')}>Discover events</Button>}
        />
      ) : (
        <motion.div layout className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <AnimatePresence initial={false}>
            {favs.data.items.map((e) => (
              <motion.div
                key={e.id}
                layout
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={springSoft}
              >
                <EventCard event={e} action={<HeartButton eventId={e.id} />} />
              </motion.div>
            ))}
          </AnimatePresence>
        </motion.div>
      )}
    </Container>
  )
}

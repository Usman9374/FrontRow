import { setupWorker } from 'msw/browser'
import { authHandlers } from './handlers/auth'
import { bookingHandlers } from './handlers/booking'
import { eventHandlers } from './handlers/events'
import { favouriteHandlers } from './handlers/favourites'
import { reviewHandlers } from './handlers/reviews'
import { venueHandlers } from './handlers/venues'

export const worker = setupWorker(
  ...authHandlers,
  ...eventHandlers,
  ...favouriteHandlers,
  ...venueHandlers,
  ...bookingHandlers,
  ...reviewHandlers,
)

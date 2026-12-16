import { setupWorker } from 'msw/browser'
// Applies saved studio events and custom venues before any handler builds a seat map.
import './studio'
import { adminHandlers } from './handlers/admin'
import { authHandlers } from './handlers/auth'
import { bookingHandlers } from './handlers/booking'
import { eventHandlers } from './handlers/events'
import { favouriteHandlers } from './handlers/favourites'
import { gateHandlers } from './handlers/gate'
import { organizerHandlers } from './handlers/organizer'
import { reviewHandlers } from './handlers/reviews'
import { studioHandlers } from './handlers/studio'
import { venueHandlers } from './handlers/venues'

export const worker = setupWorker(
  ...authHandlers,
  ...eventHandlers,
  ...favouriteHandlers,
  ...venueHandlers,
  ...bookingHandlers,
  ...reviewHandlers,
  ...organizerHandlers,
  ...studioHandlers,
  ...gateHandlers,
  ...adminHandlers,
)

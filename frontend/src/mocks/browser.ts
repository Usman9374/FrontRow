import { setupWorker } from 'msw/browser'
import { authHandlers } from './handlers/auth'
import { eventHandlers } from './handlers/events'
import { favouriteHandlers } from './handlers/favourites'
import { venueHandlers } from './handlers/venues'

export const worker = setupWorker(
  ...authHandlers,
  ...eventHandlers,
  ...favouriteHandlers,
  ...venueHandlers,
)

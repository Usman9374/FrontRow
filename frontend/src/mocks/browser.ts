import { setupWorker } from 'msw/browser'
import { authHandlers } from './handlers/auth'
import { eventHandlers } from './handlers/events'

export const worker = setupWorker(...authHandlers, ...eventHandlers)

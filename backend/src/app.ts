import express, { type NextFunction, type Request, type Response } from 'express'
import { env } from './config/env.js'
import { adminRouter } from './routes/admin.js'
import { authRouter } from './routes/auth.js'
import { bookingsRouter } from './routes/bookings.js'
import { eventsRouter } from './routes/events.js'
import { favouritesRouter } from './routes/favourites.js'
import { gateRouter } from './routes/gate.js'
import { holdsRouter } from './routes/holds.js'
import { organizerRouter } from './routes/organizer.js'
import { reviewsRouter } from './routes/reviews.js'
import { studioRouter } from './routes/studio.js'
import { attachOptionalUser } from './utils/auth.js'
import { AppError, mapOracleError, sendError } from './utils/errors.js'

export function createApp() {
  const app = express()

  // CORS (needed when frontend calls backend directly without Vite proxy)
  app.use((req, res, next) => {
    const origin = req.headers.origin
    const allowedOrigins = env.frontendOrigin
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

    if (origin && (allowedOrigins.includes(origin) || allowedOrigins.includes('*'))) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Credentials', 'true')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Accept, Idempotency-Key',
      )
      res.setHeader('Access-Control-Max-Age', '600')
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end()
      return
    }
    next()
  })

  app.use(express.json({ limit: '2mb' }))

  // Handle malformed JSON body cleanly in JSON error envelope
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return sendError(res, 422, 'VALIDATION', 'Invalid JSON request body.', null)
    }
    if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.too.large') {
      return sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 2 MB limit.', null)
    }
    next(err)
  })

  app.use('/api', attachOptionalUser)

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true, service: 'frontrow-backend' })
  })

  app.use('/api', authRouter)
  app.use('/api', eventsRouter)
  app.use('/api', holdsRouter)
  app.use('/api', bookingsRouter)
  app.use('/api', favouritesRouter)
  app.use('/api', reviewsRouter)
  // Before studioRouter: /studio/events/:id/overview etc. must not hit /studio/events/:id.
  app.use('/api', organizerRouter)
  app.use('/api', studioRouter)
  app.use('/api', gateRouter)
  app.use('/api', adminRouter)

  app.use((_req, res) => {
    sendError(res, 404, 'NOT_FOUND', 'Endpoint not found.')
  })

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      return sendError(res, err.status, err.code, err.message, err.field)
    }
    const mapped = mapOracleError(err)
    if (mapped) {
      return sendError(res, mapped.status, mapped.code, mapped.message, mapped.field)
    }
    console.error('[api-error]', err)
    return sendError(res, 500, 'INTERNAL', 'The server hit an unexpected error. Please try again.')
  })

  return app
}

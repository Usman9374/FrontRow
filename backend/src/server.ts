import { createApp } from './app.js'
import { env } from './config/env.js'
import { closeMongo, initMongo } from './db/mongo.js'
import { closeOraclePool, initOraclePool } from './db/oracle.js'

async function start() {
  console.log('Connecting to Oracle...')
  await initOraclePool()
  console.log('Oracle pool ready.')

  console.log('Connecting to MongoDB...')
  await initMongo()
  console.log('MongoDB ready.')

  const app = createApp()
  const server = app.listen(env.port, () => {
    console.log(`FrontRow backend listening on http://localhost:${env.port}/api`)
  })

  const shutdown = async (signal: string) => {
    console.log(`\nReceived ${signal}, shutting down...`)
    server.close(async () => {
      await Promise.allSettled([closeMongo(), closeOraclePool()])
      process.exit(0)
    })
  }

  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

start().catch((err) => {
  console.error('Failed to start server:', err)
  process.exit(1)
})

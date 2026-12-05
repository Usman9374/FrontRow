import { MongoClient, type Collection, type Db } from 'mongodb'
import { env } from '../config/env.js'

export interface ReviewDocument {
  _id?: unknown
  eventId: number
  userId: number
  userName: string
  ticketCode: string
  rating: number
  title: string
  body: string
  tags: string[]
  createdAt: Date
}

let client: MongoClient | null = null
let dbInstance: Db | null = null

export async function initMongo(): Promise<Db> {
  if (dbInstance) return dbInstance
  client = new MongoClient(env.mongoUri)
  await client.connect()
  const dbMatch = /mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/i.exec(env.mongoUri)
  const dbName = dbMatch?.[1]?.trim() || 'frontrow'
  dbInstance = client.db(dbName)
  await ensureReviewIndexes(dbInstance)
  return dbInstance
}

export async function ensureReviewIndexes(db?: Db): Promise<void> {
  const target = db ?? (await initMongo())
  const col = target.collection<ReviewDocument>('reviews')
  await col.createIndex({ eventId: 1, createdAt: -1 }, { name: 'ix_reviews_event_date' })
  await col.createIndex({ eventId: 1, userId: 1 }, { unique: true, name: 'ux_reviews_event_user' })
}

export async function reviewsCollection(): Promise<Collection<ReviewDocument>> {
  const db = await initMongo()
  return db.collection<ReviewDocument>('reviews')
}

export async function closeMongo(): Promise<void> {
  if (client) {
    await client.close()
    client = null
    dbInstance = null
  }
}

import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'
import { env } from '@/lib/config/env'

function createClient() {
  const adapter = new PrismaPg({
    // Read on the first query, not on import, so the build does not need the variable
    get connectionString() {
      return env.DATABASE_URL
    },
    // The adapter sends and reads dates without their offset, so the connection must use UTC
    options: '-c TimeZone=UTC',
  })
  return new PrismaClient({ adapter })
}

const globalForDb = globalThis as typeof globalThis & { db?: PrismaClient }

export const db = globalForDb.db ?? createClient()

// Hot reload runs this file again in development: keep one client and its connections
if (process.env.NODE_ENV !== 'production') globalForDb.db = db

import { Socket } from 'node:net'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'
import { env } from '@/lib/config/env'
import { MAX_SILENCE_MS, MAX_WAIT_MS, SESSION_SETTINGS } from './session-settings'

// Prisma ends a transaction that takes longer. It cannot stop a running query, so PostgreSQL has its own limits
const MAX_TRANSACTION_MS = 10_000

/**
 * Ends a lost connection, with everything that waits for it. `query_timeout` of the driver would not: it gives the connection
 * back in the middle of the old transaction, and the next change would continue in there
 */
function createSocket(): Socket {
  const socket = new Socket()
  return socket.setTimeout(MAX_SILENCE_MS, () => socket.destroy(new Error('The database does not answer')))
}

function createClient() {
  const adapter = new PrismaPg({
    // Read on the first query, not on import, so the build does not need the variable
    get connectionString() {
      return env.DATABASE_URL
    },
    connectionTimeoutMillis: MAX_WAIT_MS,
    stream: createSocket,
    options: Object.entries(SESSION_SETTINGS).map(([name, value]) => `-c ${name}=${value}`).join(' '),
  })
  return new PrismaClient({
    adapter,
    transactionOptions: { maxWait: MAX_WAIT_MS, timeout: MAX_TRANSACTION_MS },
  })
}

const globalForDb = globalThis as typeof globalThis & { db?: PrismaClient }

export const db = globalForDb.db ?? createClient()

// Hot reload runs this file again in development: keep one client and its connections
if (process.env.NODE_ENV !== 'production') globalForDb.db = db

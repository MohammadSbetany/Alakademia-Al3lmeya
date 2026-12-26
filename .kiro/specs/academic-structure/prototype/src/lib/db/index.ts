import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'
import { env } from '@/lib/config/env'

// How long a request waits for a free connection, or for another transaction, before it fails.
// Without a limit, one stuck transaction could use up all connections and stop the whole site.
const MAX_WAIT_MS = 5_000
// Prisma ends a transaction that takes longer. It cannot stop a running query, so PostgreSQL
// has its own limits: for waiting, and for a server that froze in the middle of a transaction.
const MAX_TRANSACTION_MS = 10_000
const MAX_IDLE_IN_TRANSACTION_MS = 15_000

function createClient() {
  const adapter = new PrismaPg({
    // Read on the first query, not on import, so the build does not need the variable
    get connectionString() {
      return env.DATABASE_URL
    },
    connectionTimeoutMillis: MAX_WAIT_MS,
    options: [
      // The adapter sends and reads dates without their offset, so the connection must use UTC
      '-c TimeZone=UTC',
      `-c lock_timeout=${MAX_WAIT_MS}`,
      `-c idle_in_transaction_session_timeout=${MAX_IDLE_IN_TRANSACTION_MS}`,
    ].join(' '),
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

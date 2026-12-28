// How long a request waits for a free connection, or for another transaction, before it fails.
// Without a limit, one stuck transaction could use up all connections and stop the whole site.
export const MAX_WAIT_MS = 5_000

/**
 * The settings of every connection of the site. src/lib/db sends them when it connects, and `npm run db:deploy` also saves
 * them at the app role, because a connection pooler can silently drop what is sent
 */
export const SESSION_SETTINGS = {
  // The adapter sends and reads dates without their offset, so the connection must use UTC
  TimeZone: 'UTC',
  lock_timeout: String(MAX_WAIT_MS),
  // Prisma ends its own transactions, but not when the server froze in the middle of one
  idle_in_transaction_session_timeout: '15000',
  // PostgreSQL would compile the large queries of the grades each time, because it expects far more rows than there are.
  // That takes longer than the queries themselves
  jit: 'off',
} as const
export type SessionSetting = keyof typeof SESSION_SETTINGS

import { parseEnv } from '@/lib/config/env'
import { hideErrorDetails, logUnexpectedError } from '@/lib/security/log-error'

/** In development there is no real data, and the whole error helps */
export function protectLog() {
  if (process.env.NODE_ENV === 'production') hideErrorDetails(console)
}

export function validateEnvOrExit() {
  const result = parseEnv(process.env)
  if (result.success) return

  console.error(result.error)
  // Throwing is not enough: Next.js keeps running and answers with status 500
  process.exit(1)
}

const FIRST_CLEANUP_MS = 5 * 60 * 1000
const CLEANUP_MS = 60 * 60 * 1000

/** Removes old uploads of books every hour. A failure is only logged, and the next run tries again */
export function startCleanup() {
  const later = (ms: number) => void setTimeout(run, ms).unref()
  const run = async () => {
    try {
      const { removeExpiredUploads } = await import('@/lib/books')
      await removeExpiredUploads(new Date())
    } catch (error) {
      logUnexpectedError('The cleanup of book uploads failed:', error)
    }
    later(CLEANUP_MS)
  }
  later(FIRST_CLEANUP_MS)
}

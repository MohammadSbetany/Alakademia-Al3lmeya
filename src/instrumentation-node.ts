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

/** Each one with what the log says when it fails. The imports are late, so a server without a database still starts */
const JOBS: [string, (now: Date) => Promise<unknown>][] = [
  ['The cleanup of import previews failed:', async (now) => (await import('@/lib/question-import')).deleteOldPreviews(now)],
  ['The cleanup of book uploads failed:', async (now) => (await import('@/lib/books')).removeExpiredUploads(now)],
  // Its parts log their own failures. This is only for the time that it saves
  ['The end of the cleanup of login records failed:', async (now) => (await import('@/lib/operations')).cleanLoginRecords(now)],
]

/** Removes old data every hour. A failure is only logged: the other jobs go on, and the next run tries again */
export function startCleanup() {
  const later = (ms: number) => void setTimeout(run, ms).unref()
  const run = async () => {
    for (const [failure, job] of JOBS) {
      try {
        await job(new Date())
      } catch (error) {
        logUnexpectedError(failure, error)
      }
    }
    later(CLEANUP_MS)
  }
  later(FIRST_CLEANUP_MS)
}

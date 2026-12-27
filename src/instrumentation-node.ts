import { parseEnv } from '@/lib/config/env'
import { describeError, hideErrorDetails, logUnexpectedError } from '@/lib/security/log-error'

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

const MAX_CHECK_MS = 10_000
const NEXT_CHECK_MS = 60_000

/**
 * Stops the site when it would save wrong data (security-operations 3.9 and 7.3). A database that does not answer stops
 * nothing: then the check runs again every minute until it answers. On the computer of a developer the site owns the tables,
 * and nothing is checked.
 */
export async function checkDatabaseOrExit() {
  if (process.env.NODE_ENV !== 'production') return
  let failed = false
  const check = async () => {
    try {
      const { checkDatabase } = await import('@/lib/operations')
      const reason = await checkDatabase()
      if (reason) {
        console.error(reason)
        process.exit(1)
      }
      if (failed) console.log('The database answers now, and the check of the start is done')
    } catch (error) {
      if (!failed) console.error(`The database could not be checked. The site tries again every minute: ${describeError(error)}`)
      failed = true
      setTimeout(check, NEXT_CHECK_MS).unref()
    }
  }
  // A database that accepts the connection and then says nothing must not stop the start
  let timer: NodeJS.Timeout | undefined
  await Promise.race([check(), new Promise((resolve) => { timer = setTimeout(resolve, MAX_CHECK_MS) })])
  clearTimeout(timer)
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

const ALARM_CHECK_MS = 5 * 60 * 1000

/** So that the log says when an alarm starts and ends, also when nobody watches the site (security-operations 5.10) */
export function startAlarmChecks() {
  if (process.env.NODE_ENV !== 'production') return
  const later = () => void setTimeout(check, ALARM_CHECK_MS).unref()
  const check = async () => {
    await (await import('@/lib/operations')).currentAlarms() // Never throws
    later()
  }
  later()
}

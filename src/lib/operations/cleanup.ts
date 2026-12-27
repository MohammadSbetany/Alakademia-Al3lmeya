import { db } from '@/lib/db'
import {
  CLEANUP_ROWS, deleteEndedSessions, deleteOldFailures, deleteOldLocks, deleteOldSuccesses, saveSiteTime,
} from '@/lib/db/queries/operations'
import { logUnexpectedError } from '@/lib/security/log-error'

/** 1,000,000 rows for each part. What is left waits for the next hour */
const MAX_ROUNDS = 200

const PARTS = [
  ['failed login attempts', deleteOldFailures],
  ['successful login attempts', deleteOldSuccesses],
  ['login locks', deleteOldLocks],
  ['ended sessions', deleteEndedSessions],
] as const

/**
 * Deletes old login records. A part that fails is only logged and the others go on, but then the time is not saved,
 * so the alarm notices when this happens for too long. The audit log is never touched.
 */
export async function cleanLoginRecords(now: Date): Promise<void> {
  let failed = false
  for (const [name, deletePart] of PARTS) {
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        // One statement, so each round is its own short transaction
        if ((await deletePart(db, now)) < CLEANUP_ROWS) break
      }
    } catch (error) {
      failed = true
      logUnexpectedError(`The cleanup of ${name} failed:`, error)
    }
  }
  if (!failed) await saveSiteTime(db, 'cleanup', now)
}

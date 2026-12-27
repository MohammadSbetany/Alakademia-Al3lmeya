import { recordAuditLog } from '@/lib/audit'
import { env } from '@/lib/config/env'
import { db } from '@/lib/db'
import {
  changeIdNumberHmacs, countOtherConnections, deleteAllLocks, deleteSessionsOfRole, lockLoginTables, readSecretCheck, replaceSecretCheck,
} from '@/lib/db/queries/operations'
import { wrapHmac } from '@/lib/security'
import { secretCheckValue } from './secret-check'

// Only for scripts/add-secret.ts, so index.ts does not export it

type Result = { success: true; accounts: number } | { success: false; error: string }
const refuse = (error: string): Result => ({ success: false, error })

const MAX_MS = 30 * 60 * 1000

/**
 * Puts the last secret of HMAC_SECRET_EXTRA around every saved value of an ID number (design §7.2). All accounts or none.
 * The site must be stopped. A second run changes nothing and says so.
 */
export function addSecret(): Promise<Result> {
  const secret = env.HMAC_SECRET_EXTRA.at(-1)
  if (!secret) {
    return Promise.resolve(refuse('HMAC_SECRET_EXTRA is empty. Write the new secret there first, after a comma when it already has one'))
  }
  return db.$transaction(async (tx) => {
    await lockLoginTables(tx)
    // After the locks: a site that starts from now on waits for them
    if ((await countOtherConnections(tx)) > 0) {
      return refuse('Another connection of the app role is open. Stop the site and every other command, wait a minute, and try again')
    }
    const saved = await readSecretCheck(tx)
    if (saved === null) {
      return refuse('The database has no check value of the secret. Start the site once with the old secrets, stop it, and try again')
    }
    const next = secretCheckValue()
    if (saved === next) return refuse('The database already uses this secret. Start the site')
    // Fits only when all secrets before the last one are the ones of this database
    if (wrapHmac(saved, secret) !== next) {
      return refuse('HMAC_SECRET, or a secret before the last one in HMAC_SECRET_EXTRA, is not the one of this database. Add only one secret at a time')
    }

    const accounts = await changeIdNumberHmacs(tx, (hmac) => wrapHmac(hmac, secret))
    await deleteAllLocks(tx)
    await deleteSessionsOfRole(tx)
    await replaceSecretCheck(tx, next, new Date())
    await recordAuditLog(tx, null, 'login_secret_changed', { accounts }, null)
    return { success: true, accounts }
  }, { timeout: MAX_MS, isolationLevel: 'ReadCommitted' })
}

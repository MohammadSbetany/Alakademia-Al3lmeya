import { db } from '@/lib/db'
import { readSecretCheck } from '@/lib/db/queries/operations'
import { secretCheckValue } from '@/lib/operations/secret-check'

/**
 * Before a command that saves values made with HMAC_SECRET, or needs the settings of this site. The terminal, or a file .env
 * of a developer, can have the secret of another database. Returns the reason to stop. A database that no site has used yet has
 * no value to compare
 */
export async function otherSecret(): Promise<string | null> {
  const saved = await readSecretCheck(db)
  if (saved === null || saved === secretCheckValue()) return null
  return 'HMAC_SECRET or HMAC_SECRET_EXTRA is not the one of this database. Look at the settings of this terminal and of the file .env. Nothing was changed.'
}

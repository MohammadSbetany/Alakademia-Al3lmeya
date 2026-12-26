import { randomInt } from 'node:crypto'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { cancelOpenCodes, createCode, takeTry } from '@/lib/db/queries/activation-codes'
import { lockUser } from '@/lib/db/queries/users'
import { hashPassword, runDummyPasswordCheck, verifyPassword } from './password'

const VALID_MS = 7 * 24 * 60 * 60 * 1000
// The database has the same limit as a constraint
const MAX_TRIES = 5

// An unknown user takes the same steps as a known one
const NO_USER = '00000000-0000-0000-0000-000000000000'

/**
 * Cancels the older codes of the user and returns a new one. It is shown once: only its hash is saved.
 * It locks the user row, so call clearPhoneIdFailures before it, never after it.
 */
export async function issueActivationCode(tx: Prisma.TransactionClient, userId: string): Promise<string> {
  const code = String(randomInt(1_000_000)).padStart(6, '0')
  const codeHash = await hashPassword(code)

  // Two codes at the same moment would not see each other, and both would work
  await lockUser(tx, userId)
  const createdAt = new Date()
  await cancelOpenCodes(tx, userId, createdAt)
  await createCode(tx, { userId, codeHash, createdAt, expiresAt: new Date(createdAt.getTime() + VALID_MS) })
  return code
}

export type CodeCheck =
  | { valid: true; codeId: string }
  | { valid: false; reason: 'incorrect' | 'expired' }

/** Only between beginAttempt and its result. Every try counts, also a correct one. */
export async function checkActivationCode(userId: string | null, code: string): Promise<CodeCheck> {
  const open = await takeTry(db, userId ?? NO_USER, MAX_TRIES)
  if (!open) {
    await runDummyPasswordCheck()
    return { valid: false, reason: 'incorrect' }
  }
  if (!(await verifyPassword(open.codeHash, code))) return { valid: false, reason: 'incorrect' }
  // Only someone with the right code learns that it has expired
  if (open.expiresAt <= new Date()) return { valid: false, reason: 'expired' }
  return { valid: true, codeId: open.id }
}

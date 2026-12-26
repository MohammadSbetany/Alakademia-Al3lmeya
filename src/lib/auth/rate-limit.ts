import type { Prisma } from '@/generated/prisma/client'
import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import {
  countFailures,
  countFailuresAndPending,
  createAttempt,
  finishAttempt,
  hasActiveLock,
  saveLock,
  waitForKeys,
} from '@/lib/db/queries/rate-limits'

const WINDOW_MS = 15 * 60 * 1000

// A waiting transaction must see what the one before it saved, also if the database has another default
const TRANSACTION = { isolationLevel: 'ReadCommitted' } as const

export type AttemptInput = {
  phoneNumber: string
  idNumberHmac: string
  ipAddress: string | null // null: no trusted IP, so the IP limit is skipped
  attemptType: 'login' | 'activation'
}
export type Attempt = AttemptInput & { id: string }

const phoneIdKey = (phoneNumber: string, idNumberHmac: string) =>
  `phone-id:${phoneNumber}:${idNumberHmac}`

// Always in this order: phone + ID, phone, IP. Keys taken in another order could deadlock.
function limitsFor({ phoneNumber, idNumberHmac, ipAddress }: AttemptInput) {
  const limits: { tier: string; key: string; max: number; where: Prisma.LoginAttemptWhereInput }[] = [
    {
      tier: 'phone_id',
      key: phoneIdKey(phoneNumber, idNumberHmac),
      max: 5,
      where: { phoneNumber, idNumberHmac },
    },
    { tier: 'phone', key: `phone:${phoneNumber}`, max: 20, where: { phoneNumber } },
  ]
  if (ipAddress !== null) {
    limits.push({ tier: 'ip', key: `ip:${ipAddress}`, max: 50, where: { ipAddress } })
  }
  return limits
}

/**
 * Checks the locks and counts the attempt in one step. Call it before checking a password or code.
 * Returns null if the attempt is blocked. If it throws, the password must not be checked either.
 */
export async function beginAttempt(input: AttemptInput): Promise<Attempt | null> {
  const limits = limitsFor(input)
  const keys = limits.map((limit) => limit.key)

  // Not needed for safety. It keeps many blocked requests from waiting for each other
  // and using up the database connections that everyone else needs.
  if (await hasActiveLock(db, keys, new Date())) return null

  return db.$transaction(async (tx) => {
    await waitForKeys(tx, keys)
    const now = new Date()
    if (await hasActiveLock(tx, keys, now)) return null

    const since = new Date(now.getTime() - WINDOW_MS)
    for (const { where, max } of limits) {
      if ((await countFailuresAndPending(tx, where, since)) >= max) return null
    }
    const id = await createAttempt(tx, { ...input, attemptedAt: now })
    return { ...input, id }
  }, TRANSACTION)
}

/** Records a wrong password or code, and creates a lock when a limit is reached */
export async function failAttempt(attempt: Attempt, userId: string | null): Promise<void> {
  const { attemptType, ipAddress } = attempt
  const limits = limitsFor(attempt)

  await db.$transaction(async (tx) => {
    await waitForKeys(tx, limits.map((limit) => limit.key))
    const now = new Date()
    await finishAttempt(tx, attempt.id, false)
    await recordAuditLog(tx, userId, 'login_failed', { attemptType }, ipAddress)

    const since = new Date(now.getTime() - WINDOW_MS)
    for (const { tier, key, where, max } of limits) {
      if ((await countFailures(tx, where, since)) < max) continue
      if (await hasActiveLock(tx, [key], now)) continue // one lock, one audit entry

      await saveLock(tx, key, new Date(now.getTime() + WINDOW_MS))
      await recordAuditLog(tx, userId, 'login_rate_limited', { tier, attemptType }, ipAddress)
    }
  }, TRANSACTION)
}

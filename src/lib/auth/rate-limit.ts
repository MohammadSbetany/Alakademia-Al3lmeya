import { setTimeout as sleep } from 'node:timers/promises'
import type { Prisma } from '@/generated/prisma/client'
import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import {
  countFailedAndPending,
  countFailures,
  createAttempt,
  deleteFailures,
  deleteLock,
  finishAttempt,
  hasActiveLock,
  saveLock,
  waitForKeys,
} from '@/lib/db/queries/rate-limits'
import { getIpNetwork } from '@/lib/security'

const WINDOW_MS = 15 * 60 * 1000

// An attempt without a result after this time belongs to a server that stopped during the check
const PENDING_MS = 60 * 1000

// High, because many students can share one address, for example the Wi-Fi of the academy
const MAX_IP_FAILURES = 200

// How long an attempt waits when other attempts, still being checked, fill a limit.
// Without waiting, many correct logins at the same moment from one IP would be refused.
const MAX_WAIT_MS = 3_000
const FIRST_DELAY_MS = 100

// A waiting transaction must see what the one before it saved, also if the database has another default
const TRANSACTION = { isolationLevel: 'ReadCommitted' } as const

export type AttemptInput = {
  phoneNumber: string
  idNumberHmac: string
  ipAddress: string | null // null: no trusted IP, so the IP limit is skipped
  attemptType: 'login' | 'activation'
}
export type Attempt = AttemptInput & { id: string }

type Refusal = 'auth.rateLimited' | 'auth.busy'
export type BeginResult = { success: true; data: Attempt } | { success: false; error: Refusal }
type Limit = { tier: string; key: string; max: number; where: Prisma.LoginAttemptWhereInput }

const phoneIdKey = (phoneNumber: string, idNumberHmac: string) =>
  `phone-id:${phoneNumber}:${idNumberHmac}`

// Always in this order: phone + ID, phone, ID, IP. Keys taken in another order could deadlock.
function limitsFor({ phoneNumber, idNumberHmac, ipAddress }: AttemptInput) {
  const limits: Limit[] = [
    {
      tier: 'phone_id',
      key: phoneIdKey(phoneNumber, idNumberHmac),
      max: 5,
      where: { phoneNumber, idNumberHmac },
    },
    { tier: 'phone', key: `phone:${phoneNumber}`, max: 20, where: { phoneNumber } },
    // The key holds the HMAC, so only the tier may go into the audit log
    { tier: 'id_number', key: `id:${idNumberHmac}`, max: 20, where: { idNumberHmac } },
  ]
  if (ipAddress !== null) {
    const network = getIpNetwork(ipAddress)
    limits.push({ tier: 'ip', key: `ip:${network}`, max: MAX_IP_FAILURES, where: { ipAddress: network } })
  }
  return limits
}

/**
 * Checks the locks and counts the attempt in one step. Call it before checking a password or code.
 * If it gives an error or throws, the password must not be checked. The error is the message to show.
 */
export async function beginAttempt(input: AttemptInput): Promise<BeginResult> {
  const limits = limitsFor(input)
  const waitUntil = performance.now() + MAX_WAIT_MS

  for (let delay = FIRST_DELAY_MS; ; delay *= 2) {
    // The first check is not needed for safety. It keeps many refused requests from waiting for
    // each other and using up the database connections that everyone else needs.
    const result = (await findRefusal(db, limits, new Date())) ?? (await tryToBegin(input, limits))
    if (typeof result !== 'string') return { success: true, data: result }

    const timeLeft = waitUntil - performance.now()
    if (result === 'auth.rateLimited' || timeLeft <= 0) return { success: false, error: result }
    // The random part keeps waiting requests from coming back all at once
    await sleep(Math.min(delay * (0.5 + Math.random()), timeLeft))
  }
}

function tryToBegin(input: AttemptInput, limits: Limit[]): Promise<Attempt | Refusal> {
  return db.$transaction(async (tx) => {
    await waitForKeys(tx, limits.map((limit) => limit.key))
    const now = new Date()
    const refusal = await findRefusal(tx, limits, now)
    if (refusal) return refusal

    // Only the network is stored to count by. The attempt keeps the full address for the audit log.
    const ipAddress = input.ipAddress && getIpNetwork(input.ipAddress)
    const id = await createAttempt(tx, { ...input, ipAddress, attemptedAt: now })
    return { ...input, id }
  }, TRANSACTION)
}

async function findRefusal(
  tx: Prisma.TransactionClient,
  limits: Limit[],
  now: Date
): Promise<Refusal | null> {
  if (await hasActiveLock(tx, limits.map((limit) => limit.key), now)) return 'auth.rateLimited'

  const failedSince = new Date(now.getTime() - WINDOW_MS)
  const pendingSince = new Date(now.getTime() - PENDING_MS)
  let refusal: Refusal | null = null
  for (const { where, max } of limits) {
    const { failed, pending } = await countFailedAndPending(tx, where, { failedSince, pendingSince })
    if (failed >= max) return 'auth.rateLimited'
    // An attempt still being checked may fail too, so it holds a place until its result is known
    if (failed + pending >= max) refusal = 'auth.busy'
  }
  return refusal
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

/**
 * Records a correct password or code, inside the login or activation transaction.
 * Call it first there, before any row is locked: another order could deadlock with failAttempt.
 */
export async function succeedAttempt(tx: Prisma.TransactionClient, attempt: Attempt): Promise<void> {
  await clearPhoneIdFailures(tx, attempt.phoneNumber, attempt.idNumberHmac)
  await finishAttempt(tx, attempt.id, true)
}

/**
 * Clears the failures and the lock of one phone + ID. Locks of the phone or the IP stay.
 * Also for the login reset by an admin. Call it first in the transaction, like succeedAttempt.
 */
export async function clearPhoneIdFailures(
  tx: Prisma.TransactionClient,
  phoneNumber: string,
  idNumberHmac: string
): Promise<void> {
  const key = phoneIdKey(phoneNumber, idNumberHmac)
  await waitForKeys(tx, [key])
  await deleteFailures(tx, phoneNumber, idNumberHmac)
  await deleteLock(tx, key)
}

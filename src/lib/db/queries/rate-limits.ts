import type { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

/** Transactions that use the same key wait here for each other, until they end */
export async function waitForKeys(tx: Tx, keys: string[]): Promise<void> {
  for (const key of keys) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
  }
}

/** These do not wait for each other, only for waitForKeys() with the same key, also when that is still waiting */
export async function shareKey(tx: Tx, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${key}, 0))`
}

export async function hasActiveLock(tx: Tx, identifiers: string[], now: Date): Promise<boolean> {
  const lock = await tx.rateLimitLock.findFirst({
    where: { identifier: { in: identifiers }, lockedUntil: { gt: now } },
  })
  return lock !== null
}

export async function saveLock(tx: Tx, identifier: string, lockedUntil: Date): Promise<void> {
  await tx.rateLimitLock.upsert({
    where: { identifier },
    create: { identifier, lockedUntil },
    update: { lockedUntil },
  })
}

/** Attempts that failed after `since` */
export function countFailures(tx: Tx, where: Prisma.LoginAttemptWhereInput, since: Date): Promise<number> {
  return tx.loginAttempt.count({ where: { ...where, attemptedAt: { gt: since }, successful: false } })
}

/** Attempts that failed, and attempts that are still being checked, each with its own start time */
export async function countFailedAndPending(
  tx: Tx,
  where: Prisma.LoginAttemptWhereInput,
  { failedSince, pendingSince }: { failedSince: Date; pendingSince: Date }
): Promise<{ failed: number; pending: number }> {
  const groups = await tx.loginAttempt.groupBy({
    by: 'successful',
    where: {
      ...where,
      OR: [
        { successful: false, attemptedAt: { gt: failedSince } },
        { successful: null, attemptedAt: { gt: pendingSince } },
      ],
    },
    _count: true,
  })
  const count = (successful: boolean | null) =>
    groups.find((group) => group.successful === successful)?._count ?? 0
  return { failed: count(false), pending: count(null) }
}

export async function createAttempt(
  tx: Tx,
  data: Omit<Prisma.LoginAttemptCreateInput, 'id' | 'successful'>
): Promise<string> {
  const { id } = await tx.loginAttempt.create({ data: { ...data, successful: null } })
  return id
}

/** Fails if the attempt already has a result, so one attempt is never counted twice */
export async function finishAttempt(tx: Tx, id: string, successful: boolean): Promise<void> {
  await tx.loginAttempt.update({ where: { id, successful: null }, data: { successful } })
}

/** Deletes only failures. Attempts that are still being checked keep counting. */
export async function deleteFailures(tx: Tx, phoneNumber: string, idNumberHmac: string): Promise<void> {
  await tx.loginAttempt.deleteMany({ where: { phoneNumber, idNumberHmac, successful: false } })
}

export async function deleteLock(tx: Tx, identifier: string): Promise<void> {
  await tx.rateLimitLock.deleteMany({ where: { identifier } })
}

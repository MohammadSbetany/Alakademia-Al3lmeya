import type { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

// Not used, and not replaced by a newer code
const OPEN = { usedAt: null, cancelledAt: null }

export async function cancelOpenCodes(tx: Tx, userId: string, now: Date): Promise<void> {
  await tx.activationCode.updateMany({ where: { userId, ...OPEN }, data: { cancelledAt: now } })
}

export async function createCode(
  tx: Tx,
  data: { userId: string; codeHash: string; createdAt: Date; expiresAt: Date }
): Promise<void> {
  await tx.activationCode.create({ data })
}

/** Counts one try and returns the open code, or null when there is none or it has no tries left */
export async function takeTry(tx: Tx, userId: string, maxTries: number) {
  const codes = await tx.activationCode.updateManyAndReturn({
    where: { userId, ...OPEN, attempts: { lt: maxTries } },
    data: { attempts: { increment: 1 } },
    select: { id: true, codeHash: true, expiresAt: true },
  })
  return codes[0] ?? null
}

/** Returns false if the code was used or cancelled in the meantime */
export async function markCodeUsed(tx: Tx, id: string, now: Date): Promise<boolean> {
  const { count } = await tx.activationCode.updateMany({ where: { id, ...OPEN }, data: { usedAt: now } })
  return count === 1
}

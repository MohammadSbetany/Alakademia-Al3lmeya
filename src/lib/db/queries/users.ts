import type { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

/**
 * Reads the user again and keeps the row locked until the transaction ends, so a login, an activation,
 * a login reset and a deactivation of one user wait for each other.
 * NO KEY: a plain FOR UPDATE could deadlock with new sessions and audit entries, which point to the user.
 */
export async function lockUser(
  tx: Tx,
  id: string
): Promise<{ active: boolean; passwordHash: string | null } | null> {
  const rows = await tx.$queryRaw<{ active: boolean; passwordHash: string | null }[]>`
    SELECT deactivated_at IS NULL AS "active", password_hash AS "passwordHash"
    FROM users WHERE id = ${id}::uuid FOR NO KEY UPDATE`
  return rows[0] ?? null
}

/** Phones can be shared, but an ID number belongs to one person */
export function findLoginUser(tx: Tx, phoneNumber: string, idNumberHmac: string) {
  return tx.user.findUnique({
    where: { idNumberHmac, phoneNumber },
    select: { id: true, role: true, passwordHash: true, deactivatedAt: true },
  })
}

export async function savePasswordHash(tx: Tx, id: string, passwordHash: string): Promise<void> {
  await tx.user.update({ where: { id }, data: { passwordHash } })
}

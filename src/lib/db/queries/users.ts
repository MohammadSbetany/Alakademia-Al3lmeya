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

/** Makes admin creations wait for each other until the transaction ends */
export async function lockAdminCreation(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('create-admin'))`
}

/** Deactivated admins count too */
export function countAdmins(tx: Tx): Promise<number> {
  return tx.user.count({ where: { role: 'ADMIN' } })
}

/** Returns the ID of the new user */
export async function insertUser(tx: Tx, data: Prisma.UserCreateInput): Promise<string> {
  const { id } = await tx.user.create({ data, select: { id: true } })
  return id
}

export function findUserIdByHmac(tx: Tx, idNumberHmac: string): Promise<{ id: string } | null> {
  return tx.user.findUnique({ where: { idNumberHmac }, select: { id: true } })
}

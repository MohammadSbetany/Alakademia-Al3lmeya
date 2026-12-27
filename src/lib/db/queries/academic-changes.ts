import type { Prisma, Role } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

/**
 * Keeps the acting user from being deactivated until the transaction ends.
 * Returns false when the account is not active any more, or has another role now.
 */
export async function lockActor(tx: Tx, actor: { id: string; role: Role }): Promise<boolean> {
  const rows = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM users
    WHERE id = ${actor.id}::uuid AND role = ${actor.role}::"Role" AND deactivated_at IS NULL
    FOR SHARE`
  return rows.length === 1
}

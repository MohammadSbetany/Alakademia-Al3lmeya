import type { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

/** One statement, so parallel logins of one user cannot fail: the last one wins */
export async function replaceSession(
  tx: Tx,
  { userId, ...data }: Omit<Prisma.SessionUncheckedCreateInput, 'id'>
): Promise<void> {
  await tx.session.upsert({ where: { userId }, create: { userId, ...data }, update: data })
}

/** The user of a session that has not expired, only while the account is active */
export async function findSessionUser(tx: Tx, tokenHash: string, now: Date) {
  const session = await tx.session.findUnique({
    where: { tokenHash, expiresAt: { gt: now }, user: { deactivatedAt: null } },
    select: { user: { select: { id: true, fullName: true, role: true } } },
  })
  return session?.user ?? null
}

export async function findSessionEnd(tx: Tx, tokenHash: string, now: Date): Promise<{ endsAt: Date } | null> {
  const session = await tx.session.findUnique({
    where: { tokenHash, expiresAt: { gt: now } },
    select: { expiresAt: true },
  })
  return session && { endsAt: session.expiresAt }
}

export async function deleteSessionByHash(tx: Tx, tokenHash: string): Promise<void> {
  await tx.session.deleteMany({ where: { tokenHash } })
}

export async function deleteSessionsOfUser(tx: Tx, userId: string, exceptTokenHash?: string): Promise<void> {
  await tx.session.deleteMany({ where: { userId, tokenHash: { not: exceptTokenHash } } })
}

export async function hasSession(tx: Tx, userId: string): Promise<boolean> {
  return (await tx.session.count({ where: { userId } })) > 0
}

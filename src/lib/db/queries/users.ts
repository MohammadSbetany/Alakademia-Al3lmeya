import type { Prisma, Role } from '@/generated/prisma/client'
import { convertArabicDigits, normalizeName, normalizePhoneNumber } from '@/lib/security/normalize'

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

/** What a list may show of a person. Not the phone number: only admins may see it. */
export const PERSON = {
  id: true,
  fullName: true,
  idNumberLast4: true,
  role: true,
  deactivatedAt: true,
} satisfies Prisma.UserSelect

/** `search` is a part of the name or of the phone number, as it was typed */
export type AccountFilter = { search?: string; role?: Role; active?: boolean }

export function accountsMatching({ search = '', role, active }: AccountFilter): Prisma.UserWhereInput {
  const where: Prisma.UserWhereInput = { role }
  if (active !== undefined) where.deactivatedAt = active ? null : { not: null }

  const name = normalizeName(search)
  if (name) {
    where.OR = [{ fullName: { contains: escapeLike(name), mode: 'insensitive' } }]
    const phone = phonePart(name)
    if (phone) where.OR.push({ phoneNumber: { contains: phone } })
  }
  return where
}

/** The digits to look for, or null when the text is not a phone number */
function phonePart(search: string): string | null {
  const whole = normalizePhoneNumber(search)
  if (whole) return whole
  const part = convertArabicDigits(search)
    .replace(/[\s-]/g, '')
    .replace(/^(?:00|\+)97[02]/, '0')
  return /^\d+$/.test(part) ? part : null
}

// Prisma does not do this: % and _ would match any text
const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&')

export function countAccounts(tx: Tx, filter: AccountFilter): Promise<number> {
  return tx.user.count({ where: accountsMatching(filter) })
}

/** Admins first, then teachers, then students (the order of the enum), and the newest first */
export function findAccounts(tx: Tx, filter: AccountFilter, { skip, take }: { skip: number; take: number }) {
  return tx.user.findMany({
    where: accountsMatching(filter),
    select: { ...PERSON, phoneNumber: true },
    // The ID makes the order complete, so no account is on two pages or on none
    orderBy: [{ role: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }],
    skip,
    take,
  })
}

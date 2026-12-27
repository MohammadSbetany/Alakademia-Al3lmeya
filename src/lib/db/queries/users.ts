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

/** What the login limits count by. A secret: only for clearPhoneIdFailures. */
export function findLoginIdentity(tx: Tx, id: string) {
  return tx.user.findUnique({ where: { id }, select: { phoneNumber: true, idNumberHmac: true } })
}

/** Null: the user must activate the account again */
export async function savePasswordHash(tx: Tx, id: string, passwordHash: string | null): Promise<void> {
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

const ACCOUNT = { ...PERSON, phoneNumber: true } satisfies Prisma.UserSelect
export type AccountRow = Prisma.UserGetPayload<{ select: typeof ACCOUNT }>

export function findAccount(tx: Tx, id: string): Promise<AccountRow | null> {
  return tx.user.findUnique({ where: { id }, select: ACCOUNT })
}

/** Admins first, then teachers, then students (the order of the enum), and the newest first */
export function findAccounts(
  tx: Tx,
  filter: AccountFilter,
  { skip, take }: { skip: number; take: number }
): Promise<AccountRow[]> {
  return tx.user.findMany({
    where: accountsMatching(filter),
    select: ACCOUNT,
    // The ID makes the order complete, so no account is on two pages or on none
    orderBy: [{ role: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }],
    skip,
    take,
  })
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

export type LockedAccount = {
  id: string
  fullName: string
  phoneNumber: string
  idNumberHmac: string
  role: Role
  active: boolean
}

/**
 * Locks these users until the transaction ends, and with `allAdmins` also every active admin.
 * One statement, always in the order of the IDs, so two admins who change each other cannot deadlock.
 */
export function lockAccounts(tx: Tx, ids: string[], { allAdmins = false } = {}): Promise<LockedAccount[]> {
  return tx.$queryRaw<LockedAccount[]>`
    SELECT id, full_name AS "fullName", phone_number AS "phoneNumber", id_number_hmac AS "idNumberHmac",
      role, deactivated_at IS NULL AS "active"
    FROM users
    WHERE id = ANY(${ids}::uuid[]) OR (${allAdmins} AND role = 'ADMIN' AND deactivated_at IS NULL)
    ORDER BY id FOR NO KEY UPDATE`
}

/** Not the role: it never changes */
export type UserChanges = Partial<
  Pick<Prisma.UserUncheckedUpdateInput, 'fullName' | 'phoneNumber' | 'idNumberHmac' | 'idNumberLast4' | 'deactivatedAt'>
>

/** Only after lockAccounts */
export async function updateUser(tx: Tx, id: string, data: UserChanges): Promise<void> {
  await tx.user.update({ where: { id }, data })
}

export function findUserIdByHmac(tx: Tx, idNumberHmac: string): Promise<{ id: string } | null> {
  return tx.user.findUnique({ where: { idNumberHmac }, select: { id: true } })
}

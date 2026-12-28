import type { Prisma, Role } from '@/generated/prisma/client'
import { convertArabicDigits, normalizeName, normalizePhoneNumber } from '@/lib/security/normalize'
import { containing, containingPattern } from './like'
import { shareKey, waitForKeys } from './rate-limits'

type Tx = Prisma.TransactionClient

/**
 * Before every lock of a user row. PostgreSQL lets a new share lock pass a waiting stronger lock on the same row, so
 * requests of one user that overlap could stop a deactivation, a new ID number and a login for as long as they come.
 * In this queue, whoever comes first is first. The order of all locks is in §6.1 of the design of academic-structure.
 */
const queueOf = (userId: string) => `user:${userId.toLowerCase()}`

/** For the changes that this user makes. They do not wait for each other */
export const shareUserQueue = (tx: Tx, userId: string): Promise<void> => shareKey(tx, queueOf(userId))

/**
 * Finds the user with both numbers, and locks the row until the transaction ends, so a login, an edit
 * and a deactivation of one user wait for each other. The numbers are compared again after every wait,
 * so a login with old numbers finds nobody (only with ReadCommitted).
 * Phones can be shared, but an ID number belongs to one person.
 * NO KEY: a plain FOR UPDATE could deadlock with new sessions and audit entries, which point to the user.
 */
export async function lockLoginUser(
  tx: Tx,
  phoneNumber: string,
  idNumberHmac: string
): Promise<{ id: string; role: Role; active: boolean } | null> {
  const found = await tx.user.findFirst({ where: { phoneNumber, idNumberHmac }, select: { id: true } })
  if (!found) return null
  await waitForKeys(tx, [queueOf(found.id)])
  const rows = await tx.$queryRaw<{ id: string; role: Role; active: boolean }[]>`
    SELECT id, role, deactivated_at IS NULL AS "active" FROM users
    WHERE phone_number = ${phoneNumber} AND id_number_hmac = ${idNumberHmac} FOR NO KEY UPDATE`
  return rows[0] ?? null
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
    where.OR = [{ searchName: containing(name) }]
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
    .replace(/^\+/, '') // The beginning of a number of another country
  return /^\d+$/.test(part) ? part : null
}


/** Only by name: a teacher must not find out with a search which phone number a student has */
export const namedLike = (search: string): Prisma.UserWhereInput => ({ searchName: containing(normalizeName(search)) })

/** The same search for `users.search_name LIKE` in a raw query */
export const namePattern = (search: string): string => containingPattern(normalizeName(search))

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

/** Many new users with one query, in this order */
export async function insertUsers(tx: Tx, data: Prisma.UserCreateManyInput[]): Promise<void> {
  await tx.user.createMany({ data })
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
 * First all queues, then all rows with one statement, both in the order of the IDs. So two admins who change
 * each other cannot deadlock.
 */
export async function lockAccounts(tx: Tx, ids: string[], { allAdmins = false } = {}): Promise<LockedAccount[]> {
  // An admin who becomes active after this has only the row lock, which is enough for a correct result
  const admins = allAdmins
    ? await tx.user.findMany({ where: { role: 'ADMIN', deactivatedAt: null }, select: { id: true } })
    : []
  await waitForKeys(tx, [...new Set([...ids, ...admins.map(({ id }) => id)].map(queueOf))].sort())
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

/** Which of these ID numbers have an account, also a deactivated one */
export async function findTakenIdNumbers(tx: Tx, idNumberHmacs: string[]): Promise<Set<string>> {
  const found = await tx.user.findMany({
    where: { idNumberHmac: { in: idNumberHmacs } },
    select: { idNumberHmac: true },
  })
  return new Set(found.map(({ idNumberHmac }) => idNumberHmac))
}

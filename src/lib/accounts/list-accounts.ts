import { z } from 'zod'
import type { Role } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { countAccounts, findAccount, findAccounts, type AccountFilter, type AccountRow } from '@/lib/db/queries/users'
import { maskIdNumber } from '@/lib/security'

const PAGE_SIZE = 20

/** What an admin sees of an account. It goes to the browser, so never the HMAC or the password hash. */
export type Account = {
  id: string
  fullName: string
  maskedIdNumber: string
  phoneNumber: string
  role: Role
  active: boolean
}
export type AccountPage = { accounts: Account[]; total: number; page: number; pages: number }

/** Only for admins. A page after the end gives the last page. */
export async function listAccounts(filter: AccountFilter, page: number): Promise<AccountPage> {
  const total = await countAccounts(db, filter)
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const shown = Math.min(page, pages)
  const users = await findAccounts(db, filter, { skip: (shown - 1) * PAGE_SIZE, take: PAGE_SIZE })
  return { accounts: users.map(toAccount), total, page: shown, pages }
}

/** Only for admins. Null for an unknown ID, and for a text that is not an ID. */
export async function getAccount(id: string): Promise<Account | null> {
  if (!z.uuid().safeParse(id).success) return null
  const user = await findAccount(db, id)
  return user && toAccount(user)
}

function toAccount({ idNumberLast4, deactivatedAt, ...user }: AccountRow): Account {
  return { ...user, maskedIdNumber: maskIdNumber(idNumberLast4), active: deactivatedAt === null }
}

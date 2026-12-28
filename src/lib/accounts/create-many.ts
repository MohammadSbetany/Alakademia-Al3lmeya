import { randomUUID } from 'node:crypto'
import { groupWarnings, unconfirmed } from '@/lib/academics/warnings'
import { recordAuditLogs } from '@/lib/audit'
import { findTakenIdNumbers, insertUsers, lockAccounts } from '@/lib/db/queries/users'
import { changeAccount, requireActiveAdmin, type ActingAdmin } from './change'
import { createdDetails, newUserOf } from './create-account'
import { isNewAccountRole, type SaveResult } from './form-rules'
import { isRight, readPastedAccounts, type ManyCreated } from './paste'

const MAX_TRIES = 3

/**
 * Creates the accounts of all right lines together. The answer says "taken" only here, and only for a line that would
 * otherwise be created: a wrong guess of an ID number makes an account, as in the form for one (22.8). The warnings come
 * before any look into the database, so they say nothing about other accounts.
 */
export async function createManyAccounts(
  admin: ActingAdmin,
  { text, role }: { text: string; role: string },
  /** The fingerprints of the warnings that admin saw */
  confirmed: string[] = []
): Promise<SaveResult<ManyCreated>> {
  if (!isNewAccountRole(role)) return { success: false, error: 'account.roleInvalid', field: 'role' }
  const { mistake, lines } = readPastedAccounts(text, role)
  if (mistake) return { success: false, error: mistake }

  const wanted = lines
    .filter(isRight)
    .map(({ line, values }) => ({ line, user: newUserOf({ ...values, role })! }))
    // One order for everybody. Two requests with the same people in another order would wait for each other for ever
    .sort((a, b) => (a.user.data.idNumberHmac < b.user.data.idNumberHmac ? -1 : 1))

  // One confirmation for all lines, so each code once. The page names the lines
  const warnings = (['W57', 'W58'] as const)
    .filter((code) => wanted.some(({ user }) => user.warnings.some((warning) => warning.code === code)))
    .map((code) => ({ code, params: {} }))
  const open = unconfirmed(groupWarnings(null, warnings), confirmed, false)
  if (open) return { success: false, warnings: open }

  for (let tries = 0; tries < MAX_TRIES; tries++) {
    const answer = await changeAccount(async (tx) => {
      await requireActiveAdmin(tx, await lockAccounts(tx, [admin.id]), admin)
      const taken = await findTakenIdNumbers(tx, wanted.map(({ user }) => user.data.idNumberHmac))
      const free = wanted.filter(({ user }) => !taken.has(user.data.idNumberHmac))
      // Two queries for all of them: 600 single ones took more than 10 seconds on a busy computer, and Prisma stops there
      const accounts = free.map(({ user }) => ({ id: randomUUID(), user }))
      await insertUsers(tx, accounts.map(({ id, user }) => ({ id, ...user.data })))
      await recordAuditLogs(tx, accounts.map(({ id, user }) => ({
        userId: admin.id, action: 'account_created', details: createdDetails(id, user), ipAddress: admin.ipAddress,
      })))
      return {
        created: numbersOf(free),
        taken: numbersOf(wanted.filter(({ user }) => taken.has(user.data.idNumberHmac))),
      }
    })
    // Another request saved one of these ID numbers after the look at them. Nothing is saved yet, so look again
    if (answer.success || answer.field !== 'idNumber') return answer
  }
  return { success: false, error: 'auth.busy' }
}

const numbersOf = (lines: { line: number }[]) => lines.map(({ line }) => line).sort((a, b) => a - b)

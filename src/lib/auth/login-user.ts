import type { Role } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { lockLoginUser } from '@/lib/db/queries/users'
import { computeIdNumberHmac, normalizeIdNumber, normalizePhoneNumber } from '@/lib/security'
import { checkIdentity, firstError, type AuthError } from './form-rules'
import { inLoginQueue } from './login-queue'
import { beginAttempt, failAttempt, lockAttempt, succeedAttempt, type Attempt, type AttemptInput } from './rate-limit'
import { createSession } from './session'

export type LoginInput = {
  phoneNumber: string
  idNumber: string
  rememberMe: boolean
  ipAddress: string | null
}

/** The token goes only into the cookie */
export type LoginResult = { success: true; data: { token: string; role: Role } } | AuthError

const INVALID: AuthError = { success: false, error: 'auth.invalidCredentials' }
const INACTIVE: AuthError = { success: false, error: 'auth.accountInactive' }
const BUSY: AuthError = { success: false, error: 'auth.busy' }

/** The phone number and the ID number are the whole login. It lasts 24 hours, or 30 days with `rememberMe`. */
export async function loginWithNumbers(input: LoginInput): Promise<LoginResult> {
  const phoneNumber = normalizePhoneNumber(input.phoneNumber)
  const idNumber = normalizeIdNumber(input.idNumber.trim())
  if (phoneNumber === null || idNumber === null) return firstError(checkIdentity(input))!

  const { rememberMe, ipAddress } = input
  const attempt = { phoneNumber, idNumberHmac: computeIdNumberHmac(idNumber), ipAddress }
  return (await inLoginQueue(() => tryLogin(attempt, rememberMe))) ?? BUSY
}

async function tryLogin(input: AttemptInput, rememberMe: boolean): Promise<LoginResult> {
  const begun = await beginAttempt(input)
  if (!begun.success) return begun

  const { userId, result } = await finishLogin(begun.data, rememberMe)
  if (!result.success) await failAttempt(begun.data, userId)
  return result
}

/**
 * Finds the account and starts the session while the row is locked. So a change of the numbers or a
 * deactivation at the same moment either stops this login, or ends its session.
 */
function finishLogin(
  attempt: Attempt,
  rememberMe: boolean
): Promise<{ userId: string | null; result: LoginResult }> {
  return db.$transaction(
    async (tx) => {
      await lockAttempt(tx, attempt) // First, before any row is locked
      const user = await lockLoginUser(tx, attempt.phoneNumber, attempt.idNumberHmac)
      // One answer, also when only one of the two numbers is right
      if (!user) return { userId: null, result: INVALID }
      if (!user.active) return { userId: user.id, result: INACTIVE }

      await succeedAttempt(tx, attempt)
      const { token } = await createSession(tx, user.id, attempt.ipAddress, rememberMe)
      return { userId: user.id, result: { success: true, data: { token, role: user.role } } }
    },
    // After waiting for the row, the transaction must see what the other one saved
    { isolationLevel: 'ReadCommitted' }
  )
}

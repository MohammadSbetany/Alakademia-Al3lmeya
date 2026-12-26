import type { Prisma, Role } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { lockUser } from '@/lib/db/queries/users'
import { computeIdNumberHmac, normalizeIdNumber, normalizePhoneNumber } from '@/lib/security'
import { checkIdentity, firstError, type AuthError } from './form-rules'
import { succeedAttempt, type Attempt } from './rate-limit'
import { createSession } from './session'

// The steps that login and activation share

/** The token goes only into the cookie */
export type LoginResult = { success: true; data: { token: string; role: Role } } | AuthError

type Identity = { phoneNumber: string; idNumberHmac: string }

export function readIdentity(form: {
  phoneNumber: string
  idNumber: string
}): { success: true; data: Identity } | AuthError {
  const phoneNumber = normalizePhoneNumber(form.phoneNumber)
  const idNumber = normalizeIdNumber(form.idNumber.trim())
  if (phoneNumber === null || idNumber === null) return firstError(checkIdentity(form))!
  return { success: true, data: { phoneNumber, idNumberHmac: computeIdNumberHmac(idNumber) } }
}

type LockedUser = NonNullable<Awaited<ReturnType<typeof lockUser>>>

class ChangedMeanwhile extends Error {}

/**
 * Records the success and starts the session, in one transaction. The user row is locked, and `confirm`
 * checks that nothing important changed since the password or code was checked.
 * Returns null, with nothing saved, if something did, or if the account was deactivated.
 */
export async function saveLogin(
  attempt: Attempt,
  userId: string,
  rememberMe: boolean,
  confirm: (tx: Prisma.TransactionClient, user: LockedUser) => Promise<boolean>
): Promise<string | null> {
  try {
    return await db.$transaction(
      async (tx) => {
        await succeedAttempt(tx, attempt) // First, before any row is locked
        const user = await lockUser(tx, userId)
        if (!user?.active || !(await confirm(tx, user))) throw new ChangedMeanwhile()
        const { token } = await createSession(tx, userId, attempt.ipAddress, rememberMe)
        return token
      },
      // After waiting for the row, the transaction must see what the other one saved
      { isolationLevel: 'ReadCommitted' }
    )
  } catch (error) {
    if (error instanceof ChangedMeanwhile) return null
    throw error
  }
}

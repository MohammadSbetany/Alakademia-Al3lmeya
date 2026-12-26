import { db } from '@/lib/db'
import { findLoginUser } from '@/lib/db/queries/users'
import { MAX_PASSWORD_LENGTH, type AuthError } from './form-rules'
import { readIdentity, saveLogin, type LoginResult } from './login-steps'
import { runDummyPasswordCheck, verifyPassword } from './password'
import { beginAttempt, failAttempt } from './rate-limit'

export type LoginInput = {
  phoneNumber: string
  idNumber: string
  password: string
  rememberMe: boolean
  ipAddress: string | null
}

const INVALID: AuthError = { success: false, error: 'auth.invalidCredentials' }
const INACTIVE: AuthError = { success: false, error: 'auth.accountInactive' }

/** Logs the user in for 24 hours, or for 30 days with `rememberMe` */
export async function loginWithPassword(input: LoginInput): Promise<LoginResult> {
  const identity = readIdentity(input)
  if (!identity.success) return identity

  const { phoneNumber, idNumberHmac } = identity.data
  const { password, rememberMe, ipAddress } = input
  const begun = await beginAttempt({ phoneNumber, idNumberHmac, ipAddress, attemptType: 'login' })
  if (!begun.success) return begun
  const attempt = begun.data

  const user = await findLoginUser(db, phoneNumber, idNumberHmac)
  async function refuse(error: AuthError) {
    await failAttempt(attempt, user?.id ?? null)
    return error
  }

  // One answer for no account, no password yet and a wrong password, after the same work
  if (!user?.passwordHash || password.length > MAX_PASSWORD_LENGTH) {
    await runDummyPasswordCheck()
    return refuse(INVALID)
  }
  const { passwordHash } = user
  if (!(await verifyPassword(passwordHash, password))) return refuse(INVALID)
  // Only someone with the right password learns this
  if (user.deactivatedAt) return refuse(INACTIVE)

  // A login reset during the check changes the password hash
  const token = await saveLogin(attempt, user.id, rememberMe, async (_tx, current) => {
    return current.passwordHash === passwordHash
  })
  return token === null ? refuse(INVALID) : { success: true, data: { token, role: user.role } }
}

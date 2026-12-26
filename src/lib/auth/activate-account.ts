import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import { markCodeUsed } from '@/lib/db/queries/activation-codes'
import { findLoginUser, savePasswordHash } from '@/lib/db/queries/users'
import { checkActivationCode } from './activation'
import { checkNewPassword, firstError, type AuthError } from './form-rules'
import { readIdentity, saveLogin, type LoginResult } from './login-steps'
import { hashPassword } from './password'
import { beginAttempt, failAttempt } from './rate-limit'

export type ActivationInput = {
  phoneNumber: string
  idNumber: string
  code: string
  password: string
  passwordConfirmation: string
  ipAddress: string | null
}

const CODE_INVALID: AuthError = { success: false, error: 'activation.codeInvalid', field: 'code' }
const CODE_EXPIRED: AuthError = { success: false, error: 'activation.codeExpired', field: 'code' }
const INACTIVE: AuthError = { success: false, error: 'activation.accountInactive' }

/** Sets the password with a one-time code, and logs the user in for 24 hours */
export async function activateWithCode(input: ActivationInput): Promise<LoginResult> {
  // Typing mistakes come first, so they use no attempts
  const mistake = firstError(checkNewPassword(input))
  if (mistake) return mistake
  const identity = readIdentity(input)
  if (!identity.success) return identity

  const { phoneNumber, idNumberHmac } = identity.data
  const { ipAddress } = input
  const begun = await beginAttempt({ phoneNumber, idNumberHmac, ipAddress, attemptType: 'activation' })
  if (!begun.success) return begun
  const attempt = begun.data

  const user = await findLoginUser(db, phoneNumber, idNumberHmac)
  async function refuse(error: AuthError) {
    await failAttempt(attempt, user?.id ?? null)
    return error
  }

  const check = await checkActivationCode(user?.id ?? null, input.code.trim())
  if (!check.valid) return refuse(check.reason === 'expired' ? CODE_EXPIRED : CODE_INVALID)
  if (!user) return refuse(CODE_INVALID)
  // Only someone with the right code learns this
  if (user.deactivatedAt) return refuse(INACTIVE)

  const passwordHash = await hashPassword(input.password)
  const token = await saveLogin(attempt, user.id, false, async (tx) => {
    // False when the same code was used or cancelled in another request
    if (!(await markCodeUsed(tx, check.codeId, new Date()))) return false
    await savePasswordHash(tx, user.id, passwordHash)
    await recordAuditLog(tx, user.id, 'password_set', {}, ipAddress)
    return true
  })
  return token === null ? refuse(CODE_INVALID) : { success: true, data: { token, role: user.role } }
}

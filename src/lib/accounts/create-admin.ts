import { z } from 'zod'
import { recordAuditLog } from '@/lib/audit'
import { issueActivationCode } from '@/lib/auth'
import { db } from '@/lib/db'
import { countAdmins, insertUser, lockAdminCreation } from '@/lib/db/queries/users'
import {
  computeIdNumberHmac,
  extractLast4Digits,
  normalizeIdNumber,
  normalizePhoneNumber,
} from '@/lib/security'

// normalizePhoneNumber and normalizeIdNumber return null for a value that is not accepted
const adminSchema = z.object({
  fullName: z.string().trim().min(1).max(100),
  phoneNumber: z.string().transform(normalizePhoneNumber).pipe(z.string()),
  idNumber: z.string().transform(normalizeIdNumber).pipe(z.string()),
})
const FIELD_ERRORS = { fullName: 'name', phoneNumber: 'phone', idNumber: 'id' } as const

export type NewAdmin = { fullName: string; phoneNumber: string; idNumber: string }

export type CreateAdminResult =
  | { success: true; code: string }
  | { success: false; error: 'name' | 'phone' | 'id' | 'duplicate' | 'admin-exists' }

/** Only for scripts on the server: no page or Server Action may create an admin */
export function createAdmin(input: NewAdmin): Promise<CreateAdminResult> {
  return save(input, 'admin_created')
}

/** For the production seed: refuses when there is any admin, also a deactivated one */
export function createFirstAdmin(input: NewAdmin): Promise<CreateAdminResult> {
  return save(input, 'system_initialized')
}

async function save(
  input: NewAdmin,
  action: 'admin_created' | 'system_initialized'
): Promise<CreateAdminResult> {
  const parsed = adminSchema.safeParse(input)
  if (!parsed.success) {
    const field = parsed.error.issues[0].path[0] as keyof NewAdmin
    return { success: false, error: FIELD_ERRORS[field] }
  }
  const { fullName, phoneNumber, idNumber } = parsed.data

  try {
    return await db.$transaction(async (tx) => {
      // Without it, two first admins at the same moment would not see each other
      await lockAdminCreation(tx)
      if (action === 'system_initialized' && (await countAdmins(tx)) > 0) {
        return { success: false as const, error: 'admin-exists' as const }
      }
      const id = await insertUser(tx, {
        fullName,
        phoneNumber,
        idNumberHmac: computeIdNumberHmac(idNumber),
        idNumberLast4: extractLast4Digits(idNumber),
        role: 'ADMIN',
      })
      const code = await issueActivationCode(tx, id)
      // Nobody is logged in on the command line, so the entry has no user and no IP
      await recordAuditLog(tx, null, action, { accountId: id, name: fullName, role: 'ADMIN' }, null)
      return { success: true as const, code }
    })
  } catch (error) {
    // The ID number is the only unique value of a user
    if ((error as { code?: string }).code === 'P2002') return { success: false, error: 'duplicate' }
    throw error
  }
}

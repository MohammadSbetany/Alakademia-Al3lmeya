import { z } from 'zod'
import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import { countAdmins, insertUser, lockAdminCreation } from '@/lib/db/queries/users'
import {
  computeIdNumberHmac,
  extractLast4Digits,
  isUsualIdNumber,
  isUsualPhoneNumber,
  normalizeIdNumber,
  normalizeName,
  normalizePhoneNumber,
} from '@/lib/security'
import { isValidName } from './form-rules'

// normalizePhoneNumber and normalizeIdNumber return null for a value that is not accepted.
// Only the usual numbers: a command shows no warning
const adminSchema = z.object({
  fullName: z.string().transform(normalizeName).refine(isValidName),
  phoneNumber: z.string().transform(normalizePhoneNumber).pipe(z.string().refine(isUsualPhoneNumber)),
  idNumber: z.string().transform(normalizeIdNumber).pipe(z.string().refine(isUsualIdNumber)),
})
const FIELD_ERRORS = { fullName: 'name', phoneNumber: 'phone', idNumber: 'id' } as const

export type NewAdmin = { fullName: string; phoneNumber: string; idNumber: string }

export type CreateAdminResult =
  | { success: true }
  | { success: false; error: 'name' | 'phone' | 'id' | 'duplicate' | 'admin-exists' }

/** Only for scripts on the server: nobody is asked who is logged in. The site uses createAccount(). The admin can log in immediately. */
export function createAdmin(input: NewAdmin): Promise<CreateAdminResult> {
  return save(input, 'admin_created')
}

/** The same for an empty site: refuses when there is any admin, also a deactivated one */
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
      // Nobody is logged in on the command line, so the entry has no user and no IP
      await recordAuditLog(tx, null, action, { accountId: id, name: fullName, role: 'ADMIN' }, null)
      return { success: true as const }
    })
  } catch (error) {
    // The ID number is the only unique value of a user
    if ((error as { code?: string }).code === 'P2002') return { success: false, error: 'duplicate' }
    throw error
  }
}

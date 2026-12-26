import type { Prisma } from '@/generated/prisma/client'
import { createAuditLog } from '@/lib/db/queries/audit-logs'

export type AuditAction =
  | 'account_created'
  | 'account_deactivated'
  | 'account_reactivated'
  | 'account_name_updated'
  | 'account_phone_updated'
  | 'account_id_updated'
  | 'password_set'
  | 'password_reset'
  | 'admin_created'
  | 'login_rate_limited'
  | 'login_failed'
  | 'system_initialized'

/**
 * `tx` is the transaction that makes the change, so both are saved or neither is.
 * Never put ID numbers, passwords, activation codes or HMAC values in `details`:
 * an audit entry can never be changed or deleted.
 */
export async function recordAuditLog(
  tx: Prisma.TransactionClient,
  userId: string | null,
  action: AuditAction,
  details: Prisma.InputJsonObject,
  ipAddress: string | null
): Promise<void> {
  await createAuditLog(tx, { userId, action, details, ipAddress })
}

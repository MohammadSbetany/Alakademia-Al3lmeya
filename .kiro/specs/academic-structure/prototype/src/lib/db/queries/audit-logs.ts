import type { Prisma } from '@/generated/prisma/client'

export async function createAuditLog(
  tx: Prisma.TransactionClient,
  data: Prisma.AuditLogUncheckedCreateInput
): Promise<void> {
  await tx.auditLog.create({ data })
}

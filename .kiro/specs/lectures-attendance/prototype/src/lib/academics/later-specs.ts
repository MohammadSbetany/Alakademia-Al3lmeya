import type { Prisma } from '@/generated/prisma/client'

/** 21.12: attendance, an exam or a grade in this class. Specs 7 and 8 add their queries here */
export async function hasAcademicRecords(
  tx: Prisma.TransactionClient, studentId: string, membershipId: string
): Promise<boolean> {
  const attendance = await tx.attendance.findFirst({
    where: { studentId, membershipId, status: { not: null } }, select: { lectureId: true },
  })
  return attendance !== null
}

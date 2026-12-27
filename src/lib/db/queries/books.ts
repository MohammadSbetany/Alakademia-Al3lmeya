import type { Prisma } from '@/generated/prisma/client'
import type { Day } from '@/lib/academics'
import { fromColumn } from '@/lib/academics/calendar'
import type { Edition } from '@/lib/books/editions'

type Tx = Prisma.TransactionClient

/** All editions of these subjects, also hidden ones, in no special order */
export async function editionsOf(tx: Tx, subjectIds: string[]): Promise<(Edition & { subjectId: string })[]> {
  const rows = await tx.bookEdition.findMany({
    where: { subjectId: { in: subjectIds } },
    select: {
      id: true, title: true, hiddenAt: true, currentFileId: true, subjectId: true,
      startYear: { select: { id: true, startDate: true, endDate: true } },
    },
  })
  return rows.map(({ startYear, ...edition }) => ({
    ...edition,
    startYear: startYear && {
      id: startYear.id, startDate: fromColumn(startYear.startDate), endDate: fromColumn(startYear.endDate),
    },
  }))
}

/** A published file, current or older */
export const findFile = (tx: Tx, id: string) =>
  tx.bookFile.findUnique({
    where: { id },
    select: { id: true, sizeBytes: true, pageCount: true, editionId: true, edition: { select: { subjectId: true } } },
  })

/** An upload whose check is complete, and that nobody published or removed. Only admin may see it */
export async function findCheckedUpload(tx: Tx, id: string) {
  const upload = await tx.bookUpload.findFirst({
    where: { id, removedAt: null },
    select: { id: true, sizeBytes: true, pageCount: true, pagesReady: true },
  })
  if (!upload || upload.pageCount === null || upload.pagesReady !== upload.pageCount) return null
  return { id: upload.id, sizeBytes: upload.sizeBytes, pageCount: upload.pageCount }
}

/** The first day of each year, by its ID */
export async function yearStarts(tx: Tx, ids: string[]): Promise<Map<string, Day>> {
  const rows = await tx.academicYear.findMany({ where: { id: { in: ids } }, select: { id: true, startDate: true } })
  return new Map(rows.map((year) => [year.id, fromColumn(year.startDate)]))
}

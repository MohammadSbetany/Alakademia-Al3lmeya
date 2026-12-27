import type { Prisma } from '@/generated/prisma/client'
import { fromColumn, type Day } from '@/lib/academics/calendar'
import type { Edition } from '@/lib/books/editions'

type Tx = Prisma.TransactionClient

const editionSelect = {
  id: true, title: true, hiddenAt: true, currentFileId: true, subjectId: true,
  startYear: { select: { id: true, startDate: true, endDate: true } },
} as const
type EditionRow = Prisma.BookEditionGetPayload<{ select: typeof editionSelect }>

const toEdition = (e: EditionRow): Edition & { subjectId: string } => ({
  ...e,
  startYear: e.startYear && {
    id: e.startYear.id, startDate: fromColumn(e.startYear.startDate), endDate: fromColumn(e.startYear.endDate),
  },
})

export const editionsOf = async (tx: Tx, subjectIds: string[]) =>
  (await tx.bookEdition.findMany({ where: { subjectId: { in: subjectIds } }, select: editionSelect })).map(toEdition)

export const findFile = (tx: Tx, id: string) =>
  tx.bookFile.findUnique({ where: { id }, include: { edition: { select: { subjectId: true } } } })

/** Classes that ever had the subject, with the first day of their year */
export async function classesWithSubject(tx: Tx, subjectId: string) {
  const rows = await tx.class.findMany({
    where: { subjects: { some: { subjectId } } },
    select: { id: true, name: true, studyYear: true, academicYear: { select: { startDate: true, endDate: true } } },
    orderBy: [{ academicYear: { startDate: 'desc' } }, { studyYear: 'asc' }, { name: 'asc' }],
  })
  return rows.map((c) => ({
    id: c.id, name: c.name, studyYear: c.studyYear,
    yearStart: fromColumn(c.academicYear.startDate), yearEnd: fromColumn(c.academicYear.endDate),
  }))
}

/**
 * Locks the row, so a cancel or the cleanup cannot remove the upload before this transaction ends.
 * `for update` also reads the newest values after a wait
 */
export async function lockReadyUpload(tx: Tx, id: string, activeSince: Date) {
  await tx.$queryRaw`SELECT 1 FROM book_uploads WHERE id = ${id}::uuid FOR UPDATE`
  const upload = await tx.bookUpload.findFirst({
    where: { id, removedAt: null, lastActivityAt: { gt: activeSince }, contentHash: { not: null }, pageCount: { not: null } },
  })
  return upload && upload.pagesReady === upload.pageCount ? upload : null
}

/** Marks an upload as removed. False: another request published or removed it. `idleSince`: only if nothing happened since */
export async function claimRemoval(tx: Tx, id: string, now: Date, idleSince?: Date): Promise<boolean> {
  const { count } = await tx.bookUpload.updateMany({
    where: { id, removedAt: null, ...(idleSince && { lastActivityAt: { lte: idleSince } }) }, data: { removedAt: now },
  })
  return count === 1
}

export async function yearStarts(tx: Tx, ids: string[]): Promise<Map<string, Day>> {
  const rows = await tx.academicYear.findMany({ where: { id: { in: ids } }, select: { id: true, startDate: true } })
  return new Map(rows.map((y) => [y.id, fromColumn(y.startDate)]))
}

/** Two steps of one check may overlap after a lost answer. The higher number wins. False: the upload was removed */
export async function saveCheckProgress(tx: Tx, id: string, pageCount: number, pagesReady: number): Promise<boolean> {
  return (await tx.$executeRaw`
    UPDATE book_uploads SET page_count = ${pageCount}, pages_ready = greatest(pages_ready, ${pagesReady}), last_activity_at = now()
    WHERE id = ${id}::uuid AND removed_at IS NULL`) === 1
}

/** What the name of a downloaded file needs. Also for an upload that admin has not published yet */
export async function findNameFacts(tx: Tx, fileId: string) {
  const subject = { select: { name: true } } as const
  const file = await tx.bookFile.findUnique({
    where: { id: fileId },
    select: { edition: { select: { title: true, subject, startYear: { select: { startDate: true, endDate: true } } } } },
  })
  if (file) return file.edition
  const upload = await tx.bookUpload.findUnique({ where: { id: fileId }, select: { subject } })
  return upload && { title: null, subject: upload.subject, startYear: null }
}

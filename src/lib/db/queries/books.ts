import type { Prisma } from '@/generated/prisma/client'
import type { Day } from '@/lib/academics'
import { fromColumn } from '@/lib/academics/calendar'
import type { Edition } from '@/lib/books/editions'
import { unlessGone } from '@/lib/db/unless-gone'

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

/** With the facts that a change needs. Only for the operations of admin */
export const findFullFile = (tx: Tx, id: string) =>
  tx.bookFile.findUnique({ where: { id }, include: { edition: { select: { id: true, subjectId: true, startYearId: true } } } })

/** An upload whose check is complete, and that nobody published or removed. Only admin may see it */
export async function findCheckedUpload(tx: Tx, id: string) {
  const upload = await tx.bookUpload.findFirst({
    where: { id, removedAt: null },
    select: { id: true, sizeBytes: true, pageCount: true, pagesReady: true },
  })
  if (!upload || upload.pageCount === null || upload.pagesReady !== upload.pageCount) return null
  return { id: upload.id, sizeBytes: upload.sizeBytes, pageCount: upload.pageCount }
}

/** For the name of a download. Also for an upload that admin has not published yet. Null: no such file */
export async function findNameFacts(tx: Tx, fileId: string) {
  const subject = { select: { name: true } } as const
  const file = await tx.bookFile.findUnique({
    where: { id: fileId },
    select: { edition: { select: { title: true, subject, startYear: { select: { startDate: true, endDate: true } } } } },
  })
  if (file) {
    const { title, startYear } = file.edition
    const year = startYear && { startDate: fromColumn(startYear.startDate), endDate: fromColumn(startYear.endDate) }
    return { title, subject: file.edition.subject.name, startYear: year }
  }
  const upload = await tx.bookUpload.findUnique({ where: { id: fileId }, select: { subject } })
  return upload && { title: null, subject: upload.subject.name, startYear: null }
}

/** The first day of each year, by its ID */
export async function yearStarts(tx: Tx, ids: string[]): Promise<Map<string, Day>> {
  const rows = await tx.academicYear.findMany({ where: { id: { in: ids } }, select: { id: true, startDate: true } })
  return new Map(rows.map((year) => [year.id, fromColumn(year.startDate)]))
}

/** The classes that have this subject, the newest year first. `yearStart` is the first day of their year */
export async function classesWithSubject(tx: Tx, subjectId: string) {
  const rows = await tx.class.findMany({
    where: { subjects: { some: { subjectId, removedAt: null } } },
    select: { id: true, name: true, studyYear: true, academicYear: { select: { startDate: true, endDate: true } } },
    orderBy: [{ academicYear: { startDate: 'desc' } }, { studyYear: 'asc' }, { name: 'asc' }],
  })
  return rows.map(({ academicYear, ...c }) => ({
    ...c, yearStart: fromColumn(academicYear.startDate), yearEnd: fromColumn(academicYear.endDate),
  }))
}

export async function subjectOfEdition(tx: Tx, editionId: string): Promise<string | null> {
  const edition = await tx.bookEdition.findUnique({ where: { id: editionId }, select: { subjectId: true } })
  return edition && edition.subjectId
}

// ---- The last page. Only for the user of the session (9.14) ----

export async function findPosition(tx: Tx, userId: string, editionId: string): Promise<number | null> {
  const position = await tx.readingPosition.findUnique({
    where: { userId_editionId: { userId, editionId } }, select: { page: true },
  })
  return position && position.page
}

export async function savePosition(tx: Tx, { userId, editionId, page }: { userId: string; editionId: string; page: number }) {
  await tx.readingPosition.upsert({
    where: { userId_editionId: { userId, editionId } }, create: { userId, editionId, page }, update: { page },
  })
}

// ---- Uploads that are not published yet ----

/** Null: nobody can use it any more, because it was published, cancelled, refused or cleaned up */
export const findUpload = (tx: Tx, id: string) => tx.bookUpload.findFirst({ where: { id, removedAt: null } })

/** With its parts in order */
export const findUploadWithParts = (tx: Tx, id: string) =>
  tx.bookUpload.findFirst({ where: { id, removedAt: null }, include: { parts: { orderBy: { part: 'asc' } } } })

export async function subjectExists(tx: Tx, id: string): Promise<boolean> {
  return (await tx.subject.count({ where: { id } })) === 1
}

/** False: the subject was deleted a moment ago */
export async function createUpload(tx: Tx, data: Prisma.BookUploadUncheckedCreateInput): Promise<boolean> {
  return (await unlessGone(tx.bookUpload.create({ data, select: { id: true } }))) !== null
}

type UploadChange = Partial<{ storageUploadId: string | null; contentHash: string }>

/** Every change counts as activity, so the cleanup leaves a running upload alone. False: it is not usable any more */
export async function saveUpload(tx: Tx, id: string, now: Date, data: UploadChange = {}): Promise<boolean> {
  const { count } = await tx.bookUpload.updateMany({ where: { id, removedAt: null }, data: { ...data, lastActivityAt: now } })
  return count === 1
}

/** A part that was sent again replaces the old one */
export async function saveUploadPart(tx: Tx, uploadId: string, part: number, data: { etag: string; sha256: string }) {
  await tx.bookUploadPart.upsert({
    where: { uploadId_part: { uploadId, part } }, create: { uploadId, part, ...data }, update: data,
  })
}

/** The higher numbers win when two steps overlap. False: the upload is not usable any more */
export async function saveCheckProgress(
  tx: Tx, id: string, now: Date, progress: { pageCount: number; pagesReady: number; pagesBytes: number }
): Promise<boolean> {
  const { pageCount, pagesReady, pagesBytes } = progress
  const count = await tx.$executeRaw`
    UPDATE book_uploads
    SET page_count = ${pageCount}, pages_ready = greatest(pages_ready, ${pagesReady}),
      pages_bytes = greatest(pages_bytes, ${pagesBytes}), last_activity_at = ${now}
    WHERE id = ${id}::uuid AND removed_at IS NULL`
  return count === 1
}

/**
 * True: nobody can ever publish this upload, so its files may be deleted. A published upload has no row either,
 * and its files must stay. Looks at the row first: publishing deletes the row and adds the file in one transaction.
 */
export async function isAbandoned(tx: Tx, id: string): Promise<boolean> {
  if (await findUpload(tx, id)) return false
  return (await tx.bookFile.count({ where: { id } })) === 0
}

/**
 * An upload that is ready to be published. Locks its row, so that nobody can remove it before the transaction ends.
 * Looks at the row again after the wait, because it can have been removed meanwhile.
 */
export async function lockReadyUpload(tx: Tx, id: string, activeSince: Date) {
  await tx.$queryRaw`SELECT 1 FROM book_uploads WHERE id = ${id}::uuid FOR UPDATE`
  const upload = await tx.bookUpload.findFirst({ where: { id, removedAt: null, lastActivityAt: { gt: activeSince } } })
  if (!upload || upload.contentHash === null || upload.pageCount === null) return null
  const { contentHash, pageCount } = upload
  return upload.pagesReady === pageCount ? { ...upload, contentHash, pageCount } : null
}

/**
 * Marks an upload as removed. False: another request published or removed it before.
 * `idleSince`: only when nothing happened since this moment.
 */
export async function claimRemoval(tx: Tx, id: string, now: Date, idleSince?: Date): Promise<boolean> {
  const { count } = await tx.bookUpload.updateMany({
    where: { id, removedAt: null, ...(idleSince && { lastActivityAt: { lte: idleSince } }) },
    data: { removedAt: now },
  })
  return count === 1
}

/** Uploads without activity since this moment, and the ones whose removal did not finish */
export const findUploadsToRemove = (tx: Tx, idleSince: Date) =>
  tx.bookUpload.findMany({
    where: { OR: [{ removedAt: { not: null } }, { lastActivityAt: { lte: idleSince } }] },
    select: { id: true, removedAt: true },
    orderBy: { lastActivityAt: 'asc' },
  })

/** An upload that claimRemoval() marked. Its files may still exist */
export const findRemovedUpload = (tx: Tx, id: string) =>
  tx.bookUpload.findFirst({ where: { id, removedAt: { not: null } }, select: { storageUploadId: true, pageCount: true } })

export async function deleteRemovedUpload(tx: Tx, id: string): Promise<void> {
  await tx.bookUpload.deleteMany({ where: { id, removedAt: { not: null } } })
}

// ---- Changes. Only for operations inside runChange() ----

export async function addEdition(
  tx: Tx,
  edition: { id: string; subjectId: string; startYearId: string | null; title: string | null },
  file: Omit<Prisma.BookFileUncheckedCreateInput, 'editionId'>
): Promise<void> {
  await tx.bookEdition.create({ data: { ...edition, currentFileId: file.id }, select: { id: true } })
  await tx.bookFile.create({ data: { ...file, editionId: edition.id }, select: { id: true } })
}

export async function addFile(tx: Tx, data: Prisma.BookFileUncheckedCreateInput): Promise<void> {
  await tx.bookFile.create({ data, select: { id: true } })
}

type EditionChange = Partial<{ currentFileId: string; title: string | null; startYearId: string | null; hiddenAt: Date | null }>

export async function changeEdition(tx: Tx, id: string, data: EditionChange): Promise<void> {
  await tx.bookEdition.update({ where: { id }, data, select: { id: true } })
}

/** After publishing. The records of the parts go with it, and the files stay */
export async function deletePublishedUpload(tx: Tx, id: string): Promise<void> {
  await tx.bookUpload.delete({ where: { id }, select: { id: true } })
}

import type { Prisma } from '@/generated/prisma/client'
import { containing } from './like'

type Tx = Prisma.TransactionClient

// What the lists of books read: the admin pages, whose caller has checked that the user is an admin,
// and the lists of a reader, whose subjects come from bookPlaces(). No storage key and no content hash is selected

const FILE = { id: true, originalName: true, pageCount: true, sizeBytes: true, uploadedAt: true } as const
const START = { select: { id: true, startDate: true, endDate: true } } as const

export async function findSubjectsWithBooks(
  tx: Tx,
  { search, missingOnly, skip, take }: { search: string; missingOnly: boolean; skip: number; take: number }
) {
  const where: Prisma.SubjectWhereInput = {
    ...(search && { searchName: containing(search) }),
    ...(missingOnly && { bookEditions: { none: {} } }),
  }
  const total = await tx.subject.count({ where })
  const rows = await tx.subject.findMany({
    where,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    skip,
    take,
    select: {
      id: true, name: true, stoppedAt: true,
      bookEditions: { select: { startYear: START, currentFile: { select: FILE } } },
    },
  })
  return { total, rows }
}

export const findSubjectName = (tx: Tx, id: string) =>
  tx.subject.findUnique({ where: { id }, select: { id: true, name: true } })

export const findEditionFiles = (tx: Tx, subjectId: string) =>
  tx.bookEdition.findMany({
    where: { subjectId },
    select: {
      id: true, title: true, hiddenAt: true, currentFileId: true, startYear: START,
      files: { orderBy: { createdAt: 'desc' }, select: { ...FILE, uploadedBy: { select: { fullName: true } } } },
    },
  })

/** Uploads that are checked and that nobody published or removed. `activeSince`: older ones are about to be removed */
export async function findWaitingUploads(tx: Tx, subjectId: string, activeSince: Date) {
  const uploads = await tx.bookUpload.findMany({
    where: { subjectId, removedAt: null, contentHash: { not: null }, lastActivityAt: { gt: activeSince } },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, originalName: true, sizeBytes: true, pageCount: true, pagesReady: true, createdAt: true,
      uploadedBy: { select: { fullName: true } },
    },
  })
  return uploads.flatMap(({ pageCount, pagesReady, ...upload }) =>
    pageCount !== null && pagesReady === pageCount ? [{ ...upload, pageCount }] : []
  )
}

export const findSubjectNames = (tx: Tx, ids: string[]) =>
  tx.subject.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })

export const findFileSizes = (tx: Tx, ids: string[]) =>
  tx.bookFile.findMany({ where: { id: { in: ids } }, select: { id: true, sizeBytes: true, pageCount: true } })

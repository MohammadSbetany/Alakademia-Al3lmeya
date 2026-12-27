import { yearName } from '@/lib/academics'
import { fromColumn } from '@/lib/academics/calendar'
import { bookVersion, UPLOAD_LIFETIME_MS } from '@/lib/books'
import { megabytes } from '@/lib/books/form-rules'
import { db } from '@/lib/db'
import { findYears } from '@/lib/db/queries/academic-lists'
import { findEditionFiles, findSubjectName, findWaitingUploads } from '@/lib/db/queries/book-pages'
import { editionsOf } from '@/lib/db/queries/books'
import { formatDate } from '@/lib/i18n'
import { newestFirst } from './list'

type FileRow = { id: string; originalName: string; pageCount: number; sizeBytes: number }

/** A file as the page shows it. All texts are made on the server, so the browser needs no time zone */
const shownFile = ({ id, originalName, pageCount, sizeBytes }: FileRow, at: Date, by: string) =>
  ({ id, name: originalName, pageCount, megabytes: megabytes(sizeBytes), uploadedOn: formatDate(at), uploadedBy: by })

export type ShownFile = ReturnType<typeof shownFile>
export type ShownEdition = {
  id: string
  /** Null: the standard title with the name of the subject */
  title: string | null
  /** Both null: the first edition */
  startYearId: string | null
  startYear: string | null
  hidden: boolean
  currentFileId: string
  /** The current one first, then the newest */
  files: ShownFile[]
}

/** Everything about the book of one subject. Null: no such subject */
export async function subjectBook(subjectId: string, now = new Date()) {
  const subject = await findSubjectName(db, subjectId)
  if (!subject) return null
  // First: a change between these queries then makes the version too old, never too new (13.6)
  const version = bookVersion(await editionsOf(db, [subjectId]))
  const rows = await findEditionFiles(db, subjectId)
  const waiting = await findWaitingUploads(db, subjectId, new Date(now.getTime() - UPLOAD_LIFETIME_MS))
  const years = await findYears(db)

  const editions = newestFirst(rows).map(({ id, title, hiddenAt, currentFileId, startYear, files }): ShownEdition => ({
    id,
    title,
    startYearId: startYear?.id ?? null,
    startYear: startYear && yearName({
      startDate: fromColumn(startYear.startDate), endDate: fromColumn(startYear.endDate),
    }),
    hidden: hiddenAt !== null,
    currentFileId,
    files: [...files]
      .sort((a, b) => Number(b.id === currentFileId) - Number(a.id === currentFileId))
      .map((file) => shownFile(file, file.uploadedAt, file.uploadedBy.fullName)),
  }))

  return {
    subject,
    version,
    editions,
    waiting: waiting.map((upload) => shownFile(upload, upload.createdAt, upload.uploadedBy.fullName)),
    years: years.map((year) => ({ id: year.id, name: yearName(year) })),
  }
}

export type SubjectBook = NonNullable<Awaited<ReturnType<typeof subjectBook>>>

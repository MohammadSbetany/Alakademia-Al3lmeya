import { db } from '@/lib/db'
import { findSubjectsWithBooks } from '@/lib/db/queries/book-pages'

export const BOOKS_PAGE_SIZE = 20

export type BookListRow = {
  subjectId: string
  name: string
  stopped: boolean
  /** Of the newest edition. Null: no book yet */
  book: { pageCount: number; sizeBytes: number; uploadedAt: Date } | null
}

/** Newest first: the latest start year, and the first edition last */
export const newestFirst = <E extends { startYear: { startDate: Date } | null }>(editions: E[]): E[] =>
  [...editions].sort((a, b) => (b.startYear?.startDate.getTime() ?? 0) - (a.startYear?.startDate.getTime() ?? 0))

export async function adminBooks(input: { search: string; missingOnly: boolean; page: number }) {
  const { search, missingOnly } = input
  const find = (page: number) =>
    findSubjectsWithBooks(db, { search, missingOnly, skip: (page - 1) * BOOKS_PAGE_SIZE, take: BOOKS_PAGE_SIZE })
  let page = input.page
  let { total, rows } = await find(page)
  const pages = Math.max(1, Math.ceil(total / BOOKS_PAGE_SIZE))
  // A page behind the end, for example an old address: the last one
  if (page > pages) ({ total, rows } = await find((page = pages)))
  return {
    total,
    page,
    pages,
    rows: rows.map(({ id, name, stoppedAt, bookEditions }): BookListRow => {
      const newest = newestFirst(bookEditions)[0]?.currentFile
      return {
        subjectId: id,
        name,
        stopped: stoppedAt !== null,
        book: newest ? { pageCount: newest.pageCount, sizeBytes: newest.sizeBytes, uploadedAt: newest.uploadedAt } : null,
      }
    }),
  }
}

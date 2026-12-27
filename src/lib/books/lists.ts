import { yearName } from '@/lib/academics'
import { db } from '@/lib/db'
import { findYears } from '@/lib/db/queries/academic-lists'
import { findFileSizes, findSubjectNames } from '@/lib/db/queries/book-pages'
import { editionsOf } from '@/lib/db/queries/books'
import { bookPlaces, type Reader } from './access'
import { editionFor } from './editions'

/** One subject of a reader in one academic year, with its book. Only from bookPlaces(), so never a refused book */
export type MyBook = { subject: string; year: string } & (
  | { state: 'missing' }
  | { state: 'hidden' }
  /** `title`: null for the standard title with the name of the subject */
  | { state: 'ready'; editionId: string; fileId: string; title: string | null; pageCount: number; sizeBytes: number }
)

/** Each subject once per year (8.3): the newest year first, then by name */
export async function myBooks(user: Reader): Promise<MyBook[]> {
  const places = await bookPlaces(user)
  if (places.length === 0) return []
  const unique = [...new Map(places.map((place) => [`${place.subjectId} ${place.yearStart}`, place])).values()]
  const subjectIds = [...new Set(unique.map((place) => place.subjectId))]

  const editions = await editionsOf(db, subjectIds)
  const names = new Map((await findSubjectNames(db, subjectIds)).map((s) => [s.id, s.name]))
  const files = new Map((await findFileSizes(db, editions.map((e) => e.currentFileId))).map((f) => [f.id, f]))
  const years = new Map((await findYears(db)).map((year) => [year.startDate, yearName(year)]))

  return unique
    .map((place) => ({ ...place, subject: names.get(place.subjectId)!, year: years.get(place.yearStart)! }))
    .sort((a, b) => b.yearStart.localeCompare(a.yearStart) || a.subject.localeCompare(b.subject, 'ar'))
    .map(({ subjectId, yearStart, subject, year }): MyBook => {
      const edition = editionFor(editions.filter((e) => e.subjectId === subjectId), yearStart)
      if (!edition) return { subject, year, state: 'missing' }
      if (edition.hiddenAt) return { subject, year, state: 'hidden' }
      const { pageCount, sizeBytes } = files.get(edition.currentFileId)!
      return {
        subject, year, state: 'ready',
        editionId: edition.id, fileId: edition.currentFileId, title: edition.title, pageCount, sizeBytes,
      }
    })
}

/**
 * For the pages that show a subject by its name and its year, which are both unique. Undefined: the user may
 * not read a book there, so the page shows nothing about it
 */
export async function bookFinder(user: Reader): Promise<(subject: string, year: string) => MyBook | undefined> {
  const books = new Map((await myBooks(user)).map((book) => [`${book.year} ${book.subject}`, book]))
  return (subject, year) => books.get(`${year} ${subject}`)
}

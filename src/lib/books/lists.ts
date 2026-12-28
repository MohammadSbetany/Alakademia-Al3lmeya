import { compareArabic } from '@/lib/arabic'
import { getStudentClasses, yearName, type StudentClass } from '@/lib/academics'
import { db } from '@/lib/db'
import { findYears } from '@/lib/db/queries/academic-lists'
import { findFileSizes, findSubjectNames } from '@/lib/db/queries/book-pages'
import { editionsOf } from '@/lib/db/queries/books'
import { bookPlaces, type Place, type Reader } from './access'
import { editionFor } from './editions'

/** One subject of a reader in one academic year, with its book. Only from bookPlaces(), so never a refused book */
export type MyBook = { subject: string; year: string } & (
  | { state: 'missing' }
  | { state: 'hidden' }
  /** `title`: null for the standard title with the name of the subject */
  | { state: 'ready'; editionId: string; fileId: string; title: string | null; pageCount: number; sizeBytes: number }
)

/** Each place with its book: the newest year first, then by the name of the subject */
async function withBooks(places: Place[]): Promise<{ classId: string | null; book: MyBook }[]> {
  const subjectIds = [...new Set(places.map((place) => place.subjectId))]

  const editions = await editionsOf(db, subjectIds)
  const names = new Map((await findSubjectNames(db, subjectIds)).map((s) => [s.id, s.name]))
  const files = new Map((await findFileSizes(db, editions.map((e) => e.currentFileId))).map((f) => [f.id, f]))
  const years = new Map((await findYears(db)).map((year) => [year.startDate, yearName(year)]))

  return places
    .map((place) => ({ ...place, subject: names.get(place.subjectId)!, year: years.get(place.yearStart)! }))
    .sort((a, b) => b.yearStart.localeCompare(a.yearStart) || compareArabic(a.subject, b.subject))
    .map(({ subjectId, yearStart, classId, subject, year }) => {
      const edition = editionFor(editions.filter((e) => e.subjectId === subjectId), yearStart)
      if (!edition) return { classId, book: { subject, year, state: 'missing' } }
      if (edition.hiddenAt) return { classId, book: { subject, year, state: 'hidden' } }
      const { pageCount, sizeBytes } = files.get(edition.currentFileId)!
      const { id: editionId, currentFileId: fileId, title } = edition
      return { classId, book: { subject, year, state: 'ready', editionId, fileId, title, pageCount, sizeBytes } }
    })
}

/** Each subject once per year (8.3) */
export async function myBooks(user: Reader): Promise<MyBook[]> {
  const places = await bookPlaces(user)
  if (places.length === 0) return []
  const unique = new Map(places.map((place) => [`${place.subjectId} ${place.yearStart}`, place]))
  return (await withBooks([...unique.values()])).map(({ book }) => book)
}

export type ClassBooks = Pick<StudentClass, 'id' | 'name' | 'studyYear' | 'year' | 'label'> & { books: MyBook[] }

/** The books of each class of the student: current classes first, then the newest year (8.2). No class without subjects */
export async function studentBooks(user: Reader): Promise<ClassBooks[]> {
  const places = await bookPlaces(user)
  if (places.length === 0) return []
  const byClass = Map.groupBy(await withBooks(places), ({ classId }) => classId)
  const classes = (await getStudentClasses(user.id)).flatMap(({ id, name, studyYear, year, label }) => {
    const books = byClass.get(id)?.map(({ book }) => book)
    return books ? [{ id, name, studyYear, year, label, books }] : []
  })
  // They come with the newest year first, and sorting keeps that order
  return classes.sort((a, b) => Number(b.label === 'CURRENT') - Number(a.label === 'CURRENT'))
}

/**
 * For the pages that show a subject by its name and its year, which are both unique. Undefined: the user may
 * not read a book there, so the page shows nothing about it
 */
export async function bookFinder(user: Reader): Promise<(subject: string, year: string) => MyBook | undefined> {
  const books = new Map((await myBooks(user)).map((book) => [`${book.year} ${book.subject}`, book]))
  return (subject, year) => books.get(`${year} ${subject}`)
}

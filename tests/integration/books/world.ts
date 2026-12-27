import { randomUUID } from 'node:crypto'
import { expect } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { bookVersion } from '@/lib/books'
import { db } from '@/lib/db'
import { editionsOf } from '@/lib/db/queries/books'
import { at, klass, subject, user } from '../academics/world'
import { logInAs } from '../setup/log-in'

// Creates rows of books directly, without the operations. Subjects, years and classes come from academics/world.ts.

let admin: Promise<string> | undefined
/** The admin who uploaded all files of this test file */
export const uploader = () => (admin ??= user('ADMIN'))

const fileData = async (editionId: string, data: Partial<Prisma.BookFileUncheckedCreateInput>) => ({
  id: randomUUID(),
  editionId,
  originalName: 'book.pdf',
  sizeBytes: 1000,
  pageCount: 3,
  contentHash: 'hash',
  uploadedById: await uploader(),
  uploadedAt: new Date(),
  ...data,
})

/** An edition with its first file, in one transaction, as publishing does it. Without a year, the first edition */
export async function newEdition(subjectId: string, data: Partial<Prisma.BookEditionUncheckedCreateInput> = {}) {
  const [id, fileId] = [randomUUID(), randomUUID()]
  const file = await fileData(id, { id: fileId })
  await db.$transaction([
    db.bookEdition.create({ data: { id, subjectId, currentFileId: fileId, ...data } }),
    db.bookFile.create({ data: file }),
  ])
  return { id, fileId, subjectId }
}

export async function newFile(editionId: string, data: Partial<Prisma.BookFileUncheckedCreateInput> = {}) {
  return db.bookFile.create({ data: await fileData(editionId, data) })
}

/** A new current file for the edition. The old one stays */
export async function replaceFile(editionId: string, data: Partial<Prisma.BookFileUncheckedCreateInput> = {}): Promise<string> {
  const { id } = await newFile(editionId, data)
  await db.bookEdition.update({ where: { id: editionId }, data: { currentFileId: id } })
  return id
}

/** Without more data, an upload that just started */
export async function newUpload(subjectId: string, data: Partial<Prisma.BookUploadUncheckedCreateInput> = {}) {
  return db.bookUpload.create({
    data: {
      id: randomUUID(), subjectId, uploadedById: await uploader(), originalName: 'book.pdf', sizeBytes: 1000,
      lastActivityAt: new Date(), ...data,
    },
  })
}

/** Gives the teacher the offering, or an assignment that ended already */
export async function teach(teacherId: string, offeringId: string, ended = false) {
  const day = new Date('2030-09-10')
  const startedById = await uploader()
  const end = ended ? { endedOn: day, endedById: startedById } : {}
  await db.teacherAssignment.create({ data: { teacherId, offeringId, startedById, startedOn: day, ...end } })
}

let bookCount = 0

/** A new subject with its book, and an offering of the year that has this subject */
export async function newBook(yearId: string, data: Partial<Prisma.BookEditionUncheckedCreateInput> = {}) {
  const name = `كتاب ${++bookCount}`
  const { all } = await klass(yearId, 1, [`${name}@1`])
  return { ...(await newEdition(await subject(name), data)), name, offeringId: all[0] }
}

/** The next requests come from a teacher of this book. The file needs next-mocks */
export async function logInAsTeacherOf({ offeringId }: { offeringId: string }) {
  const teacher = await logInAs('TEACHER')
  await teach(teacher.id, offeringId)
  return teacher
}

/** An upload whose check is complete, so it can be published */
export const readyUpload = (subjectId: string, data: Partial<Prisma.BookUploadUncheckedCreateInput> = {}) =>
  newUpload(subjectId, {
    pageCount: 3, pagesReady: 3, contentHash: randomUUID(), parts: { create: { part: 1, etag: 'e', sha256: 's' } }, ...data,
  })

/** The admin, on the day of the uploads above */
export const today = async () => at(await uploader(), new Date().toISOString().slice(0, 10))

/** What the page of the subject would send */
export const versionOf = async (subjectId: string) => bookVersion(await editionsOf(db, [subjectId]))

/** Everything that a change of a book can touch */
const bookRows = async () => ({
  editions: await db.bookEdition.findMany({ orderBy: { id: 'asc' } }),
  files: await db.bookFile.findMany({ orderBy: { id: 'asc' } }),
  uploads: await db.bookUpload.findMany({ orderBy: { id: 'asc' } }),
  parts: await db.bookUploadPart.findMany({ orderBy: [{ uploadId: 'asc' }, { part: 'asc' }] }),
  audit: await db.auditLog.findMany({ orderBy: { id: 'asc' } }),
})

/** Runs something that must not change any book, and returns its answer */
export async function booksUnchanged<T>(run: () => Promise<T>): Promise<T> {
  const before = await bookRows()
  const answer = await run()
  expect(await bookRows()).toEqual(before)
  return answer
}

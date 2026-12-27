import { randomUUID } from 'node:crypto'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { user } from '../academics/world'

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
export async function replaceFile(editionId: string): Promise<string> {
  const { id } = await newFile(editionId)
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

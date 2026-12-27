import { bookVersion, checkUpload, finishUpload, publishUpload, savePart, startUpload } from '@/lib/books'
import { db } from '@/lib/db'
import { editionsOf } from '@/lib/db/queries/books'
import { PART_BYTES } from '@/lib/storage'
import { testPdf } from '../test-pdf'
import { as, done, type World } from './tools'

/** A small generated book, published as the pages of admin do it */
export async function seedBook({ now, people: { admin }, fiqh: { subjectId } }: World): Promise<void> {
  if ((await editionsOf(db, [subjectId])).length > 0) return
  const file = testPdf({ pages: 12 })
  const { uploadId } = await done(() =>
    startUpload(admin.id, { subjectId, fileName: 'sample-book.pdf', sizeBytes: file.length })
  )
  for (let part = 1; (part - 1) * PART_BYTES < file.length; part++) {
    const bytes = new Uint8Array(file.subarray((part - 1) * PART_BYTES, part * PART_BYTES))
    await done(() => savePart(uploadId, part, bytes))
  }
  await done(() => finishUpload(uploadId))
  let checked
  do checked = await done(() => checkUpload(uploadId))
  while (checked.pagesReady < checked.pageCount)
  const version = bookVersion(await editionsOf(db, [subjectId]))
  const target = { kind: 'first' as const, title: null }
  await done(() => publishUpload(as(admin, now), { subjectId, version, uploadId, target }))
}

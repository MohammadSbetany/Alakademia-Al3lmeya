import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { originalKey, publishUpload, UPLOAD_LIFETIME_MS, type Target } from '@/lib/books'
import { db } from '@/lib/db'
import { bookStorage } from '@/lib/storage'
import { codes, entriesOf, subject, year } from '../academics/world'
import { itIsASafeChange } from './standard-tests'
import { booksUnchanged, newEdition, newUpload, readyUpload, storeOriginal, today, uploader, versionOf } from './world'

let year2030: string
let year2031: string
beforeAll(async () => {
  year2030 = await year(2030)
  year2031 = await year(2031)
})

let count = 0
const newSubject = () => subject(`مادة ${++count}`)
const FIRST: Target = { kind: 'first', title: null }

async function publish(subjectId: string, uploadId: string, target: Target, version?: string) {
  return publishUpload(await today(), { subjectId, uploadId, target, version: version ?? (await versionOf(subjectId)) })
}
const refuses = async (...input: Parameters<typeof publish>) => codes(await booksUnchanged(() => publish(...input)))
const editionsOfSubject = (subjectId: string) =>
  db.bookEdition.findMany({ where: { subjectId }, include: { files: { orderBy: { createdAt: 'asc' } } }, orderBy: { createdAt: 'asc' } })

describe('publishing the first book', () => {
  it('makes an edition for all classes, and writes the entry', async () => {
    const subjectId = await newSubject()
    const upload = await readyUpload(subjectId, { originalName: 'كتاب الفقه.pdf', sizeBytes: 5_000, contentHash: 'h1' })
    const { data, entries } = await entriesOf(() => publish(subjectId, upload.id, { kind: 'first', title: 'الفقه الميسر' }))
    expect(data).toEqual({ success: true, data: { fileId: upload.id } })
    const [edition, ...others] = await editionsOfSubject(subjectId)
    expect(others).toEqual([])
    expect(edition).toMatchObject({ startYearId: null, title: 'الفقه الميسر', hiddenAt: null, currentFileId: upload.id })
    expect(edition.files).toEqual([expect.objectContaining({
      id: upload.id, originalName: 'كتاب الفقه.pdf', sizeBytes: 5_000, pageCount: 3, contentHash: 'h1',
      uploadedById: await uploader(), uploadedAt: upload.createdAt,
    })])
    expect(entries).toEqual([{
      userId: await uploader(),
      action: 'book_published',
      details: {
        subjectId, editionId: edition.id, old: null,
        new: { id: upload.id, name: 'كتاب الفقه.pdf', sizeBytes: 5_000, pageCount: 3, startYearId: null, title: 'الفقه الميسر' },
      },
    }])
    expect(await db.bookUpload.count({ where: { id: upload.id } })).toBe(0)
    expect(await db.bookUploadPart.count({ where: { uploadId: upload.id } })).toBe(0)
  })

  itIsASafeChange(async () => {
    const subjectId = await newSubject()
    const { id: uploadId } = await readyUpload(subjectId)
    return { subjectId, change: (ctx, version) => publishUpload(ctx, { subjectId, version, uploadId, target: FIRST }) }
  })

  it('is refused when the file is missing or cut in the storage, and works when it is back', async () => {
    const subjectId = await newSubject()
    const { id } = await readyUpload(subjectId)
    await bookStorage().remove(originalKey(id))
    expect(await refuses(subjectId, id, FIRST)).toBe('books.damaged')
    await storeOriginal(id, 999)
    expect(await refuses(subjectId, id, FIRST)).toBe('books.damaged')
    await storeOriginal(id)
    expect(codes(await publish(subjectId, id, FIRST))).toBe('saved')
  })

  it('is refused when the subject has a book', async () => {
    const { subjectId } = await newEdition(await newSubject())
    expect(await refuses(subjectId, (await readyUpload(subjectId)).id, FIRST)).toBe('academics.staleData')
  })

  it('hides a long number of a name in the entry only', async () => {
    const subjectId = await newSubject()
    const { id } = await readyUpload(subjectId, { originalName: 'scan 0599123456.pdf' })
    const { entries } = await entriesOf(() => publish(subjectId, id, { kind: 'first', title: 'كتاب 900123456' }))
    expect(entries).toMatchObject([{ details: { new: { name: 'scan ….pdf', title: 'كتاب …' } } }])
    expect(await editionsOfSubject(subjectId)).toMatchObject([{ title: 'كتاب 900123456', files: [{ originalName: 'scan 0599123456.pdf' }] }])
  })
})

describe('replacing the file', () => {
  it('uses the new file, keeps the old one, and writes both into the entry', async () => {
    const edition = await newEdition(await newSubject(), { title: 'كتاب' })
    const { subjectId } = edition
    const upload = await readyUpload(subjectId, { originalName: 'new.pdf', sizeBytes: 7 })
    // Until now the old file is the book (4.14)
    expect(await editionsOfSubject(subjectId)).toMatchObject([{ currentFileId: edition.fileId }])
    const { data, entries } = await entriesOf(() => publish(subjectId, upload.id, { kind: 'replace', editionId: edition.id }))
    expect(codes(data)).toBe('saved')
    const [after] = await editionsOfSubject(subjectId)
    expect(after).toMatchObject({ id: edition.id, title: 'كتاب', startYearId: null, currentFileId: upload.id })
    expect(after.files.map(({ id }) => id).sort()).toEqual([edition.fileId, upload.id].sort())
    expect(entries).toEqual([{
      userId: await uploader(),
      action: 'book_file_replaced',
      details: {
        subjectId, editionId: edition.id,
        old: { id: edition.fileId, name: 'book.pdf', sizeBytes: 1000, pageCount: 3 },
        new: { id: upload.id, name: 'new.pdf', sizeBytes: 7, pageCount: 3 },
      },
    }])
  })

  itIsASafeChange(async () => {
    const { subjectId, id: editionId } = await newEdition(await newSubject())
    const { id: uploadId } = await readyUpload(subjectId)
    return { subjectId, change: (ctx, version) => publishUpload(ctx, { subjectId, version, uploadId, target: { kind: 'replace', editionId } }) }
  })

  it('refuses the file that is current already, and keeps the upload', async () => {
    const { subjectId, id: editionId } = await newEdition(await newSubject())
    const { id } = await readyUpload(subjectId, { contentHash: 'hash' }) // As in newEdition()
    expect(await refuses(subjectId, id, { kind: 'replace', editionId })).toBe('books.sameFile')
    // The same file may be the book of another edition
    expect(codes(await publish(subjectId, id, { kind: 'edition', startYearId: year2030, title: null }))).toBe('saved')
  })

  it('refuses an unknown edition, and the edition of another subject', async () => {
    const subjectId = await newSubject()
    await newEdition(subjectId)
    const other = await newEdition(await newSubject())
    const { id } = await readyUpload(subjectId)
    for (const editionId of [other.id, randomUUID()]) {
      expect(await refuses(subjectId, id, { kind: 'replace', editionId })).toBe('academics.staleData')
    }
  })
})

describe('adding an edition', () => {
  it('starts in the chosen year, and leaves the first edition', async () => {
    const first = await newEdition(await newSubject())
    const { subjectId } = first
    const { id } = await readyUpload(subjectId)
    const { data, entries } = await entriesOf(() => publish(subjectId, id, { kind: 'edition', startYearId: year2030, title: null }))
    expect(codes(data)).toBe('saved')
    const editions = await editionsOfSubject(subjectId)
    expect(editions).toMatchObject([
      { id: first.id, startYearId: null, currentFileId: first.fileId },
      { startYearId: year2030, title: null, currentFileId: id },
    ])
    expect(entries).toEqual([{
      userId: await uploader(),
      action: 'book_edition_added',
      details: {
        subjectId, editionId: editions[1].id, old: null,
        new: { id, name: 'book.pdf', sizeBytes: 1000, pageCount: 3, startYearId: year2030, title: null },
      },
    }])
  })

  itIsASafeChange(async () => {
    const { subjectId } = await newEdition(await newSubject())
    const { id: uploadId } = await readyUpload(subjectId)
    const target: Target = { kind: 'edition', startYearId: year2031, title: null }
    return { subjectId, change: (ctx, version) => publishUpload(ctx, { subjectId, version, uploadId, target }) }
  })

  it('refuses a year with an edition, an unknown year, and a subject without a book', async () => {
    const { subjectId } = await newEdition(await newSubject())
    await newEdition(subjectId, { startYearId: year2030 })
    const { id } = await readyUpload(subjectId)
    const edition = (startYearId: string): Target => ({ kind: 'edition', startYearId, title: null })
    expect(await booksUnchanged(() => publish(subjectId, id, edition(year2030)))).toEqual({
      success: false, error: 'books.yearTaken', field: 'startYearId',
    })
    expect(await refuses(subjectId, id, edition(randomUUID()))).toBe('academics.staleData')
    const empty = await newSubject()
    expect(await refuses(empty, (await readyUpload(empty)).id, edition(year2030))).toBe('academics.staleData')
  })
})

describe('the upload', () => {
  it.each<[string, Partial<Prisma.BookUploadUncheckedCreateInput>]>([
    ['is not checked', { pageCount: null, pagesReady: 0 }],
    ['is checked in part', { pagesReady: 2 }],
    ['is not joined', { contentHash: null }],
    ['was removed', { removedAt: new Date() }],
    ['is older than 24 hours', { lastActivityAt: new Date(Date.now() - UPLOAD_LIFETIME_MS - 24 * 60 * 60 * 1000) }],
  ])('is refused when it %s', async (_, data) => {
    const subjectId = await newSubject()
    expect(await refuses(subjectId, (await readyUpload(subjectId, data)).id, FIRST)).toBe('academics.staleData')
  })

  it('is refused for another subject, and when it does not exist', async () => {
    const subjectId = await newSubject()
    const other = await readyUpload(await newSubject())
    for (const id of [other.id, randomUUID(), (await newUpload(subjectId)).id]) {
      expect(await refuses(subjectId, id, FIRST)).toBe('academics.staleData')
    }
  })

  it('gives the same answer when the request comes again', async () => {
    const subjectId = await newSubject()
    const { id } = await readyUpload(subjectId)
    const version = await versionOf(subjectId)
    const first = await publish(subjectId, id, FIRST, version)
    expect(codes(first)).toBe('saved')
    expect(await booksUnchanged(() => publish(subjectId, id, FIRST, version))).toEqual(first)
    // But not for another subject
    expect(await refuses(await newSubject(), id, FIRST)).toBe('academics.staleData')
  })

  // Two admins see the same file that waits. The second one must not read "published" for something that did not happen
  it('says that the data changed when another admin published the file in another way (13.6)', async () => {
    const { id: editionId, subjectId } = await newEdition(await newSubject())
    const { id: otherId } = await newEdition(subjectId, { startYearId: year2030 })
    const version = await versionOf(subjectId)
    const replace = (edition: string): Target => ({ kind: 'replace', editionId: edition })
    const edition = (startYearId: string): Target => ({ kind: 'edition', startYearId, title: null })

    const { id: replaced } = await readyUpload(subjectId, { contentHash: 'another way 1' })
    expect(codes(await publish(subjectId, replaced, replace(editionId), version))).toBe('saved')
    for (const target of [edition(year2031), replace(otherId)]) {
      expect(await refuses(subjectId, replaced, target, version)).toBe('academics.staleData')
    }

    const { id: added } = await readyUpload(subjectId, { contentHash: 'another way 2' })
    const next = await versionOf(subjectId)
    expect(codes(await publish(subjectId, added, edition(year2031), next))).toBe('saved')
    expect(await refuses(subjectId, added, replace(editionId), next)).toBe('academics.staleData')
    expect(codes(await booksUnchanged(() => publish(subjectId, added, edition(year2031), next)))).toBe('saved')
  })
})

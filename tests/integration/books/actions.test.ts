import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  previewBookChange, publishBook, restoreBookFile, setBookEditionHidden, updateBookEdition,
} from '@/app/actions/books'
import { db } from '@/lib/db'
import { itIsAnAdminAction } from '../academics/action-checks'
import { codes, entriesOf, klass, subject, year } from '../academics/world'
import { logInAs } from '../setup/log-in'
import { booksUnchanged, newEdition, readyUpload, replaceFile, storeOriginal, versionOf } from './world'

// startBookUpload and cancelBookUpload are tested in upload-routes.test.ts

let yearId: string
let base: { subjectId: string; version: string }
let editionId: string
let oldFile: string
let uploadId: string
beforeAll(async () => {
  yearId = await year(2030)
  const { id, fileId, subjectId } = await newEdition(await subject('فقه'))
  editionId = id
  oldFile = fileId
  await replaceFile(id)
  await storeOriginal(oldFile)
  uploadId = (await readyUpload(subjectId)).id
  base = { subjectId, version: await versionOf(subjectId) }
})

// Runs last in each block: the tests before it have changed nothing
const nothingHappened = () =>
  it('has changed no book for them', async () => {
    expect(await versionOf(base.subjectId)).toBe(base.version)
    expect(await db.bookUpload.count({ where: { id: uploadId } })).toBe(1)
    expect(await db.auditLog.count({ where: { action: { startsWith: 'book_' } } })).toBe(0)
  })
const wrongBase = [{ subjectId: 'x' }, { version: 'x' }, { version: 'X'.repeat(64) }, { version: undefined }, { actorId: randomUUID() }]

describe('previewBookChange', () => {
  const change = () => ({ kind: 'replace', editionId })
  itIsAnAdminAction(previewBookChange, () => ({ subjectId: base.subjectId, change: change() }), [
    { subjectId: 'x' }, { change: null }, { change: { kind: 'first' } }, { change: { kind: 'replace', editionId: 'x' } },
    { change: { kind: 'edition', startYearId: 'x' } }, { change: { kind: 'replace', editionId: randomUUID(), startYearId: randomUUID() } },
  ])

  it('gives the classes, and changes nothing', async () => {
    const { id, name } = await klass(yearId, 1, ['فقه@1'])
    await logInAs('ADMIN')
    const outcome = await booksUnchanged(() => previewBookChange({ subjectId: base.subjectId, change: change() }))
    expect(outcome).toEqual({
      success: true, data: [{ id, name, studyYear: 1, yearStart: '2030-09-01', yearEnd: '2031-06-30' }],
    })
    expect(refresh).not.toHaveBeenCalled()
  })
})

describe('publishBook', () => {
  const target = () => ({ kind: 'replace', editionId })
  itIsAnAdminAction(publishBook, () => ({ ...base, uploadId, target: target() }), [
    ...wrongBase, { uploadId: '../x' }, { target: null }, { target: { kind: 'other' } },
    { target: { kind: 'replace', editionId: randomUUID(), title: 'x' } },
    { target: { kind: 'edition', startYearId: null, title: '' } },
    { target: { kind: 'edition', startYearId: randomUUID(), title: 'x'.repeat(101) } },
  ])
  nothingHappened()
})

describe('restoreBookFile', () => {
  itIsAnAdminAction(restoreBookFile, () => ({ ...base, fileId: oldFile }), [...wrongBase, { fileId: 'x' }, { editionId: randomUUID() }])
  nothingHappened()
})

describe('updateBookEdition', () => {
  itIsAnAdminAction(updateBookEdition, () => ({ ...base, editionId, title: 'كتاب', startYearId: null }), [
    ...wrongBase, { editionId: 'x' }, { title: 'x'.repeat(101) }, { title: null }, { startYearId: 'x' }, { startYearId: undefined },
  ])
  nothingHappened()
})

describe('setBookEditionHidden', () => {
  itIsAnAdminAction(setBookEditionHidden, () => ({ ...base, editionId, hidden: true }), [...wrongBase, { editionId: 'x' }, { hidden: 'true' }])
  nothingHappened()
})

describe('an admin', () => {
  it('makes every change, with the person of the session in the entry', async () => {
    const { subjectId } = base
    const capitals = editionId.toUpperCase()
    const admin = await logInAs('ADMIN')
    const steps: [string, () => Promise<Parameters<typeof codes>[0]>][] = [
      ['book_file_replaced', async () => publishBook({ ...base, uploadId, target: { kind: 'replace', editionId } })],
      ['book_file_restored', async () => restoreBookFile({ ...base, version: await versionOf(subjectId), fileId: oldFile })],
      ['book_edition_updated', async () =>
        updateBookEdition({ ...base, version: await versionOf(subjectId), editionId, title: `  ${'ب'.repeat(100)} `, startYearId: null })],
      ['book_edition_hidden', async () => setBookEditionHidden({ ...base, version: await versionOf(subjectId), editionId: capitals, hidden: true })],
      ['book_edition_added', async () => {
        const { id } = await readyUpload(subjectId)
        const target = { kind: 'edition', startYearId: yearId, title: '  ' }
        return publishBook({ ...base, version: await versionOf(subjectId), uploadId: id, target })
      }],
    ]
    for (const [action, run] of steps) {
      vi.mocked(refresh).mockClear()
      const { data, entries } = await entriesOf(run)
      expect([action, codes(data)]).toEqual([action, 'saved'])
      expect(entries).toMatchObject([{ userId: admin.id, action }])
      expect(JSON.stringify(entries)).not.toContain(capitals)
      expect(refresh).toHaveBeenCalledTimes(1)
    }
    const titles = async () =>
      (await db.bookEdition.findMany({ where: { subjectId }, orderBy: { createdAt: 'asc' } })).map((edition) => edition.title)
    expect(await titles()).toEqual(['ب'.repeat(100), null])

    // The database refuses the first two characters, and a line end could break the page and the file name
    const rename = async (title: string) =>
      updateBookEdition({ ...base, version: await versionOf(subjectId), editionId, title, startYearId: null })
    expect(codes(await rename('\0 الفقه\ud800 \n'))).toBe('saved')
    expect(await titles()).toEqual(['الفقه', null])
    expect(codes(await rename('\0'))).toBe('saved')
    expect(await titles()).toEqual([null, null])
  })
})

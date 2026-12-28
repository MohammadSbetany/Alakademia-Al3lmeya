import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { changedClasses, restoreFile, setEditionHidden, updateEdition, type PlannedChange } from '@/lib/books'
import { db } from '@/lib/db'
import { codes, entriesOf, klass, subject, year, type TestClass } from '../academics/world'
import { itIsASafeChange } from './standard-tests'
import { booksUnchanged, newEdition, newFile, replaceFile, storeOriginal, today, uploader, versionOf } from './world'

const years: string[] = []
beforeAll(async () => {
  for (const start of [2030, 2031, 2032, 2033]) years.push(await year(start))
})

let count = 0
const newSubject = () => subject(`مادة ${++count}`)
const editionOf = (id: string) => db.bookEdition.findUniqueOrThrow({ where: { id } })
/** The subject, and the version that the page has now */
const base = async (subjectId: string) => ({ subjectId, version: await versionOf(subjectId) })

describe('using an older file again', () => {
  it('makes it the current file, and keeps both', async () => {
    const { id, fileId, subjectId } = await newEdition(await newSubject())
    const newer = await replaceFile(id)
    await storeOriginal(fileId)
    const { data, entries } = await entriesOf(async () => restoreFile(await today(), { ...(await base(subjectId)), fileId }))
    expect(codes(data)).toBe('saved')
    expect((await editionOf(id)).currentFileId).toBe(fileId)
    expect(await db.bookFile.count({ where: { editionId: id } })).toBe(2)
    const file = { name: 'book.pdf', sizeBytes: 1000, pageCount: 3 }
    expect(entries).toEqual([{
      userId: await uploader(),
      action: 'book_file_restored',
      details: { subjectId, editionId: id, old: { id: newer, ...file }, new: { id: fileId, ...file } },
    }])
    // The same again changes nothing
    expect(codes(await booksUnchanged(async () => restoreFile(await today(), { ...(await base(subjectId)), fileId })))).toBe('saved')
  })

  it('refuses an unknown file and the file of another subject', async () => {
    const { subjectId } = await newEdition(await newSubject())
    const other = await newEdition(await newSubject())
    for (const fileId of [randomUUID(), other.fileId]) {
      const run = async () => restoreFile(await today(), { ...(await base(subjectId)), fileId })
      expect(codes(await booksUnchanged(run))).toBe('academics.staleData')
    }
  })

  it('refuses a file that is missing or cut in the storage, because every student would get an error', async () => {
    const { id, fileId, subjectId } = await newEdition(await newSubject())
    await replaceFile(id)
    const run = async () => restoreFile(await today(), { ...(await base(subjectId)), fileId })
    expect(codes(await booksUnchanged(run))).toBe('books.damaged')
    await storeOriginal(fileId, 999)
    expect(codes(await booksUnchanged(run))).toBe('books.damaged')
    await storeOriginal(fileId)
    expect(codes(await run())).toBe('saved')
  })

  itIsASafeChange(async () => {
    const { id, subjectId } = await newEdition(await newSubject())
    const { id: fileId } = await newFile(id)
    await storeOriginal(fileId)
    return { subjectId, change: (ctx, version) => restoreFile(ctx, { subjectId, version, fileId }) }
  })
})

describe('changing the title and the start year', () => {
  const update = async (edition: { id: string; subjectId: string }, title: string | null, startYearId: string | null) =>
    updateEdition(await today(), { ...(await base(edition.subjectId)), editionId: edition.id, title, startYearId })

  it('saves both, and writes the old and new values', async () => {
    const subjectId = await newSubject()
    await newEdition(subjectId)
    const edition = await newEdition(subjectId, { startYearId: years[1] })
    const { data, entries } = await entriesOf(() => update(edition, 'الفقه الميسر 0599123456', years[2]))
    expect(codes(data)).toBe('saved')
    expect(await editionOf(edition.id)).toMatchObject({ title: 'الفقه الميسر 0599123456', startYearId: years[2] })
    expect(entries).toEqual([{
      userId: await uploader(),
      action: 'book_edition_updated',
      details: {
        subjectId, editionId: edition.id,
        old: { title: null, startYearId: years[1] }, new: { title: 'الفقه الميسر …', startYearId: years[2] },
      },
    }])
    expect(codes(await booksUnchanged(() => update(edition, 'الفقه الميسر 0599123456', years[2])))).toBe('saved')
  })

  it('refuses a year with an edition, and an unknown year', async () => {
    const subjectId = await newSubject()
    await newEdition(subjectId, { startYearId: years[0] })
    const edition = await newEdition(subjectId, { startYearId: years[1] })
    expect(await booksUnchanged(() => update(edition, null, years[0]))).toEqual({
      success: false, error: 'books.yearTaken', field: 'startYearId',
    })
    expect(codes(await booksUnchanged(() => update(edition, null, randomUUID())))).toBe('academics.staleData')
  })

  it('never gives the first edition a year, and never takes the year of another one', async () => {
    const first = await newEdition(await newSubject())
    const second = await newEdition(first.subjectId, { startYearId: years[1] })
    expect(codes(await booksUnchanged(() => update(first, null, years[2])))).toBe('academics.staleData')
    expect(codes(await booksUnchanged(() => update(second, null, null)))).toBe('academics.staleData')
    expect(codes(await update(first, 'كتاب', null))).toBe('saved')
  })

  it('takes a title of 100 characters, and not of 101', async () => {
    const edition = await newEdition(await newSubject())
    expect(codes(await update(edition, 'ب'.repeat(100), null))).toBe('saved')
    await booksUnchanged(() => expect(update(edition, 'ب'.repeat(101), null)).rejects.toThrow())
  })

  itIsASafeChange(async () => {
    const { id: editionId, subjectId } = await newEdition(await newSubject())
    return { subjectId, change: (ctx, version) => updateEdition(ctx, { subjectId, version, editionId, title: 'كتاب', startYearId: null }) }
  })
})

describe('hiding an edition', () => {
  it('hides it and shows it again, each with an entry', async () => {
    const { id: editionId, subjectId } = await newEdition(await newSubject())
    for (const hidden of [true, false]) {
      const set = async () => setEditionHidden(await today(), { ...(await base(subjectId)), editionId, hidden })
      const { data, entries } = await entriesOf(set)
      expect(codes(data)).toBe('saved')
      expect((await editionOf(editionId)).hiddenAt !== null).toBe(hidden)
      expect(entries).toEqual([{
        userId: await uploader(),
        action: hidden ? 'book_edition_hidden' : 'book_edition_shown',
        details: { subjectId, editionId, old: { hidden: !hidden }, new: { hidden } },
      }])
      expect(codes(await booksUnchanged(set))).toBe('saved')
    }
  })

  it('refuses an edition of another subject', async () => {
    const { subjectId } = await newEdition(await newSubject())
    const other = await newEdition(await newSubject())
    const run = async () => setEditionHidden(await today(), { ...(await base(subjectId)), editionId: other.id, hidden: true })
    expect(codes(await booksUnchanged(run))).toBe('academics.staleData')
  })

  itIsASafeChange(async () => {
    const { id: editionId, subjectId } = await newEdition(await newSubject())
    return { subjectId, change: (ctx, version) => setEditionHidden(ctx, { subjectId, version, editionId, hidden: true }) }
  })
})

describe('the classes whose book changes', () => {
  let subjectId: string
  let classes: TestClass[] // One in each year
  let editions: Awaited<ReturnType<typeof newEdition>>[]
  beforeAll(async () => {
    subjectId = await subject('سيرة')
    classes = []
    for (const id of years) classes.push(await klass(id, 1, ['سيرة@1']))
    // They do not have this subject any more, or never had it
    const removed = await klass(years[0], 2, ['سيرة@2'])
    await db.classSubject.updateMany({ where: { classId: removed.id }, data: { removedAt: new Date() } })
    await klass(years[0], 3, ['نحو@1'])
    editions = [await newEdition(subjectId), await newEdition(subjectId, { startYearId: years[2], hiddenAt: new Date() })]
  })
  /** The places of the classes above, for example [2, 3] */
  const changed = async (change: PlannedChange) => {
    const outcome = await booksUnchanged(() => changedClasses(subjectId, change))
    return outcome.success ? outcome.data.map(({ id }) => classes.findIndex((c) => c.id === id)).sort() : codes(outcome)
  }

  it('are the ones of the edition for a replacement', async () => {
    expect(await changed({ kind: 'replace', editionId: editions[0].id })).toEqual([0, 1])
    expect(await changed({ kind: 'replace', editionId: editions[1].id })).toEqual([2, 3])
  })

  it('are the ones from its start until the next edition for a new edition', async () => {
    expect(await changed({ kind: 'edition', startYearId: years[1] })).toEqual([1])
    expect(await changed({ kind: 'edition', startYearId: years[3] })).toEqual([3])
  })

  it('are the ones between the two years for a move', async () => {
    const editionId = editions[1].id
    expect(await changed({ kind: 'move', editionId, startYearId: years[0] })).toEqual([0, 1])
    expect(await changed({ kind: 'move', editionId, startYearId: years[3] })).toEqual([2])
    expect(await changed({ kind: 'move', editionId, startYearId: years[2] })).toEqual([])
  })

  it('come with what the dialog shows, the newest first', async () => {
    const outcome = await changedClasses(subjectId, { kind: 'replace', editionId: editions[1].id })
    expect(outcome).toEqual({
      success: true,
      data: [
        { id: classes[3].id, name: classes[3].name, studyYear: 1, yearStart: '2033-09-01', yearEnd: '2034-06-30' },
        { id: classes[2].id, name: classes[2].name, studyYear: 1, yearStart: '2032-09-01', yearEnd: '2033-06-30' },
      ],
    })
  })

  it('are refused for a change that is not possible', async () => {
    expect(await changed({ kind: 'edition', startYearId: years[2] })).toBe('books.yearTaken')
    expect(await changed({ kind: 'edition', startYearId: randomUUID() })).toBe('academics.staleData')
    expect(await changed({ kind: 'move', editionId: editions[0].id, startYearId: years[1] })).toBe('academics.staleData')
    expect(await changed({ kind: 'replace', editionId: randomUUID() })).toBe('academics.staleData')
    const empty = await subject('مادة بلا كتاب')
    expect(codes(await changedClasses(empty, { kind: 'edition', startYearId: years[0] }))).toBe('academics.staleData')
  })
})

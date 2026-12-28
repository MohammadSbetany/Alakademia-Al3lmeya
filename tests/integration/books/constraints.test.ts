import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { MAX_PAGES_BYTES } from '@/lib/books/form-rules'
import { db } from '@/lib/db'
import { subject, user, year } from '../academics/world'
import { ownerDb } from '../setup/owner-db'
import { testDatabase } from '../setup/test-db'
import { newEdition, newFile, newUpload, uploader } from './world'

const TABLES = ['book_editions', 'book_files', 'book_upload_parts', 'book_uploads', 'reading_positions']
const MAX_BYTES = 500 * 1024 * 1024

let admin: string
let fiqh: string
let yearId: string
let first: { id: string; fileId: string }
let second: typeof first

const newPart = async (part: number) =>
  db.bookUploadPart.create({ data: { uploadId: (await newUpload(fiqh)).id, part, etag: 'etag', sha256: 'hash' } })
const newPosition = (page: number, userId = admin) =>
  db.readingPosition.create({ data: { userId, editionId: first.id, page } })
const changeTitle = (title: string | null) => db.bookEdition.update({ where: { id: first.id }, data: { title } })

beforeAll(async () => {
  admin = await uploader()
  fiqh = await subject('فقه')
  yearId = await year(2030)
  first = await newEdition(fiqh)
  second = await newEdition(fiqh, { startYearId: yearId })
})

describe('the rules in the PostgreSQL catalog', () => {
  const read = async (query: Promise<{ line: string }[]>) => (await query).map((row) => row.line).sort()

  it('has exactly the designed partial index, checks and triggers', async () => {
    expect(
      await read(db.$queryRaw`
        SELECT format('%s WHERE %s', i.indexrelid::regclass, pg_get_expr(i.indpred, i.indrelid)) AS "line"
        FROM pg_index i WHERE i.indrelid::regclass::text = ANY(${TABLES}) AND i.indpred IS NOT NULL AND i.indisunique`)
    ).toEqual(['book_editions_one_first WHERE (start_year_id IS NULL)'])
    expect(
      await read(db.$queryRaw`
        SELECT conname::text AS "line" FROM pg_constraint
        WHERE contype IN ('c', 'x') AND conrelid::regclass::text = ANY(${TABLES})`)
    ).toEqual([
      'book_editions_title', 'book_files_values', 'book_upload_parts_part', 'book_uploads_pages_bytes', 'book_uploads_values', 'reading_positions_page',
    ])
    expect(
      await read(db.$queryRaw`
        SELECT format('%s %s', tgrelid::regclass, tgname) AS "line" FROM pg_trigger
        WHERE tgname LIKE 'refuse_%' AND tgenabled = 'O' AND tgrelid::regclass::text = ANY(${TABLES})`)
    ).toEqual([
      'book_editions refuse_delete', 'book_editions refuse_new_place', 'book_editions refuse_truncate',
      'book_files refuse_delete', 'book_files refuse_truncate', 'book_files refuse_update',
    ])
  })

  it('agrees with schema.prisma, so a later migration does not remove the rules', () => {
    const args = ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code']
    const output = execFileSync(process.execPath, ['node_modules/prisma/build/index.js', ...args], {
      cwd: fileURLToPath(new URL('../../..', import.meta.url)),
      env: { ...process.env, DATABASE_URL: testDatabase().url, CHECKPOINT_DISABLE: '1' },
      encoding: 'utf8',
      stdio: 'pipe',
    })
    expect(output).toContain('No difference detected')
  })
})

describe('the editions of a subject', () => {
  it('have one first edition, and one for each year', async () => {
    await expect(newEdition(fiqh)).rejects.toMatchObject({ code: 'P2002' })
    await expect(newEdition(fiqh, { startYearId: yearId })).rejects.toMatchObject({ code: 'P2002' })
    // Another subject has its own
    const subjectId = await subject('نحو')
    await newEdition(subjectId)
    await newEdition(subjectId, { startYearId: yearId })
  })

  it('have one first edition also when two requests come at once', async () => {
    const subjectId = await subject('تفسير')
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => newEdition(subjectId)))
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    expect(await db.bookEdition.count({ where: { subjectId } })).toBe(1)
  })

  it('always have a current file, and only one of their own', async () => {
    const subjectId = await subject('سيرة')
    // Checked when the transaction ends
    const withoutFile = db.bookEdition.create({ data: { subjectId, currentFileId: randomUUID() } })
    await expect(withoutFile).rejects.toThrow()
    expect(await db.bookEdition.count({ where: { subjectId } })).toBe(0)

    const change = (currentFileId: string) => db.bookEdition.update({ where: { id: first.id }, data: { currentFileId } })
    await expect(change(second.fileId)).rejects.toThrow()
    const { id } = await newFile(first.id)
    await change(id)
    await change(first.fileId)
  })
})

describe('values', () => {
  it.each(['', ' ', ' title', 'title ', 'x'.repeat(101)])('refuses the title %j', async (title) => {
    await expect(changeTitle(title)).rejects.toThrow('book_editions_title')
  })

  it('accepts a title of 100 characters, and none', async () => {
    await changeTitle('ك'.repeat(100))
    await changeTitle(null)
  })

  // Functions, because the rows exist only when the tests run
  it.each<[string, string, () => Promise<unknown>]>([
    ['a file of 0 bytes', 'book_files_values', () => newFile(first.id, { sizeBytes: 0 })],
    ['a file above 500 MB', 'book_files_values', () => newFile(first.id, { sizeBytes: MAX_BYTES + 1 })],
    ['a file without pages', 'book_files_values', () => newFile(first.id, { pageCount: 0 })],
    ['an upload of 0 bytes', 'book_uploads_values', () => newUpload(fiqh, { sizeBytes: 0 })],
    ['an upload above 500 MB', 'book_uploads_values', () => newUpload(fiqh, { sizeBytes: MAX_BYTES + 1 })],
    ['an upload with 0 pages', 'book_uploads_values', () => newUpload(fiqh, { pageCount: 0 })],
    ['more ready pages than pages', 'book_uploads_values', () => newUpload(fiqh, { pageCount: 3, pagesReady: 4 })],
    ['ready pages before the pages are counted', 'book_uploads_values', () => newUpload(fiqh, { pagesReady: 1 })],
    ['less than 0 ready pages', 'book_uploads_values', () => newUpload(fiqh, { pageCount: 3, pagesReady: -1 })],
    ['less than 0 bytes of pages', 'book_uploads_pages_bytes', () => newUpload(fiqh, { pagesBytes: -1 })],
    ['more than 2,000 MB of pages', 'book_uploads_pages_bytes', () => newUpload(fiqh, { pagesBytes: MAX_PAGES_BYTES + 1 })],
    ['part 0', 'book_upload_parts_part', () => newPart(0)],
    ['part 101', 'book_upload_parts_part', () => newPart(101)],
    ['the position 0', 'reading_positions_page', () => newPosition(0)],
  ])('refuses %s', async (_case, constraint, run) => {
    await expect(run()).rejects.toThrow(constraint)
  })

  it('accepts the limits', async () => {
    await newFile(first.id, { sizeBytes: MAX_BYTES, pageCount: 1 })
    await newUpload(fiqh, { sizeBytes: MAX_BYTES, pageCount: 3, pagesReady: 3, pagesBytes: MAX_PAGES_BYTES })
    await newPart(1)
    await newPart(100)
  })
})

describe('history', () => {
  const REFUSED = 'History cannot be deleted or rewritten'

  it.each<[string, () => Promise<unknown>]>([
    ['UPDATE on book_files', () => ownerDb.bookFile.updateMany({ data: { pageCount: 9 } })],
    ['DELETE on book_files', () => ownerDb.bookFile.deleteMany()],
    ['DELETE on book_editions', () => ownerDb.bookEdition.deleteMany()],
    ['TRUNCATE on', () => ownerDb.$executeRaw`TRUNCATE book_files CASCADE`],
    ['TRUNCATE on', () => ownerDb.$executeRaw`TRUNCATE book_editions CASCADE`],
  ])('refuses %s', async (what, run) => {
    const read = async () => [await db.bookFile.findMany({ orderBy: { id: 'asc' } }), await db.bookEdition.findMany({ orderBy: { id: 'asc' } })]
    const before = await read()
    await expect(run()).rejects.toThrow(`${REFUSED}: ${what}`)
    expect(await read()).toEqual(before)
  })

  it('removes the parts with their upload. The position stays, because nobody deletes its user', async () => {
    const { uploadId } = await newPart(1)
    await db.bookUpload.delete({ where: { id: uploadId } })
    expect(await db.bookUploadPart.count({ where: { uploadId } })).toBe(0)

    const reader = await user('STUDENT')
    await newPosition(2, reader)
    await expect(newPosition(3, reader)).rejects.toMatchObject({ code: 'P2002' })
    await expect(ownerDb.user.delete({ where: { id: reader } })).rejects.toThrow(`${REFUSED}: DELETE on users`)
    expect(await db.readingPosition.count({ where: { userId: reader } })).toBe(1)
  })
})

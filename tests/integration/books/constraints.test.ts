import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { subject, user, year } from '../academics/world'

const TABLES = ['book_editions', 'book_files', 'book_upload_parts', 'book_uploads', 'reading_positions']
const MAX_BYTES = 500 * 1024 * 1024

let admin: string
let fiqh: string
let yearId: string
let first: { id: string; fileId: string }
let second: typeof first

const newFile = (editionId: string, data: Partial<Prisma.BookFileUncheckedCreateInput> = {}) => ({
  id: randomUUID(),
  editionId,
  originalName: 'book.pdf',
  sizeBytes: 1000,
  pageCount: 3,
  contentHash: 'hash',
  uploadedById: admin,
  uploadedAt: new Date(),
  ...data,
})

/** An edition with its first file, in one transaction, as publishing does it */
async function newEdition(data: Partial<Prisma.BookEditionUncheckedCreateInput> = {}) {
  const [id, fileId] = [randomUUID(), randomUUID()]
  await db.$transaction([
    db.bookEdition.create({ data: { id, subjectId: fiqh, currentFileId: fileId, ...data } }),
    db.bookFile.create({ data: newFile(id, { id: fileId }) }),
  ])
  return { id, fileId }
}

const newUpload = (data: Partial<Prisma.BookUploadUncheckedCreateInput> = {}) =>
  db.bookUpload.create({
    data: {
      id: randomUUID(), subjectId: fiqh, uploadedById: admin, originalName: 'book.pdf', sizeBytes: 1000,
      lastActivityAt: new Date(), ...data,
    },
  })
const newPart = async (part: number) =>
  db.bookUploadPart.create({ data: { uploadId: (await newUpload()).id, part, etag: 'etag', sha256: 'hash' } })
const newPosition = (page: number, userId = admin) =>
  db.readingPosition.create({ data: { userId, editionId: first.id, page } })
const changeTitle = (title: string | null) => db.bookEdition.update({ where: { id: first.id }, data: { title } })

beforeAll(async () => {
  admin = await user('ADMIN')
  fiqh = await subject('فقه')
  yearId = await year(2030)
  first = await newEdition()
  second = await newEdition({ startYearId: yearId })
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
      'book_editions_title', 'book_files_values', 'book_upload_parts_part', 'book_uploads_values', 'reading_positions_page',
    ])
    expect(
      await read(db.$queryRaw`
        SELECT format('%s %s', tgrelid::regclass, tgname) AS "line" FROM pg_trigger
        WHERE tgname LIKE 'refuse_%' AND tgenabled = 'O' AND tgrelid::regclass::text = ANY(${TABLES})`)
    ).toEqual([
      'book_editions refuse_delete', 'book_editions refuse_truncate',
      'book_files refuse_delete', 'book_files refuse_truncate', 'book_files refuse_update',
    ])
  })

  it('agrees with schema.prisma, so a later migration does not remove the rules', () => {
    const args = ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code']
    const output = execFileSync(process.execPath, ['node_modules/prisma/build/index.js', ...args], {
      cwd: fileURLToPath(new URL('../../..', import.meta.url)),
      env: { ...process.env, CHECKPOINT_DISABLE: '1' }, // DATABASE_URL is the test database
      encoding: 'utf8',
      stdio: 'pipe',
    })
    expect(output).toContain('No difference detected')
  })
})

describe('the editions of a subject', () => {
  it('have one first edition, and one for each year', async () => {
    await expect(newEdition()).rejects.toMatchObject({ code: 'P2002' })
    await expect(newEdition({ startYearId: yearId })).rejects.toMatchObject({ code: 'P2002' })
    // Another subject has its own
    const subjectId = await subject('نحو')
    await newEdition({ subjectId })
    await newEdition({ subjectId, startYearId: yearId })
  })

  it('have one first edition also when two requests come at once', async () => {
    const subjectId = await subject('تفسير')
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => newEdition({ subjectId })))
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
    const { id } = await db.bookFile.create({ data: newFile(first.id) })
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
    ['a file of 0 bytes', 'book_files_values', () => db.bookFile.create({ data: newFile(first.id, { sizeBytes: 0 }) })],
    ['a file above 500 MB', 'book_files_values', () => db.bookFile.create({ data: newFile(first.id, { sizeBytes: MAX_BYTES + 1 }) })],
    ['a file without pages', 'book_files_values', () => db.bookFile.create({ data: newFile(first.id, { pageCount: 0 }) })],
    ['an upload of 0 bytes', 'book_uploads_values', () => newUpload({ sizeBytes: 0 })],
    ['an upload above 500 MB', 'book_uploads_values', () => newUpload({ sizeBytes: MAX_BYTES + 1 })],
    ['an upload with 0 pages', 'book_uploads_values', () => newUpload({ pageCount: 0 })],
    ['more ready pages than pages', 'book_uploads_values', () => newUpload({ pageCount: 3, pagesReady: 4 })],
    ['ready pages before the pages are counted', 'book_uploads_values', () => newUpload({ pagesReady: 1 })],
    ['less than 0 ready pages', 'book_uploads_values', () => newUpload({ pageCount: 3, pagesReady: -1 })],
    ['part 0', 'book_upload_parts_part', () => newPart(0)],
    ['part 101', 'book_upload_parts_part', () => newPart(101)],
    ['the position 0', 'reading_positions_page', () => newPosition(0)],
  ])('refuses %s', async (_case, constraint, run) => {
    await expect(run()).rejects.toThrow(constraint)
  })

  it('accepts the limits', async () => {
    await db.bookFile.create({ data: newFile(first.id, { sizeBytes: MAX_BYTES, pageCount: 1 }) })
    await newUpload({ sizeBytes: MAX_BYTES, pageCount: 3, pagesReady: 3 })
    await newPart(1)
    await newPart(100)
  })
})

describe('history', () => {
  const REFUSED = 'History cannot be deleted or rewritten'

  it.each<[string, () => Promise<unknown>]>([
    ['UPDATE on book_files', () => db.bookFile.updateMany({ data: { pageCount: 9 } })],
    ['DELETE on book_files', () => db.bookFile.deleteMany()],
    ['DELETE on book_editions', () => db.bookEdition.deleteMany()],
    ['TRUNCATE on', () => db.$executeRaw`TRUNCATE book_files CASCADE`],
    ['TRUNCATE on', () => db.$executeRaw`TRUNCATE book_editions CASCADE`],
  ])('refuses %s', async (what, run) => {
    const read = async () => [await db.bookFile.findMany({ orderBy: { id: 'asc' } }), await db.bookEdition.findMany({ orderBy: { id: 'asc' } })]
    const before = await read()
    await expect(run()).rejects.toThrow(`${REFUSED}: ${what}`)
    expect(await read()).toEqual(before)
  })

  it('removes the parts with their upload, and the position with its user', async () => {
    const { uploadId } = await newPart(1)
    await db.bookUpload.delete({ where: { id: uploadId } })
    expect(await db.bookUploadPart.count({ where: { uploadId } })).toBe(0)

    const reader = await user('STUDENT')
    await newPosition(2, reader)
    await expect(newPosition(3, reader)).rejects.toMatchObject({ code: 'P2002' })
    await db.user.delete({ where: { id: reader } })
    expect(await db.readingPosition.count({ where: { userId: reader } })).toBe(0)
  })
})

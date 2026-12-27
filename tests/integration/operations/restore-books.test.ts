import { breakStorage, realStorage, repairStorage, withEachStorage } from '../books/storages'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Encrypter, generateIdentity, identityToRecipient } from 'age-encryption'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { restoreBooks } from '@/lib/backup'
import { checkUpload, originalKey, pageKey } from '@/lib/books'
import { SPLIT_LIMITS } from '@/lib/books/split'
import { db } from '@/lib/db'
import { StorageError } from '@/lib/storage'
import { testPdf } from '../../../scripts/test-pdf'
import { subject } from '../academics/world'
import { uploadFile } from '../books/upload'
import { uploader } from '../books/world'
import { execute } from '../setup/cluster'
import { testDatabase } from '../setup/test-db'

const root = mkdtempSync(join(tmpdir(), 'alakademia_test_restore_books_'))
const keyFile = join(root, 'key.txt')
let publicKey: string
/** The downloaded files of one test */
let folder: string
const { stepMs } = SPLIT_LIMITS

beforeAll(async () => {
  const key = await generateIdentity()
  publicKey = await identityToRecipient(key)
  writeFileSync(keyFile, `# a comment\n${key}\n`)
})
afterEach(() => void (SPLIT_LIMITS.stepMs = stepMs))
afterAll(() => rmSync(root, { recursive: true, force: true }))

async function encrypt(id: string, bytes: Buffer) {
  const encrypter = new Encrypter()
  encrypter.addRecipient(publicKey)
  writeFileSync(join(folder, `${id}.age`), await encrypter.encrypt(new Uint8Array(bytes)))
}
async function restore(key = keyFile) {
  const lines: string[] = []
  const problem = await restoreBooks(folder, key, (line) => lines.push(line))
  return { problem, lines }
}

withEachStorage((files) => {
  /** A published book with its page files, and its encrypted copy in the folder */
  async function newBook(pages: number, options = {}) {
    const pdf = testPdf({ pages, ...options })
    const subjectId = await subject(`كتاب ${randomUUID()}`)
    const id = await uploadFile(subjectId, pdf)
    expect(await checkUpload(id)).toMatchObject({ success: true, data: { pagesReady: pages } })
    const { sizeBytes, contentHash } = await db.bookUpload.findUniqueOrThrow({ where: { id } })
    const editionId = randomUUID()
    const uploadedById = await uploader()
    await db.$transaction([
      db.bookEdition.create({ data: { id: editionId, subjectId, currentFileId: id } }),
      db.bookFile.create({
        data: { id, editionId, sizeBytes, contentHash: contentHash!, pageCount: pages, originalName: 'book.pdf', uploadedById, uploadedAt: new Date() },
      }),
    ])
    await encrypt(id, pdf)
    return { id, pdf, pages, keys: [originalKey(id), ...Array.from({ length: pages }, (_, i) => pageKey(id, i + 1))].sort() }
  }
  type Book = Awaited<ReturnType<typeof newBook>>
  async function start(...sizes: number[]): Promise<Book[]> {
    // Only the books of this test are published
    await execute(testDatabase().url, `
      ALTER TABLE book_files DISABLE TRIGGER USER; ALTER TABLE book_editions DISABLE TRIGGER USER;
      TRUNCATE book_files, book_editions CASCADE;
      ALTER TABLE book_files ENABLE TRIGGER USER; ALTER TABLE book_editions ENABLE TRIGGER USER`)
    folder = join(root, randomUUID())
    mkdirSync(folder)
    const books: Book[] = []
    for (const pages of sizes) books.push(await newBook(pages))
    return books
  }
  const wipe = async ({ keys }: Book) => {
    for (const key of keys) await realStorage().remove(key)
  }
  const filesOf = async ({ id }: Book) => (await files()).filter((key) => key.includes(id)).sort()
  const bytesOf = async (key: string) => Buffer.from(await new Response((await realStorage().open(key)).body).arrayBuffer())
  const lineOf = (lines: string[], { id }: Book) => lines.find((line) => line.includes(id))!.replace(/^.*: /, '')

  it('brings the originals and all page files back into an empty storage, once', async () => {
    const books = await start(3, 1)
    for (const book of books) await wipe(book)
    const { problem, lines } = await restore()
    expect(problem).toBeNull()
    expect(lines.at(-1)).toBe('2 restored, 0 were complete, 0 failed')
    for (const book of books) {
      expect(await filesOf(book)).toEqual(book.keys)
      expect((await bytesOf(originalKey(book.id))).equals(book.pdf)).toBe(true)
      expect((await bytesOf(pageKey(book.id, 1))).subarray(0, 5).toString()).toBe('%PDF-')
    }
    // A second run writes nothing
    const [put, startUpload] = [vi.fn(), vi.fn()]
    breakStorage({ put, startUpload })
    expect((await restore()).lines.at(-1)).toBe('0 restored, 2 were complete, 0 failed')
    expect([put, startUpload].flatMap((call) => call.mock.calls)).toEqual([])
  })

  it('goes on after it was stopped in the middle of the pages, also with a hole', async () => {
    const [book] = await start(5)
    SPLIT_LIMITS.stepMs = -1 // One page for each step
    await wipe(book)
    let saved = 0
    breakStorage({ put: (key, bytes) => ((saved += 1) > 3 ? Promise.reject(new StorageError('DOWN')) : realStorage().put(key, bytes)) })
    const stopped = await restore()
    expect(stopped.problem).toBe('Book files that were not restored: 1. See the list above. The command can run again')
    expect(lineOf(stopped.lines, book)).toBe('NOT RESTORED, DOWN')
    expect(await filesOf(book)).toEqual(book.keys.filter((key) => !/pages\/[45]/.test(key)))
    repairStorage()
    await realStorage().remove(pageKey(book.id, 2))
    // The original is there, so its encrypted copy is not needed any more
    rmSync(join(folder, `${book.id}.age`))
    expect((await restore()).problem).toBeNull()
    expect(await filesOf(book)).toEqual(book.keys)
  })

  it('replaces an original with other bytes, and its pages', async () => {
    const [book] = await start(2)
    const wrong = Buffer.from(book.pdf)
    wrong[wrong.length - 40] ^= 1
    await realStorage().put(originalKey(book.id), new Uint8Array(wrong))
    await realStorage().put(pageKey(book.id, 1), new Uint8Array(Buffer.from('changed by a thief')))
    expect((await restore()).problem).toBeNull()
    expect((await bytesOf(originalKey(book.id))).equals(book.pdf)).toBe(true)
    expect((await bytesOf(pageKey(book.id, 1))).subarray(0, 5).toString()).toBe('%PDF-')
  })

  it('names each file that is missing, damaged, cut off or another one, and restores the others', async () => {
    const books = await start(1, 1, 1, 1, 1)
    const [missing, damaged, cut, other, good] = books
    for (const book of books) await wipe(book)
    const path = ({ id }: Book) => join(folder, `${id}.age`)
    rmSync(path(missing))
    const bytes = readFileSync(path(damaged))
    bytes[bytes.length - 100] ^= 1
    writeFileSync(path(damaged), bytes)
    writeFileSync(path(cut), readFileSync(path(cut)).subarray(0, -20))
    await encrypt(other.id, testPdf({ pages: 2 }))

    const { problem, lines } = await restore()
    expect(problem).toContain('not restored: 4')
    expect(lines.at(-1)).toBe('1 restored, 0 were complete, 4 failed')
    expect([missing, damaged, cut, other, good].map((book) => lineOf(lines, book))).toEqual([
      'ENOENT', 'NOT RESTORED, the file is damaged or cut off', 'NOT RESTORED, the file is damaged or cut off',
      'NOT RESTORED, it is another file than the one in the database', 'restored',
    ])
    for (const book of [missing, damaged, cut, other]) expect(await filesOf(book)).toEqual([])
    expect(await filesOf(good)).toEqual(good.keys)
  })

  it('restores a file with more than one part', async () => {
    await start()
    const big = await newBook(2, { imageBytes: 3_000_000 })
    await wipe(big)
    expect((await restore()).problem).toBeNull()
    expect((await bytesOf(originalKey(big.id))).equals(big.pdf)).toBe(true)
  })

  it('changes nothing without the right key', async () => {
    const [book] = await start(1)
    await wipe(book)
    const other = join(folder, 'other-key')
    writeFileSync(other, await generateIdentity())
    expect(lineOf((await restore(other)).lines, book)).toBe('NOT RESTORED, the file was encrypted for another key')
    expect((await restore(join(folder, 'nowhere'))).problem).toBe('Nothing was changed: the file of the private key cannot be read: ENOENT')
    expect(await filesOf(book)).toEqual([])
  })
})

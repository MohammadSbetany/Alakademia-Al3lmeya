import { randomBytes, randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, truncateSync, writeFileSync, closeSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Decrypter } from 'age-encryption'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ContentHash } from '@/lib/backup/books'
import { originalKey } from '@/lib/books'
import { db } from '@/lib/db'
import { PART_BYTES, StorageError } from '@/lib/storage'
import * as local from '@/lib/storage/local'
import { subject } from '../academics/world'
import { uploadFile } from '../books/upload'
import { newEdition, newFile, uploader } from '../books/world'
import { execute } from '../setup/cluster'
import { backup, cluster, filesIn, newFolder, notes, privateKey, query, SITE } from './backup-world'

vi.mock('@/lib/storage/local', { spy: true })
const real = async () => (await vi.importActual<typeof local>('@/lib/storage/local')).createLocalStorage

const store = () => process.env.STORAGE_LOCAL_DIR!
const fileOf = (id: string) => join(store(), originalKey(id))
const bookNotes = async () => Object.keys(await notes()).filter((name) => name.startsWith('book:')).sort()
const saved = (id: string) => `books/${id}.age`

let editionId: string
let content: Buffer
/** Two published files of one edition */
let ids: string[]

/** Uploads the bytes as the browser does it, and publishes them without the check of the pages */
async function publish(bytes: Buffer): Promise<string> {
  const id = await uploadFile(await subject(`كتاب ${randomUUID()}`), bytes)
  const { sizeBytes, contentHash } = await db.bookUpload.findUniqueOrThrow({ where: { id } })
  await newFile(editionId, { id, sizeBytes, contentHash: contentHash! })
  return id
}

beforeAll(async () => {
  await uploader()
  // The first file of this edition is no real one. It gets its place below
  const edition = await newEdition(await subject('فقه'), {})
  editionId = edition.id
  content = Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(PART_BYTES + 1234)])
  ids = [await publish(content), await publish(Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(1000)]))]
  const empty = new ContentHash()
  empty.add(Buffer.alloc(1000))
  await execute(cluster.url('boss', SITE), `ALTER TABLE book_files DISABLE TRIGGER USER; UPDATE book_files SET content_hash = '${empty.end()}' WHERE id = '${edition.fileId}'`)
  mkdirSync(dirname(fileOf(edition.fileId)), { recursive: true })
  writeFileSync(fileOf(edition.fileId), Buffer.alloc(1000))
  ids.push(edition.fileId)
})
beforeEach(async () => {
  await execute(cluster.url('boss', SITE), 'DELETE FROM backup_notes')
  vi.mocked(local.createLocalStorage).mockReset()
})
afterAll(() => db.$disconnect())

/** The same storage for the backups, but `change` can replace calls. The books keep theirs */
async function breakBackups(root: string, change: (storage: ReturnType<typeof local.createLocalStorage>) => object) {
  const create = await real()
  vi.mocked(local.createLocalStorage).mockImplementation((dir) => {
    const storage = create(dir)
    return dir === root ? { ...storage, ...change(storage) } : storage
  })
}

describe('the backup of the book files', () => {
  it('copies each original once, encrypted', async () => {
    const root = newFolder()
    const first = await backup(root)
    expect(first.problem).toBeNull()
    expect(first.lines).toContain('   3 new, 0 already saved, 0 failed')
    expect(filesIn(root).filter((file) => file.startsWith('books/'))).toEqual(ids.map(saved).sort())
    expect(await bookNotes()).toEqual(ids.map((id) => `book:${id}`).sort())

    const bytes = readFileSync(join(root, saved(ids[0])))
    expect(bytes.includes('%PDF')).toBe(false)
    const decrypter = new Decrypter()
    decrypter.addIdentity(privateKey)
    expect(Buffer.from(await decrypter.decrypt(new Uint8Array(bytes))).equals(content)).toBe(true)

    // Not even opened again
    rmSync(join(root, 'books'), { recursive: true })
    const second = await backup(root)
    expect(second.problem).toBeNull()
    expect(second.lines).toContain('   0 new, 3 already saved, 0 failed')
    expect(filesIn(root).filter((file) => file.startsWith('books/'))).toEqual([])
  })

  it.each([
    ['is missing', () => renameSync(fileOf(ids[1]), `${fileOf(ids[1])}.away`), 'ENOENT'],
    ['has another size', () => { copyFileSync(fileOf(ids[1]), `${fileOf(ids[1])}.away`); truncateSync(fileOf(ids[1]), 500) }, 'WRONG_SIZE'],
    ['has a changed byte', () => {
      renameSync(fileOf(ids[1]), `${fileOf(ids[1])}.away`)
      const bytes = readFileSync(`${fileOf(ids[1])}.away`)
      bytes[700] ^= 1
      writeFileSync(fileOf(ids[1]), bytes)
    }, 'OTHER_CONTENT'],
  ])('saves the others and the database when a file %s, and ends with an error without a time', async (_, damage, code) => {
    const root = newFolder()
    damage()
    try {
      const { problem, lines } = await backup(root)
      expect(problem).toBe('Failed in step "3. Book files": book files that were not saved: 1. The database was saved')
      expect(lines).toContain(`   book file ${ids[1]} was not saved: ${code}`)
      const files = filesIn(root)
      expect(files.filter((file) => file.startsWith('books/'))).toEqual([ids[0], ids[2]].map(saved).sort())
      expect(files.filter((file) => /^hourly\/.*\.dump\.age$/.test(file))).toHaveLength(1)
      // The alarm must learn it, but the database is noted as saved for this day
      expect(Object.keys(await notes())).not.toContain('database')
      expect(Object.keys(await notes()).filter((name) => name.startsWith('daily:'))).toHaveLength(1)
    } finally {
      renameSync(`${fileOf(ids[1])}.away`, fileOf(ids[1]))
    }
    const again = await backup(root)
    expect(again.problem).toBeNull()
    expect(again.lines).toContain('   1 new, 2 already saved, 0 failed')
    expect(Object.keys(await notes())).toContain('database')
  })

  it('repeats a copy that stopped in the middle, and leaves nothing of it', async () => {
    const root = newFolder()
    await breakBackups(root, (storage) => ({
      putPart: (key: string, id: string, part: number, bytes: Uint8Array<ArrayBuffer>) =>
        key === saved(ids[0]) && part === 2 ? Promise.reject(new StorageError('DOWN')) : storage.putPart(key, id, part, bytes),
    }))
    const { lines } = await backup(root)
    expect(lines).toContain(`   book file ${ids[0]} was not saved: DOWN`)
    expect(filesIn(root).filter((file) => file.includes(ids[0]))).toEqual([])
    vi.mocked(local.createLocalStorage).mockReset()
    expect((await backup(root)).problem).toBeNull()
    expect(filesIn(root)).toContain(saved(ids[0]))
  })

  it('does not copy the same books twice when two backups run', async () => {
    const root = newFolder()
    let started = 0
    let release = () => {}
    const wait = new Promise<void>((resolve) => { release = resolve })
    await breakBackups(root, (storage) => ({
      startUpload: async (key: string) => {
        if (key.startsWith('books/')) {
          started += 1
          await wait
        }
        return storage.startUpload(key)
      },
    }))
    const slow = backup(root, { now: new Date('2026-12-27T10:00:00Z') })
    await vi.waitFor(() => expect(started).toBe(1), { timeout: 20_000 })
    const next = await backup(root, { now: new Date('2026-12-27T11:00:00Z') })
    expect(next.problem).toBeNull()
    expect(next.lines).toContain('   another backup copies the book files now')
    release()
    expect((await slow).problem).toBeNull()
    expect(started).toBe(3)
    expect((await notes()).database).toBe('2026-12-27T11:00:00.000Z')
    expect(await query('boss', `SELECT 1 FROM pg_locks WHERE locktype = 'advisory'`)).toEqual([])
  })

  it('copies 300 MB without 300 MB of memory', async () => {
    const size = 300 * 1024 * 1024
    const id = randomUUID()
    mkdirSync(dirname(fileOf(id)), { recursive: true })
    closeSync(openSync(fileOf(id), 'w'))
    truncateSync(fileOf(id), size)
    const hash = new ContentHash()
    const part = Buffer.alloc(PART_BYTES)
    for (let done = 0; done < size; done += PART_BYTES) hash.add(part)
    await newFile(editionId, { id, sizeBytes: size, contentHash: hash.end() })

    const root = newFolder()
    const before = process.memoryUsage().rss
    let most = 0
    const timer = setInterval(() => { most = Math.max(most, process.memoryUsage().rss - before) }, 20)
    try {
      expect((await backup(root)).problem).toBeNull()
    } finally {
      clearInterval(timer)
      rmSync(fileOf(id))
    }
    expect(readFileSync(join(root, saved(id))).length).toBeGreaterThan(size)
    console.info(`300 MB used at most ${Math.round(most / 1024 / 1024)} MB more`)
    expect(most).toBeLessThan(200 * 1024 * 1024)
  }, 120_000)
})

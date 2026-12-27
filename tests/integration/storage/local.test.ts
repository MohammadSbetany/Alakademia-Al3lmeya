import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { env, parseEnv } from '@/lib/config/env'
import { bookStorage } from '@/lib/storage'
import { createLocalStorage } from '@/lib/storage/local'
import { driverTests } from './driver-tests'

const outside = mkdtempSync(join(tmpdir(), 'alakademia_test_local_'))
const root = join(outside, 'books-folder')
const storage = createLocalStorage(root)
afterAll(() => rmSync(outside, { recursive: true, force: true }))

const bytes = new Uint8Array([1, 2, 3])
const filesBelow = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(join(dir, name)).isFile())

driverTests(() => storage)

describe('the local folder', () => {
  it('is the storage of the configuration, and nothing is written into public/', async () => {
    const key = `books/${randomUUID()}/original.pdf`
    await bookStorage().put(key, bytes)
    expect(readFileSync(join(env.STORAGE_LOCAL_DIR, key))).toEqual(Buffer.from(bytes))
    expect(bookStorage()).toBe(bookStorage())

    const standard = parseEnv({ DATABASE_URL: env.DATABASE_URL, HMAC_SECRET: env.HMAC_SECRET })
    const folders = [env.STORAGE_LOCAL_DIR, standard.success ? standard.data.STORAGE_LOCAL_DIR : 'public']
    for (const folder of folders) expect(resolve(folder).startsWith(resolve('public'))).toBe(false)
    expect(readFileSync('.gitignore', 'utf8')).toContain('\n.storage/\n')
  })

  it('keeps a file outside of it safe, also with a bad upload ID', async () => {
    writeFileSync(join(outside, 'secret.txt'), 'secret')
    mkdirSync(join(root, 'books'), { recursive: true })
    for (const id of ['', '..', '../../secret.txt', '/../../../secret.txt', `${randomUUID()}/../x`]) {
      const expected = { name: 'StorageError', code: 'BAD_UPLOAD_ID' }
      await expect(storage.putPart('books/x', id, 1, bytes)).rejects.toMatchObject(expected)
      await expect(storage.finishUpload('books/x', id, [{ part: 1, etag: 'x' }])).rejects.toMatchObject(expected)
      await expect(storage.abortUpload('books/x', id)).rejects.toMatchObject(expected)
    }
    expect(readFileSync(join(outside, 'secret.txt'), 'utf8')).toBe('secret')
    expect(readdirSync(outside).sort()).toEqual(['books-folder', 'secret.txt'])
  })

  it('can be read only by the user of the server', async () => {
    const key = `books/${randomUUID()}/pages/1.pdf`
    await storage.put(key, bytes)
    expect(statSync(join(root, key)).mode & 0o077).toBe(0)
    expect(statSync(join(root, key, '..')).mode & 0o077).toBe(0)
  })

  it('has no half file when saving fails', async () => {
    const key = `books/${randomUUID()}/pages/1.pdf`
    // A folder with the name of the file: the last step fails
    mkdirSync(join(root, key), { recursive: true })
    const before = filesBelow(root)
    await expect(storage.put(key, bytes)).rejects.toMatchObject({ name: 'StorageError' })
    expect(filesBelow(root)).toEqual(before)
  })

  it('never shows a path or a key in an error', async () => {
    const id = randomUUID()
    const key = `books/${id}/original.pdf`
    // A file where the folder should be
    mkdirSync(join(root, 'books'), { recursive: true })
    writeFileSync(join(root, 'books', id), 'x')
    const runs = [
      storage.open(key), storage.put(key, bytes), storage.startUpload(key), storage.size(key),
      storage.putPart(key, randomUUID(), 1, bytes),
    ]
    for (const result of await Promise.allSettled(runs)) {
      const { reason } = result as PromiseRejectedResult
      expect(reason.name).toBe('StorageError')
      expect(reason.code).toMatch(/^(ENOTDIR|EEXIST)$/)
      expect(reason.message).toBe(reason.code)
      const shown = `${reason.message} ${JSON.stringify(reason)} ${Object.values(reason)}`
      expect(shown).not.toContain(id)
      expect(shown).not.toContain(root)
      expect(reason.cause).toBeUndefined()
    }
  })

  it('closes a file when the reader goes away', async () => {
    const key = `books/${randomUUID()}/original.pdf`
    await storage.put(key, new Uint8Array(1_000_000))
    const openFiles = () => (existsSync('/dev/fd') ? readdirSync('/dev/fd').length : 0)
    const before = openFiles()
    const readers = await Promise.all(Array.from({ length: 20 }, () => storage.open(key)))
    expect(openFiles()).toBeGreaterThanOrEqual(before + 20)
    await Promise.all(readers.map(({ body }) => body.cancel()))
    await vi.waitFor(() => expect(openFiles()).toBeLessThanOrEqual(before))
  })
})

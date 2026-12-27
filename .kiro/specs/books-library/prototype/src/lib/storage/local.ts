import { randomUUID } from 'node:crypto'
import { mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { PART_BYTES, StorageError, type BookStorage } from './types'

export function createLocalStorage(root: string): BookStorage {
  const at = (key: string) => {
    const file = path.resolve(root, key)
    if (!file.startsWith(path.resolve(root) + path.sep)) throw new StorageError('BAD_KEY')
    return file
  }
  const uploading = (key: string, id: string) => at(`${key}.${id}.upload`)
  const size = async (key: string) => {
    try { return (await stat(at(key))).size } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e }
  }
  return {
    async startUpload(key) {
      const id = randomUUID()
      await mkdir(path.dirname(at(key)), { recursive: true })
      await writeFile(uploading(key, id), '')
      return id
    },
    async putPart(key, id, part, bytes) {
      const file = await open(uploading(key, id), 'r+') // Fails when the upload was removed
      try { await file.write(bytes, 0, bytes.length, (part - 1) * PART_BYTES) } finally { await file.close() }
      return String(part)
    },
    async finishUpload(key, id) { await rename(uploading(key, id), at(key)) },
    async abortUpload(key, id) { await rm(uploading(key, id), { force: true }) },
    async put(key, bytes) {
      const tmp = `${at(key)}.${randomUUID()}.tmp`
      await mkdir(path.dirname(tmp), { recursive: true })
      await writeFile(tmp, bytes)
      await rename(tmp, at(key))
    },
    size,
    async open(key, range) {
      const total = await size(key)
      if (total === null) throw new StorageError('MISSING')
      const stream = createReadStream(at(key), range)
      return { body: Readable.toWeb(stream) as ReadableStream<Uint8Array<ArrayBuffer>>, size: total }
    },
    async remove(key) { await rm(at(key), { force: true }) },
  }
}

import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { checkKey, checkPart, checkParts, checkRange, PART_BYTES, StorageError, type BookStorage, type StoredFile } from './types'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const etagOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** Errors of the file system have the path in their message */
const hidePath = (error: unknown) =>
  error instanceof StorageError ? error : new StorageError((error as NodeJS.ErrnoException).code ?? 'FAILED')

async function safely<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw hidePath(error)
  }
}

/** Book files in a private folder. Only the user of the server can read them */
export function createLocalStorage(root: string): BookStorage {
  const folder = path.resolve(/*turbopackIgnore: true*/ root)
  const at = (key: string) => path.join(folder, checkKey(key))
  // Beside the final file, so the rename at the end is on the same disk
  const uploading = (key: string, id: string) => {
    if (!UUID.test(id)) throw new StorageError('BAD_UPLOAD_ID')
    return `${at(key)}.${id}.upload`
  }
  const makeFolder = (file: string) => mkdir(path.dirname(file), { recursive: true, mode: 0o700 })

  return {
    startUpload: (key) =>
      safely(async () => {
        const id = randomUUID()
        const file = uploading(key, id)
        await makeFolder(file)
        await writeFile(file, '', { mode: 0o600 })
        return id
      }),

    putPart: (key, id, part, bytes) =>
      safely(async () => {
        checkPart(part, bytes)
        // r+ fails when the upload was finished or removed
        const file = await open(uploading(key, id), 'r+')
        try {
          const { bytesWritten } = await file.write(bytes, 0, bytes.length, (part - 1) * PART_BYTES)
          if (bytesWritten !== bytes.length) throw new StorageError('SHORT_WRITE')
        } finally {
          await file.close()
        }
        return etagOf(bytes)
      }),

    finishUpload: (key, id, parts) =>
      safely(async () => {
        const name = uploading(key, id)
        const file = await open(name, 'r+')
        try {
          // A part that never arrived is a hole of zeros in the file. S3 checks the etags too
          const buffer = Buffer.alloc(PART_BYTES)
          let end = 0
          for (const { part, etag } of checkParts(parts)) {
            const { bytesRead } = await file.read(buffer, 0, PART_BYTES, end)
            if (etagOf(buffer.subarray(0, bytesRead)) !== etag) throw new StorageError(`WRONG_PART_${part}`)
            end += bytesRead
          }
          if ((await file.stat()).size !== end) throw new StorageError('MORE_PARTS')
          await file.sync()
        } finally {
          await file.close()
        }
        await rename(name, at(key))
      }),

    abortUpload: (key, id) => safely(() => rm(uploading(key, id), { force: true })),

    put: (key, bytes) =>
      safely(async () => {
        const file = at(key)
        const temporary = `${file}.${randomUUID()}.tmp`
        await makeFolder(file)
        try {
          await writeFile(temporary, bytes, { mode: 0o600, flush: true })
          await rename(temporary, file)
        } catch (error) {
          await rm(temporary, { force: true })
          throw error
        }
      }),

    open: (key, range) =>
      safely(async (): Promise<StoredFile> => {
        if (range) checkRange(range)
        // The open file stays complete, also when it is removed or replaced now
        const file = await open(at(key), 'r')
        try {
          const { size } = await file.stat()
          if (range && range.start >= size) throw new StorageError('BAD_RANGE')
          const stream = file.createReadStream(range)
          return { body: Readable.toWeb(stream) as StoredFile['body'], size }
        } catch (error) {
          await file.close()
          throw error
        }
      }),

    size: (key) =>
      safely(async () => {
        const file = at(key)
        try {
          return (await stat(file)).size
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
          throw error
        }
      }),

    remove: (key) => safely(() => rm(at(key), { force: true })),
  }
}

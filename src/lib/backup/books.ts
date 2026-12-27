import { createHash } from 'node:crypto'
import path from 'node:path'
import type { Decrypter } from 'age-encryption'
import type { PrismaClient } from '@/generated/prisma/client'
import { makePageFiles, originalKey, pageKey } from '@/lib/books'
import { db } from '@/lib/db'
import {
  allBookFiles, findBackupNotes, lockBookCopies, saveBackupNote, type SavedBookFile,
} from '@/lib/db/queries/backup'
import { errorCode, Refusal } from '@/lib/operations/deploy-database'
import { bookStorage, PART_BYTES, StorageError, type BookStorage } from '@/lib/storage'
import { decryptProblem, openEncrypted, readPrivateKey } from './decrypt'
import { inParts, sendEncrypted } from './upload'

/** The first copy of many books on a slow line can take days. Only the lock is held for so long, no row */
const COPY_MS = 7 * 24 * 60 * 60_000

// ---- Backup ----

type Storages = { books: BookStorage; backups: BookStorage }
const noteOf = (id: string) => `book:${id}`

/**
 * Copies each original book file once to the storage of the backups, encrypted. Returns how many failed.
 * One file that fails does not stop the others, and the next backup tries it again.
 */
export async function saveBooks(
  client: PrismaClient, { books, backups }: Storages, publicKey: string, now: Date, say: (line: string) => void
): Promise<number> {
  return client.$transaction(async (lock) => {
    if (!(await lockBookCopies(lock))) {
      say('   another backup copies the book files now')
      return 0
    }
    const files = await allBookFiles(client)
    const known = new Set(await findBackupNotes(client, files.map(({ id }) => noteOf(id))))
    const missing = files.filter(({ id }) => !known.has(noteOf(id)))
    let failed = 0
    for (const file of missing) {
      try {
        const bytes = await saveBook(books, backups, publicKey, file)
        await saveBackupNote(client, noteOf(file.id), bytes, now)
      } catch (error) {
        failed += 1
        say(`   book file ${file.id} was not saved: ${errorCode(error)}`)
      }
    }
    say(`   ${missing.length - failed} new, ${known.size} already saved, ${failed} failed`)
    return failed
  }, { timeout: COPY_MS })
}

async function saveBook(books: BookStorage, backups: BookStorage, publicKey: string, file: SavedBookFile): Promise<number> {
  const { body, size } = await books.open(originalKey(file.id))
  if (size !== file.sizeBytes) {
    await body.cancel()
    throw new StorageError('WRONG_SIZE')
  }
  const content = new ContentHash()
  const upload = await sendEncrypted(backups, [`books/${file.id}.age`], publicKey, content.watch(body))
  try {
    // A file that was damaged in the storage, or cut off on the way, must not become the only copy
    if (content.end() !== file.contentHash) throw new StorageError('OTHER_CONTENT')
    await upload.finish()
  } catch (error) {
    await upload.abort()
    throw error
  }
  return upload.bytes
}

// ---- Restore ----

/** How many page files are looked for at the same time */
const LOOKS_AT_ONCE = 8

/**
 * Brings back the original of every book file from a folder with `<id>.age`, and makes its page files again.
 * Files that are already right stay, so it can run again after it was stopped. One file that fails does not stop the others.
 * Returns the reason when a file is not restored.
 */
export async function restoreBooks(
  folder: string, keyFile: string, say: (line: string) => void = console.log
): Promise<string | null> {
  let key: Decrypter
  try {
    key = await readPrivateKey(keyFile)
  } catch (error) {
    return `Nothing was changed: ${error instanceof Refusal ? error.message : errorCode(error)}`
  }
  const files = await allBookFiles(db)
  let failed = 0
  let restored = 0
  for (const [index, file] of files.entries()) {
    const name = `${index + 1} of ${files.length}, book file ${file.id}`
    try {
      const isNew = await restoreBook(folder, key, file)
      if (isNew) restored += 1
      say(`${name}: ${isNew ? 'restored' : 'was complete'}`)
    } catch (error) {
      failed += 1
      say(`${name}: NOT RESTORED, ${error instanceof Refusal ? error.message : errorCode(error)}`)
    }
  }
  say(`${restored} restored, ${files.length - restored - failed} were complete, ${failed} failed`)
  return failed > 0 ? `Book files that were not restored: ${failed}. See the list above. The command can run again` : null
}

/** False: nothing was missing */
async function restoreBook(folder: string, key: Decrypter, file: SavedBookFile): Promise<boolean> {
  const wasThere = await hasOriginal(file)
  if (!wasThere) await restoreOriginal(path.join(folder, `${file.id}.age`), key, file)
  // Pages of a wrong original are wrong too
  let page = wasThere ? await firstMissingPage(file) : 1
  if (page > file.pageCount) return false
  while (page <= file.pageCount) {
    const result = await makePageFiles({ fileId: file.id, sizeBytes: file.sizeBytes, firstPage: page }, {
      opened: async (count) => {
        if (count !== file.pageCount) throw new Refusal('the PDF has another number of pages than the database says')
      },
    })
    if ('refused' in result || result.nextPage <= page) throw new Refusal('the original is there, but its page files could not be made')
    page = result.nextPage
  }
  return true
}

async function hasOriginal({ id, sizeBytes, contentHash }: SavedBookFile): Promise<boolean> {
  if ((await bookStorage().size(originalKey(id))) !== sizeBytes) return false
  const content = new ContentHash()
  const { body } = await bookStorage().open(originalKey(id))
  for await (const chunk of body) content.add(chunk)
  return content.end() === contentHash
}

async function restoreOriginal(from: string, key: Decrypter, file: SavedBookFile): Promise<void> {
  const storage = bookStorage()
  const name = originalKey(file.id)
  const content = new ContentHash()
  const plain = content.watch(await openEncrypted(from, key))
  const upload = await storage.startUpload(name)
  try {
    const parts: { part: number; etag: string }[] = []
    for await (const bytes of inParts(plain)) {
      const part = parts.length + 1
      parts.push({ part, etag: await storage.putPart(name, upload, part, bytes) })
    }
    if (content.end() !== file.contentHash) throw new Refusal('it is another file than the one in the database')
    await storage.finishUpload(name, upload, parts)
  } catch (error) {
    await storage.abortUpload(name, upload).catch(() => {})
    throw error instanceof StorageError ? error : decryptProblem(error)
  }
}

/** Several pages are saved at the same time, so after a stop there can be a hole. One more than the last page: all are there */
async function firstMissingPage({ id, pageCount }: SavedBookFile): Promise<number> {
  let page = 1
  let missing = pageCount + 1
  const look = async () => {
    while (page < missing) {
      const mine = page++
      if ((await bookStorage().size(pageKey(id, mine))) === null) missing = Math.min(missing, mine)
    }
  }
  await Promise.all(Array.from({ length: LOOKS_AT_ONCE }, look))
  return missing
}

// ---- Both ----

/** `content_hash` of a book file, as finishUpload() of the books makes it: the hash of the hashes of its parts */
export class ContentHash {
  private parts: string[] = []
  private part = createHash('sha256')
  private used = 0

  add(bytes: Uint8Array): void {
    for (let rest = bytes; rest.length > 0; ) {
      const piece = rest.subarray(0, PART_BYTES - this.used)
      this.part.update(piece)
      this.used += piece.length
      rest = rest.subarray(piece.length)
      if (this.used === PART_BYTES) this.endPart()
    }
  }

  /** The same stream. Every byte that is read from it is counted */
  watch(stream: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
    return stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        this.add(chunk)
        controller.enqueue(chunk)
      },
    }))
  }

  end(): string {
    if (this.used > 0) this.endPart()
    return createHash('sha256').update(this.parts.join('')).digest('hex')
  }

  private endPart(): void {
    this.parts.push(this.part.digest('hex'))
    this.part = createHash('sha256')
    this.used = 0
  }
}

import { createHash } from 'node:crypto'
import type { PrismaClient } from '@/generated/prisma/client'
import { originalKey } from '@/lib/books'
import {
  allBookFiles, findBackupNotes, lockBookCopies, saveBackupNote, type SavedBookFile,
} from '@/lib/db/queries/backup'
import { errorCode } from '@/lib/operations/deploy-database'
import { PART_BYTES, StorageError, type BookStorage } from '@/lib/storage'
import { sendEncrypted } from './upload'

/** The first copy of many books on a slow line can take days. Only the lock is held for so long, no row */
const COPY_MS = 7 * 24 * 60 * 60_000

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

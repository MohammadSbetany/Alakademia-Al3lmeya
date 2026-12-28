import { createHash, randomUUID } from 'node:crypto'
import { DONE, fail, type Outcome } from '@/lib/academics/change'
import { db } from '@/lib/db'
import {
  claimRemoval, createUpload, deleteRemovedUpload, findRemovedUpload, findUpload, findUploadsToRemove, findUploadWithParts,
  isAbandoned, saveCheckProgress, saveUpload, saveUploadPart, subjectExists,
} from '@/lib/db/queries/books'
import { logUnexpectedError } from '@/lib/security'
import { bookStorage, PART_BYTES, StorageError } from '@/lib/storage'
import { MAX_FILE_BYTES, MAX_PAGES_BYTES } from './form-rules'
import { originalKey, pageKey } from './keys'
import { splitPages, type SplitResult } from './split'

/** 2.12: a day without activity */
export const UPLOAD_LIFETIME_MS = 24 * 60 * 60 * 1000

const stale = fail('academics.staleData')
const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex')
const partCount = (sizeBytes: number) => Math.ceil(sizeBytes / PART_BYTES)

const MAX_NAME_LENGTH = 200
// Control and direction characters could hide the real name on the pages of admin
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu

/** 3.2. Null: not the name of a PDF */
function cleanName(fileName: string): string | null {
  const name = fileName.normalize('NFC').replace(INVISIBLE, '').trim()
  if (!/\.pdf$/i.test(name)) return null
  const base = [...name.slice(0, -4)].slice(0, MAX_NAME_LENGTH - 4).join('')
  return base + name.slice(-4)
}

export async function startUpload(
  userId: string,
  input: { subjectId: string; fileName: string; sizeBytes: number }
): Promise<Outcome<{ uploadId: string; partBytes: number }>> {
  const { subjectId, sizeBytes } = input
  const originalName = cleanName(input.fileName)
  if (!originalName) return fail('books.notPdf')
  if (sizeBytes < 1) return fail('books.damaged')
  if (sizeBytes > MAX_FILE_BYTES) return fail('books.tooLarge')
  if (!(await subjectExists(db, subjectId))) return stale

  // The row first: whatever fails after it, the cleanup finds it
  const id = randomUUID()
  const upload = { id, subjectId, uploadedById: userId, originalName, sizeBytes, lastActivityAt: new Date() }
  if (!(await createUpload(db, upload))) return stale
  let storageUploadId: string | undefined
  try {
    storageUploadId = await bookStorage().startUpload(originalKey(id))
    if (await saveUpload(db, id, new Date(), { storageUploadId })) {
      return { success: true, data: { uploadId: id, partBytes: PART_BYTES } }
    }
    // Removed meanwhile. Only this request knows the ID of the storage, so no cleanup could delete the file
    await bookStorage().abortUpload(originalKey(id), storageUploadId)
    return stale
  } catch (error) {
    logUnexpectedError(`Book storage, starting upload ${id}`, error)
    if (storageUploadId) await bookStorage().abortUpload(originalKey(id), storageUploadId).catch(() => {})
    return fail('books.saveFailed')
  }
}

/** Sending the same part again replaces it, so a lost answer does no harm */
export async function savePart(uploadId: string, part: number, bytes: Uint8Array<ArrayBuffer>): Promise<Outcome<null>> {
  const upload = await findUpload(db, uploadId)
  if (!upload?.storageUploadId) return stale
  if (!Number.isInteger(part) || part < 1 || part > partCount(upload.sizeBytes)) return stale
  if (bytes.length !== Math.min(PART_BYTES, upload.sizeBytes - (part - 1) * PART_BYTES)) return stale
  // Admin learns it after 5 MiB, not after 500 MB
  if (part === 1 && !Buffer.from(bytes.subarray(0, 1024)).includes('%PDF-')) {
    await removeUpload(uploadId)
    return fail('books.notPdf')
  }
  try {
    const etag = await bookStorage().putPart(originalKey(uploadId), upload.storageUploadId, part, bytes)
    if (!(await saveUpload(db, uploadId, new Date()))) return stale
    await saveUploadPart(db, uploadId, part, { etag, sha256: sha256(bytes) })
  } catch (error) {
    // Cancelled while the part was on its way
    if (await findUpload(db, uploadId)) throw error
    return stale
  }
  return DONE
}

/** Joins the parts. Can be repeated, also at the same time and after an answer that was lost */
export async function finishUpload(uploadId: string): Promise<Outcome<null>> {
  const upload = await findUploadWithParts(db, uploadId)
  if (!upload) return stale
  if (upload.contentHash) return DONE
  const { sizeBytes, storageUploadId, parts } = upload
  if (!storageUploadId || parts.length !== partCount(sizeBytes)) return stale

  const key = originalKey(uploadId)
  // The file gets its name only when all parts are joined, so the size shows whether that happened already
  const joined = async () => (await bookStorage().size(key)) === sizeBytes
  try {
    if (!(await joined())) await bookStorage().finishUpload(key, storageUploadId, parts)
    if (!(await joined())) throw new StorageError('WRONG_SIZE')
  } catch (error) {
    // Another request can have joined them, or removed the upload
    if (!(await findUpload(db, uploadId))) return cleanUpAfterRemoval(uploadId)
    if (!(await joined())) throw error
  }
  // All uploads use the same size of parts, so equal files give equal hashes
  const contentHash = sha256(parts.map((part) => part.sha256).join(''))
  const saved = await saveUpload(db, uploadId, new Date(), { contentHash, storageUploadId: null })
  return saved ? DONE : cleanUpAfterRemoval(uploadId)
}

class PagesTooLarge extends Error {}

let lastStep: Promise<unknown> = Promise.resolve()

/**
 * One step of the check: cuts out some pages. The browser repeats it until all pages are ready.
 * A refused file is removed. When it throws, the upload stays and the step can be repeated.
 * Steps run one after another: each may use a lot of memory and one processor.
 */
export function checkUpload(uploadId: string): ReturnType<typeof runStep> {
  const step = lastStep.then(() => runStep(uploadId))
  lastStep = step.catch(() => {}) // Only its caller gets the error
  return step
}

async function runStep(uploadId: string): Promise<Outcome<{ pageCount: number; pagesReady: number }>> {
  const upload = await findUpload(db, uploadId)
  if (!upload?.contentHash) return stale
  const { sizeBytes, pagesReady } = upload
  if (upload.pageCount === pagesReady) return { success: true, data: { pageCount: pagesReady, pagesReady } }

  let pageCount = 0
  let pagesBytes = upload.pagesBytes
  const saveProgress = (ready: number, bytes: number) =>
    saveCheckProgress(db, uploadId, new Date(), { pageCount, pagesReady: ready, pagesBytes: bytes })
  const refuse = async (error: 'books.password' | 'books.damaged') => {
    await removeUpload(uploadId)
    return fail(error)
  }
  try {
    const result = await makePageFiles({ fileId: uploadId, sizeBytes, firstPage: pagesReady + 1 }, {
      // Before the first page file, so the cleanup always knows how many may exist
      opened: async (count) => {
        pageCount = count
        if (!(await saveProgress(pagesReady, pagesBytes))) throw new Error('The upload was removed')
      },
      saving: (bytes) => {
        pagesBytes += bytes
        if (pagesBytes > MAX_PAGES_BYTES) throw new PagesTooLarge()
      },
    })
    if ('refused' in result) return await refuse(result.refused === 'password' ? 'books.password' : 'books.damaged')
    const ready = result.nextPage - 1
    if (await saveProgress(ready, pagesBytes)) return { success: true, data: { pageCount, pagesReady: ready } }
  } catch (error) {
    if (error instanceof PagesTooLarge) return refuse('books.damaged')
    if (await findUpload(db, uploadId)) throw error
  }
  return cleanUpAfterRemoval(uploadId, pageCount)
}

/**
 * Makes the page files of an original in the storage, from `firstPage` on, as many as fit into one step.
 * For the check of an upload, and for `npm run restore:books`. `opened` runs before the first page is saved,
 * and `saving` before each one, with its size. When one of them throws, this throws too.
 */
export function makePageFiles(
  { fileId, sizeBytes, firstPage }: { fileId: string; sizeBytes: number; firstPage: number },
  { opened, saving }: { opened: (pageCount: number) => Promise<void>; saving?: (bytes: number) => void }
): Promise<SplitResult> {
  return splitPages({
    size: sizeBytes,
    firstPage,
    opened,
    read: (begin, end) => readOriginal(fileId, begin, end),
    save: async (page, bytes) => {
      saving?.(bytes.length)
      await bookStorage().put(pageKey(fileId, page), bytes)
    },
  })
}

async function readOriginal(uploadId: string, begin: number, end: number): Promise<Uint8Array<ArrayBuffer>> {
  const { body } = await bookStorage().open(originalKey(uploadId), { start: begin, end: end - 1 })
  const bytes = new Uint8Array(await new Response(body).arrayBuffer())
  // Not the fault of the file, so it must not be called damaged
  if (bytes.length !== end - begin) throw new StorageError('WRONG_SIZE')
  return bytes
}

/** This request may have written files after the removal had deleted them */
async function cleanUpAfterRemoval(uploadId: string, pageCount = 0): Promise<typeof stale> {
  if (await isAbandoned(db, uploadId)) await deleteFiles(uploadId, null, pageCount)
  return stale
}

/**
 * For cancelling and for a refused file. False: the upload was published or removed before.
 * When the storage fails, the upload is unusable all the same, and the next cleanup deletes the files.
 */
export async function removeUpload(id: string): Promise<boolean> {
  if (!(await claimRemoval(db, id, new Date()))) return false
  await tryToDelete(id)
  return true
}

/**
 * Runs every hour, also on two servers at once. Finishes removals that a storage failure interrupted.
 * One upload that cannot be deleted does not stop the others. Returns how many are gone.
 */
export async function removeExpiredUploads(now: Date): Promise<number> {
  const idleSince = new Date(now.getTime() - UPLOAD_LIFETIME_MS)
  let count = 0
  for (const { id, removedAt } of await findUploadsToRemove(db, idleSince)) {
    const claimed = removedAt !== null || (await claimRemoval(db, id, now, idleSince))
    if (claimed && (await tryToDelete(id))) count += 1
  }
  return count
}

async function tryToDelete(id: string): Promise<boolean> {
  try {
    return await deleteRemoved(id)
  } catch (error) {
    logUnexpectedError(`Book storage, removing upload ${id}`, error)
    return false
  }
}

/** The files first, then the row, so a failure can be repeated */
async function deleteRemoved(id: string): Promise<boolean> {
  const upload = await findRemovedUpload(db, id)
  if (!upload) return false
  await deleteFiles(id, upload.storageUploadId, upload.pageCount ?? 0)
  await deleteRemovedUpload(db, id)
  return true
}

const DELETES_AT_ONCE = 8

async function deleteFiles(id: string, storageUploadId: string | null, pageCount: number): Promise<void> {
  const storage = bookStorage()
  if (storageUploadId) await storage.abortUpload(originalKey(id), storageUploadId)
  await storage.remove(originalKey(id))
  let page = pageCount
  const deletePages = async () => {
    while (page > 0) await storage.remove(pageKey(id, page--))
  }
  await Promise.all(Array.from({ length: DELETES_AT_ONCE }, deletePages))
}

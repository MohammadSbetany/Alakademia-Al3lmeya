import { createHash, randomUUID } from 'node:crypto'
import { fail, type Outcome } from '@/lib/academics/change'
import { db } from '@/lib/db'
import { claimRemoval, saveCheckProgress } from '@/lib/db/queries/books'
import { bookStorage, PART_BYTES } from '@/lib/storage'
import { UPLOAD_LIFETIME_MS } from './changes'
import { originalKey, pageKey } from './keys'
import { splitPages } from './split'

export const MAX_FILE_BYTES = 500 * 1024 * 1024
const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex')
const stale = fail('academics.staleData')
const partCount = (sizeBytes: number) => Math.ceil(sizeBytes / PART_BYTES)
const findUpload = (id: string) => db.bookUpload.findFirst({ where: { id, removedAt: null } })

/** Also counts as activity, so an upload that is still running is never cleaned up. False: it was removed or published */
async function save(id: string, data: Parameters<typeof db.bookUpload.updateMany>[0]['data']): Promise<boolean> {
  const { count } = await db.bookUpload.updateMany({ where: { id, removedAt: null }, data: { ...data, lastActivityAt: new Date() } })
  return count === 1
}

export async function startUpload(
  userId: string, input: { subjectId: string; fileName: string; sizeBytes: number }
): Promise<Outcome<{ uploadId: string; partBytes: number }>> {
  const originalName = input.fileName.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 200)
  if (!/\.pdf$/i.test(originalName)) return fail('books.notPdf')
  if (input.sizeBytes === 0) return fail('books.damaged')
  if (input.sizeBytes > MAX_FILE_BYTES) return fail('books.tooLarge')
  if (!(await db.subject.findUnique({ where: { id: input.subjectId }, select: { id: true } }))) return stale
  const id = randomUUID()
  // The row first: whatever happens next, the cleanup finds it
  await db.bookUpload.create({
    data: { id, subjectId: input.subjectId, uploadedById: userId, originalName, sizeBytes: input.sizeBytes, lastActivityAt: new Date() },
  })
  await save(id, { storageUploadId: await bookStorage().startUpload(originalKey(id)) })
  return { success: true, data: { uploadId: id, partBytes: PART_BYTES } }
}

/** Sending the same part again replaces it, so a lost answer does no harm */
export async function savePart(uploadId: string, part: number, bytes: Uint8Array<ArrayBuffer>): Promise<Outcome<null>> {
  const upload = await findUpload(uploadId)
  if (!upload?.storageUploadId || part < 1 || part > partCount(upload.sizeBytes)) return stale
  const expected = Math.min(PART_BYTES, upload.sizeBytes - (part - 1) * PART_BYTES)
  if (bytes.length !== expected) return stale
  if (part === 1 && !Buffer.from(bytes.subarray(0, 1024)).includes('%PDF-')) {
    await removeUpload(uploadId)
    return fail('books.notPdf')
  }
  const etag = await bookStorage().putPart(originalKey(uploadId), upload.storageUploadId, part, bytes)
  const data = { etag, sha256: sha256(bytes) }
  if (!(await save(uploadId, {}))) return stale
  await db.bookUploadPart.upsert({ where: { uploadId_part: { uploadId, part } }, create: { uploadId, part, ...data }, update: data })
  return { success: true, data: null }
}

/** Joins the parts. Can be repeated: also after an answer that was lost */
export async function finishUpload(uploadId: string): Promise<Outcome<null>> {
  const upload = await db.bookUpload.findFirst({ where: { id: uploadId, removedAt: null }, include: { parts: { orderBy: { part: 'asc' } } } })
  if (!upload) return stale
  if (upload.contentHash) return { success: true, data: null }
  if (!upload.storageUploadId || upload.parts.length !== partCount(upload.sizeBytes)) return stale
  const key = originalKey(uploadId)
  // The storage may have joined them already, just before the server stopped
  if ((await bookStorage().size(key)) !== upload.sizeBytes) {
    await bookStorage().finishUpload(key, upload.storageUploadId, upload.parts)
    if ((await bookStorage().size(key)) !== upload.sizeBytes) throw new Error('Stored file has another size')
  }
  const contentHash = sha256(upload.parts.map((p) => p.sha256).join(''))
  return (await save(uploadId, { contentHash, storageUploadId: null })) ? { success: true, data: null } : stale
}

export type CheckProgress = { pageCount: number; pagesReady: number }

/** One step of the check: some pages, at most about 15 seconds. The page of admin calls it until all pages are ready */
export async function checkUpload(uploadId: string): Promise<Outcome<CheckProgress>> {
  const upload = await findUpload(uploadId)
  if (!upload?.contentHash) return stale
  const { sizeBytes, pagesReady } = upload
  if (upload.pageCount !== null && pagesReady === upload.pageCount) return { success: true, data: { pageCount: upload.pageCount, pagesReady } }

  const storage = bookStorage()
  let pageCount = 0
  const saveProgress = (ready: number) => saveCheckProgress(db, uploadId, pageCount, ready)
  try {
    const result = await splitPages({
      size: sizeBytes,
      firstPage: pagesReady + 1,
      opened: async (count) => { pageCount = count; if (!(await saveProgress(pagesReady))) throw new Error('Upload was removed') },
      read: async (begin, end) => {
        const { body } = await storage.open(originalKey(uploadId), { start: begin, end: end - 1 })
        return new Uint8Array(await new Response(body).arrayBuffer())
      },
      save: (page, bytes) => storage.put(pageKey(uploadId, page), bytes),
    })
    if ('refused' in result) {
      await removeUpload(uploadId)
      return fail(result.refused === 'password' ? 'books.password' : 'books.damaged')
    }
    if (await saveProgress(result.nextPage - 1)) return { success: true, data: { pageCount, pagesReady: result.nextPage - 1 } }
  } catch (error) {
    if (await findUpload(uploadId)) throw error
  }
  await deleteFiles(uploadId, null, pageCount) // Cancelled meanwhile: this step may have saved pages after the removal
  return stale
}

async function deleteFiles(id: string, storageUploadId: string | null, pageCount: number): Promise<void> {
  const storage = bookStorage()
  if (storageUploadId) await storage.abortUpload(originalKey(id), storageUploadId)
  await storage.remove(originalKey(id))
  let page = pageCount
  await Promise.all(Array.from({ length: 8 }, async () => { while (page > 0) await storage.remove(pageKey(id, page--)) }))
}

/** For cancelling, a refused file and the cleanup. The files go first, then the row, so a failure can be repeated */
export async function removeUpload(id: string, idleSince?: Date): Promise<boolean> {
  if (!(await claimRemoval(db, id, new Date(), idleSince))) return false
  return deleteRemoved(id)
}

async function deleteRemoved(id: string): Promise<boolean> {
  const upload = await db.bookUpload.findFirst({ where: { id, removedAt: { not: null } } })
  if (!upload) return false
  await deleteFiles(id, upload.storageUploadId, upload.pageCount ?? 0)
  await db.bookUpload.deleteMany({ where: { id } })
  return true
}

/** Runs once an hour (2.12). Also finishes removals that a storage failure interrupted */
export async function removeExpiredUploads(now: Date): Promise<number> {
  const idleSince = new Date(now.getTime() - UPLOAD_LIFETIME_MS)
  const rows = await db.bookUpload.findMany({
    where: { OR: [{ removedAt: { not: null } }, { lastActivityAt: { lte: idleSince } }] }, select: { id: true, removedAt: true },
  })
  let removed = 0
  for (const row of rows) if (await (row.removedAt ? deleteRemoved(row.id) : removeUpload(row.id, idleSince))) removed++
  return removed
}

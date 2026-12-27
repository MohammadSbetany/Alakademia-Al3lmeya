import { breakStorage, realStorage, withEachStorage } from './storages'
import { randomUUID } from 'node:crypto'
import { beforeAll, expect, it, vi } from 'vitest'
import { originalKey, pageKey, removeExpiredUploads, removeUpload, savePart, startUpload } from '@/lib/books'
import { db } from '@/lib/db'
import { StorageError } from '@/lib/storage'
import { subject } from '../academics/world'
import { newEdition, newUpload, uploader } from './world'

const HOUR = 60 * 60 * 1000
const now = new Date()
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * HOUR)
const bytes = new Uint8Array(Buffer.from('%PDF-1.7 small'))

let subjectId: string
beforeAll(async () => {
  subjectId = await subject('فقه')
})

/** An upload with one part, or a checked one with its original and 12 pages */
async function upload(kind: 'unfinished' | 'checked', lastActivityAt: Date): Promise<string> {
  let id: string
  if (kind === 'unfinished') {
    const outcome = await startUpload(await uploader(), { subjectId, fileName: 'a.pdf', sizeBytes: bytes.length })
    id = outcome.success ? outcome.data.uploadId : ''
    await savePart(id, 1, bytes)
  } else {
    id = (await newUpload(subjectId, { pageCount: 12, pagesReady: 12, contentHash: 'hash' })).id
    await putFiles(id)
  }
  await db.bookUpload.update({ where: { id }, data: { lastActivityAt } })
  return id
}
async function putFiles(id: string) {
  await realStorage().put(originalKey(id), bytes)
  for (let page = 1; page <= 12; page++) await realStorage().put(pageKey(id, page), bytes)
}
const exists = async (id: string) => (await db.bookUpload.count({ where: { id } })) === 1

withEachStorage((files) => {
  const filesOf = async (id: string) => (await files()).filter((key) => key.includes(id)).length

  it.each(['unfinished', 'checked'] as const)('cancelling an %s upload leaves no row and no file', async (kind) => {
    const id = await upload(kind, now)
    expect(await filesOf(id)).toBeGreaterThan(0)
    expect(await removeUpload(id)).toBe(true)
    expect([await exists(id), await filesOf(id)]).toEqual([false, 0])
    expect(await db.bookUploadPart.count({ where: { uploadId: id } })).toBe(0)
    expect(await removeUpload(id)).toBe(false)
  })

  it('removes uploads after 24 hours without activity, not after 23', async () => {
    const old = [await upload('unfinished', hoursAgo(25)), await upload('checked', hoursAgo(24))]
    const recent = [await upload('unfinished', hoursAgo(23)), await upload('checked', hoursAgo(23.99))]
    expect(await removeExpiredUploads(now)).toBe(2)
    for (const id of old) expect([await exists(id), await filesOf(id)]).toEqual([false, 0])
    for (const id of recent) expect([await exists(id), (await filesOf(id)) > 0]).toEqual([true, true])
    for (const id of recent) await removeUpload(id)
  })

  it('leaves an upload alone when another part arrives', async () => {
    const id = await upload('unfinished', hoursAgo(25))
    await savePart(id, 1, bytes)
    expect(await removeExpiredUploads(now)).toBe(0)
    expect(await exists(id)).toBe(true)
    await removeUpload(id)
  })

  it('finishes a removal that failed, and logs only the ID', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const id = await upload('checked', now)
    breakStorage({ remove: () => Promise.reject(new StorageError('DOWN')) })
    // For admin it is removed: nobody can use it any more
    expect(await removeUpload(id)).toBe(true)
    expect(await db.bookUpload.findUnique({ where: { id } })).toMatchObject({ removedAt: expect.any(Date) })
    expect(await removeExpiredUploads(now)).toBe(0)
    const logged = log.mock.calls.join('\n')
    expect(logged).toContain(`upload ${id} StorageError DOWN`)
    for (const text of ['original.pdf', 'a.pdf', `books/${id}`]) expect(logged).not.toContain(text)

    breakStorage({})
    expect(await removeExpiredUploads(now)).toBe(1)
    expect([await exists(id), await filesOf(id)]).toEqual([false, 0])
    log.mockRestore()
  })

  it('removes the others when one fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const ids = [await upload('checked', hoursAgo(30)), await upload('checked', hoursAgo(29)), await upload('checked', hoursAgo(28))]
    breakStorage({
      remove: (key) => (key.includes(ids[0]) ? Promise.reject(new StorageError('DOWN')) : realStorage().remove(key)),
    })
    expect(await removeExpiredUploads(now)).toBe(2)
    expect(await Promise.all(ids.map(exists))).toEqual([true, false, false])
    breakStorage({})
    expect(await removeExpiredUploads(now)).toBe(1)
    log.mockRestore()
  })

  it('may run twice at the same time', async () => {
    const ids = [await upload('checked', hoursAgo(30)), await upload('unfinished', hoursAgo(30))]
    await Promise.all([removeExpiredUploads(now), removeExpiredUploads(now), removeUpload(ids[0])])
    for (const id of ids) expect([await exists(id), await filesOf(id)]).toEqual([false, 0])
  })

  it('never touches a published book', async () => {
    const edition = await newEdition(await subject(`كتاب ${randomUUID()}`))
    await putFiles(edition.fileId)
    expect(await removeUpload(edition.fileId)).toBe(false)
    await removeExpiredUploads(new Date(now.getTime() + 1000 * HOUR))
    expect(await filesOf(edition.fileId)).toBe(13)
    expect(await db.bookFile.count({ where: { id: edition.fileId } })).toBe(1)
  })
})

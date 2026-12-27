import { breakStorage, realStorage, repairStorage, withEachStorage } from './storages'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { checkUpload, originalKey, pageKey, removeUpload } from '@/lib/books'
import { MAX_PAGES_BYTES } from '@/lib/books/form-rules'
import { SPLIT_LIMITS } from '@/lib/books/split'
import { db } from '@/lib/db'
import { StorageError } from '@/lib/storage'
import { brokenPage, cutPdf, noPages, testPdf } from '../../../scripts/test-pdf'
import { codes, subject } from '../academics/world'
import { uploadFile } from './upload'
import { newEdition, newFile, newUpload } from './world'

let subjectId: string
let book: Awaited<ReturnType<typeof newEdition>>
beforeAll(async () => {
  subjectId = await subject('فقه')
  book = await newEdition(await subject('حديث'))
})
const { stepMs } = SPLIT_LIMITS
afterEach(() => void (SPLIT_LIMITS.stepMs = stepMs))
const onePageForEachStep = () => void (SPLIT_LIMITS.stepMs = -1)

const good = testPdf({ pages: 5 })
const rowOf = (id: string) => db.bookUpload.findUnique({ where: { id } })
const ready = (pageCount: number, pagesReady = pageCount) => ({ success: true, data: { pageCount, pagesReady } })
const down = () => Promise.reject(new StorageError('DOWN'))

withEachStorage((files) => {
  const filesOf = async (id: string) => (await files()).filter((key) => key.includes(id)).sort()
  const allFiles = (id: string, pages: number) =>
    [originalKey(id), ...Array.from({ length: pages }, (_, i) => pageKey(id, i + 1))].sort()

  describe('checking an upload', () => {
    it('makes one file for each page, and leaves the original as it is', async () => {
      const id = await uploadFile(subjectId, good)
      expect(await checkUpload(id)).toEqual(ready(5))
      expect(await filesOf(id)).toEqual(allFiles(id, 5))
      expect(await rowOf(id)).toMatchObject({ pageCount: 5, pagesReady: 5 })
      const { body } = await realStorage().open(originalKey(id))
      expect(Buffer.from(await new Response(body).arrayBuffer()).equals(good)).toBe(true)
      // Again, after an answer that was lost
      breakStorage({ open: down, put: down })
      expect(await checkUpload(id)).toEqual(ready(5))
    })

    it('goes on step by step', async () => {
      onePageForEachStep()
      const id = await uploadFile(subjectId, good)
      for (let page = 1; page <= 5; page++) {
        expect(await checkUpload(id)).toEqual(ready(5, page))
        expect(await filesOf(id)).toEqual(allFiles(id, page))
      }
    })

    // 31 MB became 630 MB, because each page file has a copy of the picture
    it('counts the bytes of all page files, and refuses a file that becomes too large', async () => {
      const pdf = testPdf({ pages: 6, imageBytes: 200_000, sharedImage: true })
      const id = await uploadFile(subjectId, pdf)
      onePageForEachStep()
      await checkUpload(id)
      await checkUpload(id)
      const { pagesBytes } = (await rowOf(id))!
      let stored = 0
      for (const page of [1, 2]) stored += (await realStorage().size(pageKey(id, page)))!
      expect([pagesBytes, stored > 400_000]).toEqual([stored, true])

      // Two more pages have room, but not three
      await db.bookUpload.update({ where: { id }, data: { pagesBytes: MAX_PAGES_BYTES - stored - 1000 } })
      SPLIT_LIMITS.stepMs = stepMs
      expect(codes(await checkUpload(id))).toBe('books.damaged')
      expect(await rowOf(id)).toBeNull()
      expect(await filesOf(id)).toEqual([])
    })

    it('counts as activity', async () => {
      const id = await uploadFile(subjectId, good)
      await db.bookUpload.update({ where: { id }, data: { lastActivityAt: new Date(0) } })
      await checkUpload(id)
      expect(Date.now() - (await rowOf(id))!.lastActivityAt.getTime()).toBeLessThan(5000)
    })

    it.each([
      ['a file that is cut', cutPdf(good), 'books.damaged'],
      ['a file with a broken page', brokenPage(good, 4), 'books.damaged'],
      ['a file without pages', noPages(), 'books.damaged'],
      ['a file with a password', testPdf({ pages: 2, lock: { password: 'x' } }), 'books.password'],
    ])('refuses %s, removes it and leaves the current book', async (_, pdf, error) => {
      const id = await uploadFile(book.subjectId, pdf)
      expect(codes(await checkUpload(id))).toBe(error)
      expect(await rowOf(id)).toBeNull()
      expect(await filesOf(id)).toEqual([])
      expect(await db.bookEdition.findMany({ where: { subjectId: book.subjectId } })).toMatchObject([{ currentFileId: book.fileId }])
    })

    it('does not check an unknown, unfinished or removed upload', async () => {
      const unfinished = await newUpload(subjectId)
      const removed = await newUpload(subjectId, { contentHash: 'hash', removedAt: new Date() })
      for (const id of [randomUUID(), unfinished.id, removed.id]) expect(codes(await checkUpload(id))).toBe('academics.staleData')
    })
  })

  describe('when something fails', () => {
    it.each<[string, Parameters<typeof breakStorage>[0]]>([
      ['reads fail', { open: down }],
      ['saves fail', { put: down }],
      ['a read gives too few bytes', { open: async () => ({ size: good.length, body: new Blob(['x']).stream() }) }],
    ])('keeps the upload when %s, and can be repeated', async (_, calls) => {
      const id = await uploadFile(subjectId, good)
      breakStorage(calls)
      await expect(checkUpload(id)).rejects.toThrow(StorageError)
      expect(await rowOf(id)).toMatchObject({ removedAt: null, pagesReady: 0 })
      repairStorage()
      expect(await checkUpload(id)).toEqual(ready(5))
      expect(await filesOf(id)).toEqual(allFiles(id, 5))
    })

    it('leaves no file when it is cancelled during a step', async () => {
      const id = await uploadFile(subjectId, good)
      let saves = 0
      breakStorage({
        put: async (key, bytes) => {
          if (++saves === 2) expect(await removeUpload(id)).toBe(true)
          await wait(20) // So that this file is written after the removal
          await realStorage().put(key, bytes)
        },
      })
      expect(codes(await checkUpload(id))).toBe('academics.staleData')
      expect(saves).toBeGreaterThan(1)
      expect(await filesOf(id)).toEqual([])
      expect(await rowOf(id)).toBeNull()
    })

    // The upload has no row in both cases, but these files belong to a book
    it('keeps the files when the upload was published during a slow step', async () => {
      const id = await uploadFile(subjectId, good)
      const slow = async (key: string, bytes: Uint8Array<ArrayBuffer>) => {
        await realStorage().put(key, bytes)
        if (key !== pageKey(id, 5)) return
        await newFile(book.id, { id })
        await db.bookUpload.delete({ where: { id } })
      }
      breakStorage({ put: slow })
      expect(codes(await checkUpload(id))).toBe('academics.staleData')
      expect(await filesOf(id)).toEqual(allFiles(id, 5))
    })

    it('runs one step at a time, whatever the uploads and admins', async () => {
      const ids = [await uploadFile(subjectId, good), await uploadFile(subjectId, good), await uploadFile(book.subjectId, good)]
      const order: string[] = []
      breakStorage({
        put: async (key, bytes) => {
          order.push(key.split('/')[1])
          await wait(200)
          await realStorage().put(key, bytes)
        },
      })
      expect(await Promise.all(ids.map(checkUpload))).toEqual([ready(5), ready(5), ready(5)])
      // Each upload once: the pages of two uploads are never mixed
      expect(order.filter((id, i) => id !== order[i - 1])).toHaveLength(3)
    })

    it('goes on after the step before it, also when that one fails', async () => {
      onePageForEachStep()
      const id = await uploadFile(subjectId, good)
      let reads = 0
      breakStorage({ open: (key, part) => (++reads === 1 ? down() : realStorage().open(key, part)) })
      const steps = await Promise.allSettled([checkUpload(id), checkUpload(id), checkUpload(id)])
      expect(steps.map(({ status }) => status)).toEqual(['rejected', 'fulfilled', 'fulfilled'])
      // Each step looked at the upload after its wait
      expect(await rowOf(id)).toMatchObject({ pageCount: 5, pagesReady: 2 })
    })

    it('two steps at once on two servers give the same result', async () => {
      // A second copy of the program knows nothing of the first one
      vi.resetModules()
      const { checkUpload: checkOnOther } = await import('@/lib/books')
      const other = await import('@/lib/books/split')
      expect(checkOnOther).not.toBe(checkUpload)
      onePageForEachStep()
      other.SPLIT_LIMITS.stepMs = -1
      const id = await uploadFile(subjectId, good)
      expect(await Promise.all([checkUpload(id), checkOnOther(id)])).toEqual([ready(5, 1), ready(5, 1)])

      // A slow step for page 2, and a fast one for all pages
      let saves = 0
      breakStorage({
        put: async (key, bytes) => {
          if (++saves === 1) await wait(3000)
          await realStorage().put(key, bytes)
        },
      })
      const slow = checkUpload(id)
      await vi.waitFor(() => expect(saves).toBe(1), 5000)
      other.SPLIT_LIMITS.stepMs = stepMs
      expect(await checkOnOther(id)).toEqual(ready(5))
      expect(codes(await slow)).toBe('saved')
      expect(await rowOf(id)).toMatchObject({ pagesReady: 5 })
      expect(await filesOf(id)).toEqual(allFiles(id, 5))
    }, 20_000)
  })
})

import { breakStorage, realStorage, withEachStorage } from './storages'
import { randomBytes, randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { finishUpload, originalKey, removeUpload, savePart, startUpload } from '@/lib/books'
import { MAX_FILE_BYTES } from '@/lib/books/form-rules'
import { db } from '@/lib/db'
import { PART_BYTES, StorageError } from '@/lib/storage'
import { codes, subject } from '../academics/world'
import { uploader } from './world'

let admin: string
let subjectId: string
beforeAll(async () => {
  admin = await uploader()
  subjectId = await subject('فقه')
})

/** Bytes that begin like a PDF */
function pdfBytes(size: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(randomBytes(size))
  bytes.set(Buffer.from('%PDF-1.7\n'))
  return bytes
}
const whole = pdfBytes(2 * PART_BYTES + 777)
const partOf = (bytes: Uint8Array<ArrayBuffer>, part: number) => bytes.slice((part - 1) * PART_BYTES, part * PART_BYTES)

async function start(sizeBytes = whole.length): Promise<string> {
  const outcome = await startUpload(admin, { subjectId, fileName: 'book.pdf', sizeBytes })
  if (!outcome.success) throw new Error(codes(outcome))
  return outcome.data.uploadId
}
async function send(id: string, parts: number[], bytes = whole) {
  for (const part of parts) expect(codes(await savePart(id, part, partOf(bytes, part)))).toBe('saved')
}
const stored = async (id: string) => {
  const { body } = await realStorage().open(originalKey(id))
  return Buffer.from(await new Response(body).arrayBuffer())
}
const rowOf = (id: string) => db.bookUpload.findUnique({ where: { id }, include: { parts: { orderBy: { part: 'asc' } } } })

describe('starting an upload', () => {
  withEachStorage((files) => {
    it.each<[string, { fileName?: string; sizeBytes?: number; subjectId?: string }, string]>([
      ['another kind of file', { fileName: 'book.docx' }, 'books.notPdf'],
      ['a name without an ending', { fileName: 'pdf' }, 'books.notPdf'],
      // Shown as "bookfdp.exe" by a direction character
      ['a hidden ending', { fileName: 'book.pdf\u202e.exe' }, 'books.notPdf'],
      ['an empty file', { sizeBytes: 0 }, 'books.damaged'],
      ['a file above 500 MB', { sizeBytes: MAX_FILE_BYTES + 1 }, 'books.tooLarge'],
      ['an unknown subject', { subjectId: randomUUID() }, 'academics.staleData'],
    ])('refuses %s, and stores nothing', async (_case, wrong, error) => {
      const before = [await db.bookUpload.count(), (await files()).length]
      const input = { subjectId, fileName: 'book.pdf', sizeBytes: 1000, ...wrong }
      expect(codes(await startUpload(admin, input))).toBe(error)
      expect([await db.bookUpload.count(), (await files()).length]).toEqual(before)
    })

    it('saves who uploads what, with a clean name', async () => {
      const fileName = ' كتاب\u202e\n الفقه.PDF '
      const outcome = await startUpload(admin, { subjectId, fileName, sizeBytes: MAX_FILE_BYTES })
      if (!outcome.success) throw new Error(codes(outcome))
      expect(outcome.data.partBytes).toBe(PART_BYTES)
      expect(await rowOf(outcome.data.uploadId)).toMatchObject({
        subjectId, uploadedById: admin, originalName: 'كتاب الفقه.PDF', sizeBytes: MAX_FILE_BYTES,
        contentHash: null, pageCount: null, pagesReady: 0, removedAt: null, parts: [],
      })
      // The key of the storage has no name, and never goes to the browser
      expect(Object.keys(outcome.data).sort()).toEqual(['partBytes', 'uploadId'])
    })

    it('cuts a long name, but keeps its ending', async () => {
      const outcome = await startUpload(admin, { subjectId, fileName: `${'😀'.repeat(300)}.pdf`, sizeBytes: 1 })
      const row = await rowOf(outcome.success ? outcome.data.uploadId : '')
      expect(row!.originalName).toBe(`${'😀'.repeat(196)}.pdf`)
    })

    it('leaves a row for the cleanup when the storage fails, and says so', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const before = await db.bookUpload.count()
      breakStorage({ startUpload: () => Promise.reject(new StorageError('DOWN')) })
      await expect(start()).rejects.toThrow('books.saveFailed')
      expect(await db.bookUpload.count()).toBe(before + 1)
      expect(log.mock.calls.join()).toContain('StorageError DOWN')
      expect(log.mock.calls.join()).not.toContain('book.pdf')
      log.mockRestore()
    })

    // Nobody else knows the ID that the storage gave, so the cleanup could never delete this file
    it.each<[string, (id: string) => Promise<unknown>, string]>([
      ['it is removed meanwhile', (id) => removeUpload(id), 'academics.staleData'],
      ['the database refuses the ID', () => Promise.resolve(), 'books.saveFailed'],
    ])('leaves no file when %s', async (_case, meanwhile, error) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const before = await files()
      breakStorage({
        startUpload: async (key) => {
          const id = await realStorage().startUpload(key)
          await meanwhile(key.split('/')[1])
          return id
        },
      })
      const save = vi.spyOn(db.bookUpload, 'updateMany')
      if (error === 'books.saveFailed') save.mockRejectedValue(new Error('no connection'))
      const outcome = await startUpload(admin, { subjectId, fileName: 'book.pdf', sizeBytes: 1000 }).finally(() => save.mockRestore())
      log.mockRestore()
      expect(codes(outcome)).toBe(error)
      expect(await files()).toEqual(before)
    })
  })
})

describe('the parts', () => {
  withEachStorage((files) => {
    it('are joined to the same bytes, also out of order and sent again', async () => {
      const id = await start()
      // Wrong bytes, then the right ones
      expect(codes(await savePart(id, 2, pdfBytes(PART_BYTES)))).toBe('saved')
      await send(id, [3, 2, 1, 3])
      expect((await rowOf(id))!.parts.map(({ part }) => part)).toEqual([1, 2, 3])
      expect(codes(await finishUpload(id))).toBe('saved')
      expect((await stored(id)).equals(whole)).toBe(true)
      expect(await rowOf(id)).toMatchObject({ storageUploadId: null, contentHash: expect.stringMatching(/^[0-9a-f]{64}$/) })
      // A second time
      expect(codes(await finishUpload(id))).toBe('saved')
      expect(codes(await savePart(id, 1, partOf(whole, 1)))).toBe('academics.staleData')
      expect((await stored(id)).equals(whole)).toBe(true)
    })

    it('may arrive at the same time, also twice', async () => {
      const id = await start()
      const outcomes = await Promise.all([1, 2, 3, 1, 2, 3].map((part) => savePart(id, part, partOf(whole, part))))
      expect(outcomes.map(codes)).toEqual(Array(6).fill('saved'))
      expect(codes(await finishUpload(id))).toBe('saved')
      expect((await stored(id)).equals(whole)).toBe(true)
    })

    it('have the same hash for the same file, and another one for another file', async () => {
      const small = pdfBytes(5000)
      const hashes: (string | null)[] = []
      for (const bytes of [small, small, pdfBytes(5000)]) {
        const id = await start(bytes.length)
        await send(id, [1], bytes)
        await finishUpload(id)
        hashes.push((await rowOf(id))!.contentHash)
      }
      expect(hashes[0]).toBe(hashes[1])
      expect(hashes[2]).not.toBe(hashes[0])
    })

    it('are refused with a wrong number or length', async () => {
      const id = await start()
      const wrong: [number, Uint8Array<ArrayBuffer>][] = [
        [0, partOf(whole, 1)], [-1, partOf(whole, 1)], [4, partOf(whole, 3)], [1.5, partOf(whole, 1)],
        [1, partOf(whole, 1).slice(1)], [3, partOf(whole, 1)], [3, partOf(whole, 3).slice(1)], [2, new Uint8Array(0)],
      ]
      for (const [part, bytes] of wrong) expect(codes(await savePart(id, part, bytes))).toBe('academics.staleData')
      expect(codes(await savePart(randomUUID(), 1, partOf(whole, 1)))).toBe('academics.staleData')
      expect((await rowOf(id))!.parts).toEqual([])
    })

    it('that do not begin like a PDF remove the upload at once', async () => {
      const before = await files()
      for (const start1 of ['PK\x03\x04', '<html>', `${' '.repeat(1020)}%PDF-1.7`]) {
        const bytes = new Uint8Array(PART_BYTES)
        bytes.set(Buffer.from(start1))
        const id = await start()
        expect(codes(await savePart(id, 1, bytes))).toBe('books.notPdf')
        expect(await rowOf(id)).toBeNull()
      }
      expect(await files()).toEqual(before)
    })

    it('may have a few other bytes before the mark of a PDF', async () => {
      const bytes = new Uint8Array(2000)
      bytes.set(Buffer.from('%PDF-1.4'), 1000)
      await send(await start(bytes.length), [1], bytes)
    })

    it('can be sent again after the storage failed', async () => {
      const id = await start()
      breakStorage({ putPart: () => Promise.reject(new StorageError('DOWN')) })
      await expect(savePart(id, 1, partOf(whole, 1))).rejects.toThrow('DOWN')
      expect((await rowOf(id))!.parts).toEqual([])
      breakStorage({})
      await send(id, [1])
    })
  })
})

describe('joining', () => {
  withEachStorage((files) => {
    it('needs every part', async () => {
      const id = await start()
      await send(id, [1, 3])
      expect(codes(await finishUpload(id))).toBe('academics.staleData')
      expect(await realStorage().size(originalKey(id))).toBeNull()
      await send(id, [2])
      expect(codes(await finishUpload(id))).toBe('saved')
    })

    it('goes on after an answer that was lost', async () => {
      const id = await start()
      await send(id, [1, 2, 3])
      breakStorage({
        finishUpload: async (...input) => {
          await realStorage().finishUpload(...input)
          throw new StorageError('LOST')
        },
      })
      expect(codes(await finishUpload(id))).toBe('saved')

      // The server stopped before the database knew
      await db.bookUpload.update({ where: { id }, data: { contentHash: null, storageUploadId: randomUUID() } })
      breakStorage({ finishUpload: () => Promise.reject(new Error('not needed')) })
      expect(codes(await finishUpload(id))).toBe('saved')
      expect((await stored(id)).equals(whole)).toBe(true)
    })

    it('works for several requests at once', async () => {
      const id = await start()
      await send(id, [1, 2, 3])
      const outcomes = await Promise.all(Array.from({ length: 4 }, () => finishUpload(id)))
      expect(outcomes.map(codes)).toEqual(Array(4).fill('saved'))
      expect((await stored(id)).equals(whole)).toBe(true)
    })

    it('can be repeated after the storage failed', async () => {
      const id = await start()
      await send(id, [1, 2, 3])
      breakStorage({ finishUpload: () => Promise.reject(new StorageError('DOWN')) })
      await expect(finishUpload(id)).rejects.toThrow('DOWN')
      breakStorage({})
      expect(codes(await finishUpload(id))).toBe('saved')
    })

    it('leaves nothing when the upload is cancelled meanwhile', async () => {
      const id = await start()
      await send(id, [1, 2, 3])
      const before = (await files()).filter((key) => !key.includes(id))
      breakStorage({
        finishUpload: async (...input) => {
          await realStorage().finishUpload(...input)
          // Its removal is complete before this answer arrives, but the join writes the file once more
          const bytes = await stored(id)
          expect(await removeUpload(id)).toBe(true)
          await realStorage().put(originalKey(id), new Uint8Array(bytes))
        },
      })
      expect(codes(await finishUpload(id))).toBe('academics.staleData')
      expect(await rowOf(id)).toBeNull()
      expect(await files()).toEqual(before)
    })

    // A slow request must not take away the files of a book that was published meanwhile
    it('never deletes the files of a published book', async () => {
      const id = await start()
      await send(id, [1, 2, 3])
      expect(codes(await finishUpload(id))).toBe('saved')
      await db.bookUpload.update({ where: { id }, data: { contentHash: null, storageUploadId: randomUUID() } })
      const size = vi.fn(realStorage().size)
      breakStorage({
        size: async (key) => {
          // Published just now
          const row = await db.bookUpload.findUnique({ where: { id } })
          if (row) {
            const editionId = randomUUID()
            await db.$transaction([
              db.bookEdition.create({ data: { id: editionId, subjectId: await subject(`سريع ${editionId}`), currentFileId: id } }),
              db.bookFile.create({
                data: {
                  id, editionId, originalName: 'book.pdf', sizeBytes: whole.length, pageCount: 1, contentHash: 'hash',
                  uploadedById: admin, uploadedAt: new Date(),
                },
              }),
              db.bookUpload.delete({ where: { id } }),
            ])
          }
          return size(key)
        },
      })
      expect(codes(await finishUpload(id))).toBe('academics.staleData')
      expect((await stored(id)).equals(whole)).toBe(true)
      expect(await removeUpload(id)).toBe(false)
      expect((await stored(id)).equals(whole)).toBe(true)
    })
  })
})

import { clearCookies, redirectOf } from '../setup/next-mocks'
import { breakStorage, repairStorage, withEachStorage } from './storages'
import { refresh } from 'next/cache'
import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelBookUpload, startBookUpload } from '@/app/actions/books'
import { POST as check } from '@/app/api/books/uploads/[uploadId]/check/route'
import { PUT as putPart } from '@/app/api/books/uploads/[uploadId]/parts/[part]/route'
import { createSession } from '@/lib/auth'
import { originalKey } from '@/lib/books'
import { MAX_FILE_BYTES } from '@/lib/books/form-rules'
import { db } from '@/lib/db'
import { PART_BYTES, StorageError } from '@/lib/storage'
import { cutPdf, testPdf } from '../../../scripts/test-pdf'
import { itIsAnAdminAction } from '../academics/action-checks'
import { codes, subject } from '../academics/world'
import { startBuiltServer } from '../setup/built-server'
import { logInAs } from '../setup/log-in'
import { newUpload, uploader } from './world'

const ORIGIN = 'https://academy.example'
const bytes = new Uint8Array(Buffer.from('%PDF-1.7 a small file'))
const FORBIDDEN = { success: false, error: 'auth.actionForbidden' }

let subjectId: string
beforeAll(async () => {
  subjectId = await subject('فقه')
})
beforeEach(() => {
  clearCookies()
  vi.mocked(refresh).mockClear()
})

function newRequest(method: string, body: BodyInit | null, headers: Record<string, string | undefined> = {}) {
  const all = { host: 'academy.example', origin: ORIGIN, 'content-length': String((body as Uint8Array)?.length ?? 0), ...headers }
  const given = Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== undefined)
  const request = new Request(`${ORIGIN}/api`, { method, body })
  // Request does not take every header, but Next.js gives them all to the route
  Object.defineProperty(request, 'headers', { value: new Headers(given) })
  return { request, read: vi.spyOn(request, 'arrayBuffer') }
}
async function send(uploadId: string, part = '1', headers?: Record<string, string | undefined>, body: Uint8Array<ArrayBuffer> = bytes) {
  const { request, read } = newRequest('PUT', body, headers)
  const response = await putPart(request, { params: Promise.resolve({ uploadId, part }) })
  return { status: response.status, answer: await response.json(), read }
}
async function sendCheck(uploadId: string, headers?: Record<string, string | undefined>) {
  const response = await check(newRequest('POST', null, headers).request, { params: Promise.resolve({ uploadId }) })
  return { status: response.status, answer: await response.json() }
}
/** An upload that waits for one part */
async function waiting(sizeBytes = bytes.length) {
  await logInAs('ADMIN')
  const outcome = await startBookUpload({ subjectId, fileName: 'secret-name.pdf', sizeBytes })
  if (!outcome.success) throw new Error(codes(outcome))
  clearCookies()
  return outcome.data.uploadId
}
const partsOf = (uploadId: string) => db.bookUploadPart.count({ where: { uploadId } })

withEachStorage((files) => {
  describe('the route for one part', () => {
    it('saves the part for an admin', async () => {
      const id = await waiting()
      await logInAs('ADMIN')
      expect(await send(id)).toMatchObject({ status: 200, answer: { success: true, data: null } })
      expect(await partsOf(id)).toBe(1)
    })

    it.each(['TEACHER', 'STUDENT'] as const)('refuses a %s before the body is read, and stores nothing', async (role) => {
      const id = await waiting()
      await logInAs(role)
      const { status, answer, read } = await send(id)
      expect([status, answer]).toEqual([403, FORBIDDEN])
      expect(read).not.toHaveBeenCalled()
      expect(await partsOf(id)).toBe(0)
      // An unknown upload gives them the same answer
      expect((await send(randomUUID())).answer).toEqual(FORBIDDEN)
    })

    it('sends a visitor and a deactivated admin to the login page', async () => {
      const id = await waiting()
      expect(await redirectOf(() => send(id))).toBe('/login')
      const admin = await logInAs('ADMIN')
      await db.user.update({ where: { id: admin.id }, data: { deactivatedAt: new Date() } })
      expect(await redirectOf(() => send(id))).toBe('/login?expired=1')
      expect(await partsOf(id)).toBe(0)
    })

    it.each([undefined, 'null', '', 'https://evil.example', 'https://academy.example.evil.example', 'https://academy.example:8443'])(
      'refuses the origin %s',
      async (origin) => {
        const id = await waiting()
        await logInAs('ADMIN')
        const { status, answer, read } = await send(id, '1', { origin })
        expect([status, answer]).toEqual([403, FORBIDDEN])
        expect(read).not.toHaveBeenCalled()
        expect(await partsOf(id)).toBe(0)
      }
    )

    it('knows the address of the site behind a proxy', async () => {
      const id = await waiting()
      await logInAs('ADMIN')
      const proxied = { host: 'internal:3000', 'x-forwarded-host': 'academy.example' }
      expect((await send(id, '1', proxied)).status).toBe(200)
      expect((await send(id, '1', { ...proxied, 'x-forwarded-host': 'other.example' })).status).toBe(403)
    })

    it.each([undefined, '0', '-5', 'x', String(PART_BYTES + 1), String(MAX_FILE_BYTES)])(
      'does not read a body with the length %s',
      async (length) => {
        const id = await waiting()
        await logInAs('ADMIN')
        const { status, answer, read } = await send(id, '1', { 'content-length': length })
        expect([status, codes(answer)]).toEqual([200, 'academics.staleData'])
        expect(read).not.toHaveBeenCalled()
      }
    )

    it.each([['not-an-id', '1'], ['', '1'], ['../../x', '1'], [randomUUID(), '1'], [null, '0'], [null, '2'], [null, '1e0'], [null, '-1'], [null, '1000']])(
      'refuses the address %s, part %s',
      async (id, part) => {
        const upload = await waiting()
        await logInAs('ADMIN')
        expect(await send(id ?? upload, part)).toMatchObject({ status: 200, answer: { error: 'academics.staleData' } })
        expect(await partsOf(upload)).toBe(0)
      }
    )

    it('says at once that a file is not a PDF', async () => {
      const id = await waiting()
      await logInAs('ADMIN')
      const wrong = new Uint8Array(bytes.length)
      expect(await send(id, '1', {}, wrong)).toMatchObject({ status: 200, answer: { error: 'books.notPdf' } })
      expect((await files()).filter((key) => key.includes(id))).toEqual([])
    })

    it('answers 503 while the storage is off, and logs only the ID and the part', async () => {
      const id = await waiting()
      await logInAs('ADMIN')
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      breakStorage({ putPart: () => Promise.reject(new StorageError('DOWN')) })
      expect(await send(id)).toMatchObject({ status: 503, answer: { success: false, error: 'books.saveFailed' } })
      const logged = log.mock.calls.join('\n')
      log.mockRestore()
      expect(logged).toContain(`Book storage, upload ${id}, part 1 StorageError DOWN`)
      expect(logged).not.toContain('secret-name')
      expect(logged).not.toContain(originalKey(id))
      repairStorage()
      expect((await send(id)).status).toBe(200)
    })
  })

  describe('the route for the check', () => {
    const good = new Uint8Array(testPdf({ pages: 3 }))
    const sent = async (file = good) => {
      const id = await waiting(file.length)
      await logInAs('ADMIN')
      expect((await send(id, '1', {}, file)).status).toBe(200)
      clearCookies()
      return id
    }
    const pagesReady = async (id: string) => (await db.bookUpload.findUnique({ where: { id } }))?.pagesReady

    it('joins the parts and makes the page files for an admin', async () => {
      const id = await sent()
      await logInAs('ADMIN')
      const done = { status: 200, answer: { success: true, data: { pageCount: 3, pagesReady: 3 } } }
      expect(await sendCheck(id)).toEqual(done)
      expect(await sendCheck(id)).toEqual(done)
    })

    it('says that a file is damaged', async () => {
      const id = await sent(new Uint8Array(cutPdf(Buffer.from(good))))
      await logInAs('ADMIN')
      expect(await sendCheck(id)).toMatchObject({ status: 200, answer: { success: false, error: 'books.damaged' } })
      expect((await files()).filter((key) => key.includes(id))).toEqual([])
    })

    it('does nothing for a teacher, a student, a visitor, a deactivated admin and another site', async () => {
      const id = await sent()
      for (const role of ['TEACHER', 'STUDENT'] as const) {
        await logInAs(role)
        expect(await sendCheck(id)).toEqual({ status: 403, answer: FORBIDDEN })
      }
      clearCookies()
      expect(await redirectOf(() => sendCheck(id))).toBe('/login')
      const admin = await logInAs('ADMIN')
      for (const origin of [undefined, 'null', 'https://evil.example']) {
        expect(await sendCheck(id, { origin })).toEqual({ status: 403, answer: FORBIDDEN })
      }
      await db.user.update({ where: { id: admin.id }, data: { deactivatedAt: new Date() } })
      expect(await redirectOf(() => sendCheck(id))).toBe('/login?expired=1')
      expect(await pagesReady(id)).toBe(0)
      expect((await files()).filter((key) => key.includes(`${id}/pages`))).toEqual([])
    })

    it('refuses an unknown ID, and an upload with missing parts', async () => {
      const id = await waiting()
      await logInAs('ADMIN')
      for (const wrong of ['x', '', '../../x', randomUUID(), id]) {
        expect(await sendCheck(wrong)).toMatchObject({ status: 200, answer: { error: 'academics.staleData' } })
      }
    })

    it('answers 503 while the storage is off, logs only the ID, and can be repeated', async () => {
      const id = await sent()
      await logInAs('ADMIN')
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      breakStorage({ open: () => Promise.reject(new StorageError('DOWN')) })
      expect(await sendCheck(id)).toMatchObject({ status: 503, answer: { success: false, error: 'books.saveFailed' } })
      const logged = log.mock.calls.join('\n')
      log.mockRestore()
      expect(logged).toContain(`Book storage, check of upload ${id} StorageError DOWN`)
      expect(logged).not.toContain('secret-name')
      expect(logged).not.toContain(originalKey(id))
      repairStorage()
      expect((await sendCheck(id)).status).toBe(200)
    })
  })

  describe('the actions', () => {
    it('start an upload in the name of the admin of the session', async () => {
      const admin = await logInAs('ADMIN')
      const outcome = await startBookUpload({ subjectId, fileName: 'a.pdf', sizeBytes: 10 })
      const id = outcome.success ? outcome.data.uploadId : ''
      expect(outcome).toEqual({ success: true, data: { uploadId: id, partBytes: PART_BYTES } })
      expect(await db.bookUpload.findUnique({ where: { id } })).toMatchObject({ uploadedById: admin.id, subjectId })
      // The progress on the page must not be lost
      expect(refresh).not.toHaveBeenCalled()
    })

    it('answer with the error of the file', async () => {
      await logInAs('ADMIN')
      const input = { subjectId, fileName: 'a.pdf', sizeBytes: 10 }
      expect(codes(await startBookUpload({ ...input, sizeBytes: MAX_FILE_BYTES + 1 }))).toBe('books.tooLarge')
      expect(codes(await startBookUpload({ ...input, fileName: 'a.exe' }))).toBe('books.notPdf')
    })

    it('answer with books.saveFailed while the storage is off', async () => {
      await logInAs('ADMIN')
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      breakStorage({ startUpload: () => Promise.reject(new StorageError('DOWN')) })
      expect(codes(await startBookUpload({ subjectId, fileName: 'secret-name.pdf', sizeBytes: 10 }))).toBe('books.saveFailed')
      expect(log.mock.calls.join()).not.toContain('secret-name')
      log.mockRestore()
    })

    // Otherwise the removal could not build the names of the files
    it('and the routes know an ID in capital letters', async () => {
      const uploadId = await waiting()
      const capitals = uploadId.toUpperCase()
      await logInAs('ADMIN')
      expect((await send(capitals)).answer).toEqual({ success: true, data: null })
      expect((await sendCheck(capitals)).answer).toMatchObject({ error: 'books.damaged' }) // It is only 21 bytes of text
      const second = await waiting()
      await logInAs('ADMIN')
      expect(codes(await cancelBookUpload({ uploadId: second.toUpperCase() }))).toBe('saved')
      expect((await files()).filter((key) => key.includes(uploadId) || key.includes(second))).toEqual([])
    })

    it('cancel an upload once', async () => {
      const uploadId = await waiting()
      await logInAs('ADMIN')
      expect(codes(await cancelBookUpload({ uploadId }))).toBe('saved')
      expect(refresh).toHaveBeenCalledTimes(1)
      expect((await files()).filter((key) => key.includes(uploadId))).toEqual([])
      expect(codes(await cancelBookUpload({ uploadId }))).toBe('academics.staleData')
    })
  })
})

describe('startBookUpload', () => {
  const nothingNew = async (run: () => Promise<unknown>) => {
    const before = await db.bookUpload.count()
    await run()
    expect(await db.bookUpload.count()).toBe(before)
  }
  itIsAnAdminAction(startBookUpload, () => ({ subjectId, fileName: 'a.pdf', sizeBytes: 10 }), [
    { subjectId: 'x' }, { fileName: 5 }, { fileName: 'x'.repeat(1001) }, { sizeBytes: -1 }, { sizeBytes: 1.5 }, { sizeBytes: '10' },
    { uploadedById: randomUUID() },
  ])

  it('saves no upload for a teacher and a student', async () => {
    for (const role of ['TEACHER', 'STUDENT'] as const) {
      await logInAs(role)
      await nothingNew(() => startBookUpload({ subjectId, fileName: 'a.pdf', sizeBytes: 10 }))
    }
  })
})

describe('cancelBookUpload', () => {
  let uploadId: string
  beforeAll(async () => {
    uploadId = (await newUpload(subjectId)).id
  })
  itIsAnAdminAction(cancelBookUpload, () => ({ uploadId }), [{ uploadId: 'x' }, { uploadId: null }])

  it('has not removed anything for them', async () => {
    expect(await db.bookUpload.findUnique({ where: { id: uploadId } })).toMatchObject({ removedAt: null })
  })
})

describe('on the built site', () => {
  let server: Awaited<ReturnType<typeof startBuiltServer>>
  let cookie: string
  beforeAll(async () => {
    const { token } = await db.$transaction(async (tx) => createSession(tx, await uploader(), null, false))
    cookie = `session=${token}`
    server = await startBuiltServer()
  }, 30_000)
  afterAll(() => server?.stop())
  afterEach(repairStorage)

  const put = (id: string, part: number, body: Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}) =>
    fetch(`${server.url}/api/books/uploads/${id}/parts/${part}`, {
      method: 'PUT', body, redirect: 'manual', headers: { origin: server.url, cookie, ...headers },
    })

  // proxy.ts makes Next.js keep the body, and cut it after 10 MB
  it('takes a part of 5 MiB, byte for byte', async () => {
    const whole = new Uint8Array(PART_BYTES + 5).map((_, i) => (i * 7) % 251)
    whole.set(Buffer.from('%PDF-1.7'))
    const id = await startWithServerStorage(whole.length)
    const response = await put(id, 1, whole.slice(0, PART_BYTES))
    expect([response.status, await response.json()]).toEqual([200, { success: true, data: null }])
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect((await put(id, 2, whole.slice(PART_BYTES))).status).toBe(200)
    const { createHash } = await import('node:crypto')
    const parts = await db.bookUploadPart.findMany({ where: { uploadId: id }, orderBy: { part: 'asc' } })
    const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
    expect(parts.map((part) => part.sha256)).toEqual([hash(whole.slice(0, PART_BYTES)), hash(whole.slice(PART_BYTES))])
  })

  it('refuses a larger part, a visitor and another site', async () => {
    const id = await startWithServerStorage(2 * PART_BYTES)
    const larger = await put(id, 1, new Uint8Array(PART_BYTES + 1))
    expect(await larger.json()).toMatchObject({ success: false, error: 'academics.staleData' })
    expect((await put(id, 1, bytes, { origin: 'https://evil.example' })).status).toBe(403)
    const visitor = await put(id, 1, bytes, { cookie: '' })
    expect([visitor.status, visitor.headers.get('location')]).toEqual([307, '/login'])
    expect(await partsOf(id)).toBe(0)
  })

  /** The server has its own storage, in the folder of this test file */
  async function startWithServerStorage(sizeBytes: number): Promise<string> {
    const { createLocalStorage } = await import('@/lib/storage/local')
    const { id } = await newUpload(subjectId, { sizeBytes })
    const storageUploadId = await createLocalStorage(process.env.STORAGE_LOCAL_DIR!).startUpload(originalKey(id))
    await db.bookUpload.update({ where: { id }, data: { storageUploadId } })
    return id
  }
})

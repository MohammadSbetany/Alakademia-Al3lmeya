import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { get as httpGet } from 'node:http'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createSession } from '@/lib/auth'
import { originalKey } from '@/lib/books'
import { db } from '@/lib/db'
import { createLocalStorage } from '@/lib/storage/local'
import { createS3Storage } from '@/lib/storage/s3'
import { member, subject, user, year } from '../academics/world'
import { startBuiltServer } from '../setup/built-server'
import { s3Variables, startS3Server } from '../storage/s3-server'
import { newBook, newUpload, replaceFile, teach } from './world'

const FILE = new Uint8Array(randomBytes(300_000))
const LARGE = 60 * 1024 * 1024

let yearId: string
let admin: string
beforeAll(async () => {
  yearId = await year(2030)
  admin = await cookieOf(await user('ADMIN'))
})

async function cookieOf(userId: string) {
  const { token } = await db.$transaction((tx) => createSession(tx, userId, null, false))
  return `session=${token}`
}

describe.each(['local', 's3'])('on the built site with the driver %s', (driver) => {
  let s3: Awaited<ReturnType<typeof startS3Server>>
  let server: Awaited<ReturnType<typeof startBuiltServer>>
  let storage: ReturnType<typeof createLocalStorage>
  let book: Omit<Awaited<ReturnType<typeof newBook>>, 'fileId'> & { fileId: string }
  let teacherId: string
  let teacher: string
  beforeAll(async () => {
    s3 = await startS3Server()
    storage = driver === 'local' ? createLocalStorage(process.env.STORAGE_LOCAL_DIR!) : createS3Storage(s3.config)
    server = await startBuiltServer(driver === 'local' ? {} : s3Variables(s3.config))
    const own = await newBook(yearId)
    book = { ...own, fileId: await replaceWith(own.id, FILE) }
    teacherId = await user('TEACHER')
    await teach(teacherId, book.offeringId)
    teacher = await cookieOf(teacherId)
  }, 30_000)
  afterAll(async () => {
    await server?.stop()
    await s3?.stop()
  })

  /** A new current file with these bytes */
  async function replaceWith(editionId: string, bytes: Uint8Array<ArrayBuffer>) {
    const id = await replaceFile(editionId, { sizeBytes: bytes.length })
    await storage.put(originalKey(id), bytes)
    return id
  }
  const ask = (fileId: string, cookie: string, headers: Record<string, string> = {}, method = 'GET') =>
    fetch(`${server.url}/api/books/files/${fileId}/download`, { method, redirect: 'manual', headers: { ...headers, cookie } })
  const bytesOf = async (response: Response) => new Uint8Array(await response.arrayBuffer())
  /** A refusal for a person who pressed the link, and for a browser that continues a download */
  async function refusal(fileId: string, cookie: string) {
    const [link, more] = [await ask(fileId, cookie), await ask(fileId, cookie, { range: 'bytes=5-' })]
    expect([link.status, (await bytesOf(more)).length]).toEqual([303, 0])
    for (const { headers } of [link, more]) {
      expect(headers.get('cache-control')).toBe('private, no-store')
      expect(headers.get('content-disposition')).toBeNull()
    }
    return [link.headers.get('location'), more.status]
  }

  it('gives the file byte for byte, with its length and its Arabic name', async () => {
    for (const cookie of [admin, teacher]) {
      const response = await ask(book.fileId, cookie, { 'accept-encoding': 'gzip, br' })
      expect(response.status).toBe(200)
      const name = encodeURIComponent(`كتاب ${book.name}.pdf`)
      expect(Object.fromEntries(response.headers)).toMatchObject({
        'content-type': 'application/pdf', 'content-length': String(FILE.length), 'accept-ranges': 'bytes',
        etag: `"${book.fileId}"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
        'content-disposition': `attachment; filename="book.pdf"; filename*=UTF-8''${name}`,
      })
      expect(response.headers.get('content-encoding')).toBeNull()
      expect(Buffer.from(await bytesOf(response)).equals(FILE)).toBe(true)
    }
  })

  it('gives a student the book of the own class, and not the one of another class', async () => {
    const other = await newBook(yearId)
    const [student, stranger] = [await user('STUDENT'), await user('STUDENT')]
    await member(student, book.group, book.group.all, '2030-09-01')
    await member(stranger, other.group, other.group.all, '2030-09-01')
    const response = await ask(book.fileId, await cookieOf(student))
    expect(response.status).toBe(200)
    expect(Buffer.from(await bytesOf(response)).equals(FILE)).toBe(true)
    expect(await refusal(book.fileId, await cookieOf(stranger))).toEqual(['/403', 403])
    expect(await refusal(other.fileId, await cookieOf(student))).toEqual(['/403', 403])
  })

  it('uses the title and the start year of the edition', async () => {
    const edition = await newBook(yearId, { title: 'الفقه: الميسر', startYearId: yearId })
    const response = await ask(edition.fileId, admin, {}, 'HEAD')
    expect(response.headers.get('content-disposition')).toContain(encodeURIComponent('الفقه- الميسر - 2030-2031.pdf'))
  })

  it('gives one part, or the whole file when the parts would not fit together', async () => {
    const etag = `"${book.fileId}"`
    const part = async (headers: Record<string, string>) => {
      const response = await ask(book.fileId, teacher, headers)
      return { status: response.status, range: response.headers.get('content-range'), bytes: Buffer.from(await bytesOf(response)) }
    }
    const last = FILE.length - 1
    for (const headers of [{ range: 'bytes=1000-' }, { range: 'bytes=1000-', 'if-range': etag }] as Record<string, string>[]) {
      const { status, range, bytes } = await part(headers)
      expect([status, range]).toEqual([206, `bytes 1000-${last}/${FILE.length}`])
      expect(bytes.equals(FILE.subarray(1000))).toBe(true)
    }
    expect((await part({ range: 'bytes=-7' })).bytes.equals(FILE.subarray(-7))).toBe(true)
    for (const headers of [
      { range: 'bytes=1000-', 'if-range': `"${randomUUID()}"` }, { range: 'bytes=0-1,5-6' }, { range: 'pages=1-2' },
    ] as Record<string, string>[]) {
      const { status, range, bytes } = await part(headers)
      expect([status, range, bytes.equals(FILE)]).toEqual([200, null, true])
    }
    expect(await part({ range: `bytes=${FILE.length}-` })).toMatchObject({
      status: 416, range: `bytes */${FILE.length}`, bytes: Buffer.alloc(0),
    })
  })

  it('answers HEAD without opening the storage, and refuses other methods', async () => {
    const { fileId } = await newBook(yearId) // Not in the storage
    const head = await ask(fileId, admin, {}, 'HEAD')
    expect([head.status, head.headers.get('content-length')]).toEqual([200, '1000'])
    expect((await ask(book.fileId, admin, {}, 'POST')).status).toBe(405)
    expect((await ask(book.fileId, '', {}, 'DELETE')).status).toBe(405)
  })

  it('refuses everyone who may not read the book', async () => {
    const other = await user('TEACHER')
    await teach(other, (await newBook(yearId)).offeringId)
    expect(await refusal(book.fileId, await cookieOf(other))).toEqual(['/403', 403])
    expect(await refusal(book.fileId, await cookieOf(await user('STUDENT')))).toEqual(['/403', 403])
    expect(await refusal(randomUUID(), teacher)).toEqual(['/403', 403])
    expect(await refusal('x', admin)).toEqual(['/403', 403])
    for (const cookie of ['', 'session=', 'session=wrong']) {
      expect(await refusal(book.fileId, cookie)).toEqual(['/login?expired=1', 401])
    }
    const former = await user('TEACHER')
    await teach(former, book.offeringId)
    const cookie = await cookieOf(former)
    expect((await ask(book.fileId, cookie, {}, 'HEAD')).status).toBe(200)
    await db.user.update({ where: { id: former }, data: { deactivatedAt: new Date() } })
    expect(await refusal(book.fileId, cookie)).toEqual(['/login?expired=1', 401])
  })

  it('refuses a hidden and an old file to a teacher, and an upload to everyone except admin', async () => {
    const hidden = await newBook(yearId, { hiddenAt: new Date() })
    const replaced = await newBook(yearId)
    await replaceWith(replaced.id, FILE)
    for (const { offeringId } of [hidden, replaced]) await teach(teacherId, offeringId)
    expect(await refusal(hidden.fileId, teacher)).toEqual(['/books/problem?reason=hidden', 403])
    expect(await refusal(replaced.fileId, teacher)).toEqual(['/books/problem?reason=updated', 409])
    const upload = await newUpload(await subject('حديث'), { pageCount: 1, pagesReady: 1, contentHash: 'x' })
    expect(await refusal(upload.id, teacher)).toEqual(['/403', 403])
    for (const id of [hidden.fileId, replaced.fileId, upload.id]) expect((await ask(id, admin, {}, 'HEAD')).status).toBe(200)
  })

  it('shows the message when the file cannot be read, and logs only its ID', async () => {
    const { fileId } = await newBook(yearId)
    expect(await refusal(fileId, admin)).toEqual(['/books/problem?reason=storage', 503])
    expect(server.output()).toContain(`Book storage, download of file ${fileId} StorageError`)
    for (const secret of [originalKey(fileId), 'book.pdf', process.env.STORAGE_LOCAL_DIR!, admin.slice(8)]) {
      expect(server.output()).not.toContain(secret)
    }
  })

  it('shows the message when the file is cut in the storage, and never sends a part of it as the whole', async () => {
    const { id } = await newBook(yearId)
    const fileId = await replaceWith(id, new Uint8Array(5000))
    await storage.put(originalKey(fileId), new Uint8Array(4000))
    expect(await refusal(fileId, admin)).toEqual(['/books/problem?reason=storage', 503])
  })

  it('leaves nothing open when the browser goes away', async () => {
    const { id } = await newBook(yearId)
    const fileId = await replaceWith(id, new Uint8Array(LARGE))
    /** The open files of the server, or its connections to S3 */
    const open = () => {
      const filter = driver === 'local' ? [] : ['-a', `-iTCP:${new URL(s3.config.endpoint).port}`, '-sTCP:ESTABLISHED']
      const lines = execFileSync('lsof', ['-n', '-P', '-p', String(server.pid), ...filter], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      return lines.split('\n').filter((line) => driver === 's3' ? line.includes('ESTABLISHED') : line.includes(fileId)).length
    }
    // lsof fails when it finds nothing
    const count = () => { try { return open() } catch { return 0 } }
    const downloads = await Promise.all(Array.from({ length: 5 }, () => new Promise<ReturnType<typeof httpGet>>((resolve) => {
      const request = httpGet(`${server.url}/api/books/files/${fileId}/download`, { headers: { cookie: admin } }, (response) => {
        response.once('data', () => {
          response.pause()
          resolve(request)
        })
        response.on('error', () => {})
      })
      request.on('error', () => {})
    })))
    expect(count()).toBeGreaterThanOrEqual(5)
    for (const download of downloads) download.destroy()
    await vi.waitFor(() => expect(count()).toBe(0), { timeout: 15_000, interval: 300 })
    expect(server.output()).not.toContain(`download of file ${fileId}`)
  }, 40_000)
})

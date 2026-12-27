import { randomBytes } from 'node:crypto'
import { connect } from 'node:net'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { originalKey, pageKey } from '@/lib/books'
import { db } from '@/lib/db'
import { createS3Storage } from '@/lib/storage/s3'
import { testPdf } from '../../../scripts/test-pdf'
import { subject, user, year } from '../academics/world'
import { startBuiltServer } from '../setup/built-server'
import { s3Variables, startS3Server } from '../storage/s3-server'
import { newBook, newUpload, replaceFile } from './world'

// What the security review of task 22 tried on the built site. permissions.test.ts has the roles and the origins

let s3: Awaited<ReturnType<typeof startS3Server>>
let server: Awaited<ReturnType<typeof startBuiltServer>>
let storage: ReturnType<typeof createS3Storage>
let cookie: string
beforeAll(async () => {
  s3 = await startS3Server()
  storage = createS3Storage(s3.config)
  server = await startBuiltServer(s3Variables(s3.config))
  const admin = await user('ADMIN')
  cookie = `session=${(await db.$transaction((tx) => createSession(tx, admin, null, false))).token}`
}, 30_000)
afterEach(() => s3.reset())
afterAll(async () => {
  await server?.stop()
  await s3?.stop()
})

const ask = (path: string, method = 'GET', body?: Uint8Array<ArrayBuffer>) =>
  fetch(`${server.url}/api/books/${path}`, { method, body, redirect: 'manual', headers: { origin: server.url, cookie } })
const siteWorks = async () => expect((await fetch(`${server.url}/login`)).status).toBe(200)

/** An upload that has all its parts, and waits for the check */
async function sent(pdf: Buffer): Promise<string> {
  const { id } = await newUpload(await subject(`فقه ${randomBytes(4).toString('hex')}`), { sizeBytes: pdf.length })
  await db.bookUpload.update({ where: { id }, data: { storageUploadId: await storage.startUpload(originalKey(id)) } })
  expect((await ask(`uploads/${id}/parts/1`, 'PUT', new Uint8Array(pdf))).status).toBe(200)
  return id
}

describe('a storage that fails in the middle of an answer', () => {
  it('never makes a cut page or a cut book look complete', async () => {
    const bytes = new Uint8Array(randomBytes(400_000))
    const { id } = await newBook(await year(2030))
    const fileId = await replaceFile(id, { sizeBytes: bytes.length })
    await storage.put(originalKey(fileId), bytes)
    await storage.put(pageKey(fileId, 1), bytes)
    for (const path of [`files/${fileId}/pages/1`, `files/${fileId}/download`]) {
      s3.cause({ method: 'GET', kind: 'cut', bytes: 100_000, times: 1 })
      await expect(ask(path).then((response) => response.arrayBuffer())).rejects.toThrow()
      const again = new Uint8Array(await (await ask(path)).arrayBuffer())
      expect(Buffer.from(again).equals(bytes)).toBe(true)
    }
    await siteWorks()
  })

  it('does not call a good book damaged, and the check can be repeated', async () => {
    const id = await sent(testPdf({ pages: 6, imageBytes: 100_000 }))
    s3.cause({ method: 'GET', kind: 'cut', bytes: 1000 })
    const failed = await ask(`uploads/${id}/check`, 'POST')
    expect([failed.status, await failed.json()]).toEqual([503, { success: false, error: 'books.saveFailed' }])
    s3.reset()
    s3.cause({ method: 'PUT', match: '/pages/', kind: 'fail', status: 500 })
    expect((await ask(`uploads/${id}/check`, 'POST')).status).toBe(503)
    s3.reset()
    expect(await (await ask(`uploads/${id}/check`, 'POST')).json()).toEqual({ success: true, data: { pageCount: 6, pagesReady: 6 } })
  }, 20_000)
})

describe('a body that is wrong', () => {
  /** A request that fetch() would not send. Gives the first line of the answer, or null while the site waits */
  const raw = (headers: string[], body: Buffer, waitMs: number) =>
    new Promise<string | null>((resolve) => {
      const { hostname, port } = new URL(server.url)
      const socket = connect(Number(port), hostname)
      const end = (line: string | null) => {
        socket.destroy()
        resolve(line)
      }
      socket.on('data', (data) => end(data.toString().split('\r\n')[0]))
      socket.on('error', () => end(null))
      socket.on('close', () => end(null))
      setTimeout(end, waitMs, null)
      socket.write([...headers, `Host: ${hostname}:${port}`, `Origin: ${server.url}`, `Cookie: ${cookie}`, '', ''].join('\r\n'))
      socket.write(body)
    })

  it('saves nothing for a part that is cut, too long or has two lengths', async () => {
    const pdf = testPdf({ pages: 1 })
    const { id } = await newUpload(await subject('حديث'), { sizeBytes: pdf.length })
    await db.bookUpload.update({ where: { id }, data: { storageUploadId: await storage.startUpload(originalKey(id)) } })
    const put = `PUT /api/books/uploads/${id}/parts/1 HTTP/1.1`
    // The connection ends before the promised bytes
    expect(await raw([put, `Content-Length: ${pdf.length}`], pdf.subarray(0, 100), 500)).toBeNull()
    expect(await raw([put, 'Content-Length: 5', `Content-Length: ${pdf.length}`], pdf, 3000)).toContain('400')
    expect(await raw([put, 'Content-Length: 5', 'Transfer-Encoding: chunked'], pdf, 3000)).toContain('400')
    // Without a length it could be endless
    const chunked = Buffer.concat([Buffer.from(`${pdf.length.toString(16)}\r\n`), pdf, Buffer.from('\r\n0\r\n\r\n')])
    expect(await raw([put, 'Transfer-Encoding: chunked'], chunked, 3000)).toContain('200') // academics.staleData
    expect(await db.bookUploadPart.count({ where: { uploadId: id } })).toBe(0)
    expect((await ask(`uploads/${id}/parts/1`, 'PUT', new Uint8Array(pdf))).status).toBe(200)
    expect(await db.bookUploadPart.count({ where: { uploadId: id } })).toBe(1)
    await siteWorks()
  }, 20_000)
})

it('shows no key, bucket or address of the storage in the log', () => {
  const output = server.output()
  expect(output).toContain('Book storage, ')
  for (const secret of ['original.pdf', 'pages/1', s3.config.bucket, s3.config.endpoint, s3.config.accessKeyId, cookie.slice(8)]) {
    expect(output).not.toContain(secret)
  }
})

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { pageKey } from '@/lib/books'
import { db } from '@/lib/db'
import { createLocalStorage } from '@/lib/storage/local'
import { createS3Storage } from '@/lib/storage/s3'
import { cutPdf, longListPdf, testPdf } from '../../../scripts/test-pdf'
import { subject } from '../academics/world'
import { startBuiltServer } from '../setup/built-server'
import { s3Variables, startS3Server } from '../storage/s3-server'
import { newUpload, uploader } from './world'

// The check runs in a process with a file of its own. Only the built site shows whether it and pdfjs are found there

let cookie: string
let subjectId: string
beforeAll(async () => {
  subjectId = await subject('فقه')
  const { token } = await db.$transaction(async (tx) => createSession(tx, await uploader(), null, false))
  cookie = `session=${token}`
})

describe.each(['local', 's3'])('on the built site with the driver %s', (driver) => {
  let s3: Awaited<ReturnType<typeof startS3Server>>
  let server: Awaited<ReturnType<typeof startBuiltServer>>
  beforeAll(async () => {
    s3 = await startS3Server()
    server = await startBuiltServer(driver === 'local' ? {} : s3Variables(s3.config))
  }, 30_000)
  afterAll(async () => {
    await server?.stop()
    await s3?.stop()
  })

  const request = (method: string, path: string, body?: Uint8Array<ArrayBuffer>) =>
    fetch(`${server.url}/api/books/uploads/${path}`, { method, body, redirect: 'manual', headers: { origin: server.url, cookie } })

  async function check(pdf: Buffer) {
    const storage = driver === 'local' ? createLocalStorage(process.env.STORAGE_LOCAL_DIR!) : createS3Storage(s3.config)
    const { id } = await newUpload(subjectId, { sizeBytes: pdf.length })
    const storageUploadId = await storage.startUpload(`books/${id}/original.pdf`)
    await db.bookUpload.update({ where: { id }, data: { storageUploadId } })
    expect((await request('PUT', `${id}/parts/1`, new Uint8Array(pdf))).status).toBe(200)
    const response = await request('POST', `${id}/check`)
    return { status: response.status, answer: await response.json(), lastPage: await storage.size(pageKey(id, 12)) }
  }

  it('a good book passes', async () => {
    const { status, answer, lastPage } = await check(testPdf({ pages: 12, imageBytes: 100_000 }))
    expect([status, answer]).toEqual([200, { success: true, data: { pageCount: 12, pagesReady: 12 } }])
    expect(lastPage).toBeGreaterThan(100_000)
  }, 30_000)

  it.each([
    ['damaged', cutPdf(testPdf({ pages: 12 }))],
    ['password', testPdf({ pages: 12, lock: { password: 'x' } })],
    ['damaged', longListPdf()], // Ends the process of the check, and in the past also the site
  ])('a file is refused: %s', async (error, pdf) => {
    expect(await check(pdf)).toMatchObject({ status: 200, answer: { error: `books.${error}` }, lastPage: null })
    expect((await fetch(`${server.url}/login`)).status).toBe(200)
  }, 30_000)
})

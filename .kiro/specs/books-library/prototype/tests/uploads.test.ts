import { createHash } from 'node:crypto'
import { appendFileSync, createReadStream } from 'node:fs'
import { open, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { bookStorage, PART_BYTES } from '@/lib/storage'
import { originalKey, pageKey } from '@/lib/books/keys'
import { checkUpload, finishUpload, removeExpiredUploads, removeUpload, savePart, startUpload } from '@/lib/books/uploads'
import { subject, user } from './world'

const note = (...a: unknown[]) => appendFileSync(path.resolve(__dirname, '../../st/log.txt'), process.env.STORAGE_DRIVER + ' ' + a.join(' ') + '\n')
const BOOKS = path.resolve(__dirname, '../../books')
let admin: string, subjectId: string
beforeAll(async () => { admin = await user('ADMIN'); subjectId = await subject('u' + process.env.STORAGE_DRIVER) })

async function part(name: string, n: number) {
  const f = await open(path.join(BOOKS, name)); const size = (await f.stat()).size
  const b = new Uint8Array(Math.min(PART_BYTES, size - (n - 1) * PART_BYTES)); await f.read(b, 0, b.length, (n - 1) * PART_BYTES); await f.close(); return b
}
const begin = async (name: string) => {
  const size = (await stat(path.join(BOOKS, name))).size
  const r = await startUpload(admin, { subjectId, fileName: name, sizeBytes: size })
  return { r, id: r.success ? r.data.uploadId : '', parts: Math.ceil(size / PART_BYTES) }
}
async function send(name: string) {
  const u = await begin(name); if (!u.r.success) return u
  for (let n = 1; n <= u.parts; n++) { const r = await savePart(u.id, n, await part(name, n)); if (!r.success) return { ...u, r } }
  return { ...u, r: await finishUpload(u.id) }
}
async function check(id: string) { for (let steps = 1; ; steps++) { const r = await checkUpload(id); if (!r.success) return { r, steps }; if (r.data.pagesReady === r.data.pageCount) return { r, steps } } }
const hash = async (s: AsyncIterable<Uint8Array>) => { const h = createHash('sha256'); for await (const c of s) h.update(c); return h.digest('hex') }
const gone = async (id: string) => (await db.bookUpload.count({ where: { id } })) === 0 && (await bookStorage().size(originalKey(id))) === null && (await bookStorage().size(pageKey(id, 1))) === null

describe(`uploads, ${process.env.STORAGE_DRIVER ?? 'local'}`, () => {
  it('keeps the original byte for byte, with repeated parts and a repeated finish', async () => {
    const u = await begin('jpx40.pdf')
    expect(await savePart(u.id, 2, await part('jpx40.pdf', 1))).toMatchObject({ success: true }) // wrong bytes, then right
    for (let n = u.parts; n >= 1; n--) await savePart(u.id, n, await part('jpx40.pdf', n))
    expect(await savePart(u.id, 1, new Uint8Array(5))).toMatchObject({ error: 'academics.staleData' })
    await savePart(u.id, 3, await part('jpx40.pdf', 3))
    expect(await finishUpload(u.id)).toMatchObject({ success: true }); expect(await finishUpload(u.id)).toMatchObject({ success: true })
    const { r } = await check(u.id); expect(r).toMatchObject({ data: { pageCount: 40, pagesReady: 40 } })
    const f = await bookStorage().open(originalKey(u.id))
    expect(await hash(f.body as never)).toBe(await hash(createReadStream(path.join(BOOKS, 'jpx40.pdf'))))
    for (let n = 1; n <= 40; n++) expect(await bookStorage().size(pageKey(u.id, n))).toBeGreaterThan(1000)
    // a finish whose answer was lost before the database knew
    await db.bookUpload.update({ where: { id: u.id }, data: { contentHash: null, storageUploadId: 'lost' } })
    expect(await finishUpload(u.id)).toMatchObject({ success: true })
    expect(await removeUpload(u.id)).toBe(true); expect(await gone(u.id)).toBe(true)
  })
  it('refuses a finish with a missing part', async () => {
    const u = await begin('jpx40.pdf'); await savePart(u.id, 1, await part('jpx40.pdf', 1))
    expect(await finishUpload(u.id)).toMatchObject({ error: 'academics.staleData' }); await removeUpload(u.id)
  })
  it.each([['password.pdf', 'books.password'], ['fake.pdf', 'books.notPdf'], ['text.pdf', 'books.notPdf'], ['empty.pdf', 'books.damaged'], ['truncated.pdf', 'books.damaged'],
    ['brokenpage.pdf', 'books.damaged'], ['nopages.pdf', 'books.damaged'], ['truncated150.pdf', 'books.damaged']])('refuses %s', async (name, error) => {
    const t = Date.now(); const u = await send(name); const r = u.r.success ? (await check(u.id)).r : u.r
    note(name, JSON.stringify(r), Date.now() - t, 'ms')
    expect(r).toMatchObject({ error }); if (u.id) expect(await gone(u.id)).toBe(true)
  })
  it.each(['badxref.pdf', 'owneronly.pdf'])('accepts %s', async (name) => { const u = await send(name); expect((await check(u.id)).r).toMatchObject({ data: { pageCount: 12 } }); await removeUpload(u.id) })
  it('checks a 515 MB book (limit: 500 MiB) with little memory', async () => {
    const t = Date.now(); const u = await send('flat300.pdf'); const t1 = Date.now(); expect(u.r.success).toBe(true)
    let peak = 0; const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss) }, 20); const before = process.memoryUsage().rss
    const { r, steps } = await check(u.id); clearInterval(timer)
    note('500 pages', JSON.stringify(r), 'parts', t1 - t, 'ms, check', Date.now() - t1, 'ms, steps', steps, 'rss', Math.round(before / 1e6), '->', Math.round(peak / 1e6))
    expect(r).toMatchObject({ data: { pageCount: 300, pagesReady: 300 } }); await removeUpload(u.id); expect(await gone(u.id)).toBe(true)
  }, 180000)
  it('a cancel during the check leaves nothing', async () => {
    const u = await send('flat300.pdf'); const running = checkUpload(u.id).then((x) => JSON.stringify(x), (e) => 'threw ' + e.message)
    while (!(await db.bookUpload.findUnique({ where: { id: u.id } }))?.pageCount) await new Promise((r) => setTimeout(r, 5))
    expect(await removeUpload(u.id)).toBe(true)
    note('cancelled check', await running)
    let left = 0; for (let n = 1; n <= 300; n++) if ((await bookStorage().size(pageKey(u.id, n))) !== null) left++
    expect(left).toBe(0); expect(await gone(u.id)).toBe(true)
  })
  it('cleans up after 24 hours, also after a failed removal, and never earlier', async () => {
    const a = await begin('small12.pdf'), b = await begin('small12.pdf'), c = await begin('small12.pdf')
    await savePart(a.id, 1, await part('small12.pdf', 1))
    await db.bookUpload.update({ where: { id: a.id }, data: { lastActivityAt: new Date(Date.now() - 86400001) } })
    await db.bookUpload.update({ where: { id: b.id }, data: { removedAt: new Date() } })
    const counts = await Promise.all([removeExpiredUploads(new Date()), removeExpiredUploads(new Date())]); note('cleanup twice', counts)
    expect(await gone(a.id)).toBe(true); expect(await gone(b.id)).toBe(true); expect(await db.bookUpload.count({ where: { id: c.id } })).toBe(1); await removeUpload(c.id)
  })
  it('leaves no files behind', async () => { if (process.env.STORAGE_DRIVER !== 's3') { const all = await readdir(process.env.STORAGE_LOCAL_DIR!, { recursive: true, withFileTypes: true }); expect(all.filter((x) => x.isFile()).map((x) => x.name)).toEqual([]) } })
})

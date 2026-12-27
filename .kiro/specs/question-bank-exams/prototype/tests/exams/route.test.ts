import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { lines, makeDocx } from '../docx/make-docx'
import { school, T } from './world'

let actor: { id: string; role: 'ADMIN' } | null = null
vi.mock('@/lib/academics/server-context', () => ({ authorizeChange: async () => actor && { actor, ipAddress: null, clock: () => T('11-01T08:00') } }))
import { POST } from '@/app/api/subjects/[id]/question-imports/route'

const good = makeDocx(lines('ما حكم النية؟\nأ) سنة\nب) فرض\nج) مكروهة\nد) مباحة\nالإجابة: ب'))
const send = async (id: string, body: BodyInit, headers: Record<string, string> = {}) => {
  const r = await POST(new Request('http://site.test/x', { method: 'POST', body, duplex: 'half', headers: {
    host: 'site.test', origin: 'http://site.test', 'content-type': 'application/octet-stream', ...headers } } as RequestInit), { params: Promise.resolve({ id }) })
  return { status: r.status, cache: r.headers.get('cache-control'), ...(await r.json()) }
}

it('the upload route', async () => {
  const s = await school(0), body = new Uint8Array(good)
  expect(await send(s.subjectId, body)).toMatchObject({ status: 403, error: 'auth.actionForbidden' }) // Not admin
  actor = { id: s.admin, role: 'ADMIN' }
  expect(await send(s.subjectId, body, { origin: 'http://other.test' })).toMatchObject({ status: 403 })
  expect(await send(s.subjectId, body, { origin: 'null' })).toMatchObject({ status: 403 })
  expect(await send(s.subjectId, body, { 'content-type': 'text/plain' })).toMatchObject({ error: 'academics.staleData' })
  expect(await send('x', body)).toMatchObject({ error: 'academics.staleData' })
  expect(await send(randomUUID(), body)).toMatchObject({ error: 'academics.staleData' })
  expect(await send(s.subjectId, new Uint8Array(10 * 1024 * 1024 + 1))).toMatchObject({ error: 'questionImport.tooLarge' })
  let read = 0
  const endless = new ReadableStream({ pull(c) { read += 1; c.enqueue(new Uint8Array(1024 * 1024)) } }, { highWaterMark: 0 })
  expect(await send(s.subjectId, endless)).toMatchObject({ error: 'questionImport.tooLarge' })
  expect(read).toBeLessThan(13) // It stopped reading
  expect(await send(s.subjectId, new Uint8Array(0))).toMatchObject({ error: 'questionImport.damaged' })
  expect(await db.importPreview.count()).toBe(0)
  const old = await db.importPreview.create({ data: { subjectId: s.subjectId, createdById: s.admin, fileName: 'x', fileHash: 'x', items: [], createdAt: T('10-30T08:00') } })
  const saved = await send(s.subjectId, body, { 'x-file-name': encodeURIComponent('C:\\ملفات\\أسئلة\u202e الفقه.docx') })
  expect(saved).toMatchObject({ status: 200, success: true, cache: 'no-store' })
  const rows = await db.importPreview.findMany()
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ id: saved.data.previewId, fileName: 'أسئلة الفقه.docx' })
  expect(rows[0].id).not.toBe(old.id)
})

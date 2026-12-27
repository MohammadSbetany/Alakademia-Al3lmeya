import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/subjects/[id]/question-imports/route'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { MAX_FILE_BYTES } from '@/lib/question-import'
import { lines, makeDocx, part, Q, rawZip, docxParts } from '../../unit/question-import/make-docx'
import { school, type School } from '../exams/world'
import { bankUnchanged } from '../question-bank/bank'
import { startBuiltServer } from '../setup/built-server'
import { logIn } from '../setup/log-in'

const MB = 1024 * 1024
const good = new Uint8Array(makeDocx(lines(Q)))
const HEADERS = { host: 'site.example', origin: 'https://site.example', 'content-type': 'application/octet-stream' }
const FORBIDDEN = { status: 403, body: { success: false, error: 'auth.actionForbidden' } }
const failed = (error: string) => ({ status: 200, body: { success: false, error } })

let s: School
beforeAll(async () => {
  s = await school(1)
})

/** A correct file with exactly this size: another part, which nobody reads, fills it */
function docxOf(size: number): Uint8Array<ArrayBuffer> {
  const parts = Object.entries(docxParts(lines(Q))).map(([name, content]) => part(name, content))
  const fill = (length: number) => rawZip([...parts, { name: 'word/fill.bin', data: Buffer.alloc(length), method: 0, size: length, crc: 0 }])
  const file = fill(size - fill(0).length)
  expect(file).toHaveLength(size)
  return new Uint8Array(file)
}

describe('the route', () => {
  beforeEach(clearCookies)

  async function send(body: BodyInit | null, { id = s.subjectId, headers = {} }: { id?: string; headers?: Record<string, string> } = {}) {
    const request = new Request('https://site.example/x', {
      method: 'POST', body, duplex: 'half', headers: { ...HEADERS, ...headers },
    } as RequestInit)
    const response = await POST(request, { params: Promise.resolve({ id }) })
    expect(response.headers.get('cache-control')).toBe('no-store')
    return { status: response.status, body: await response.json() }
  }

  /** A body that never ends, and how much of it was read */
  function endless() {
    const read = { bytes: 0 }
    const stream = new ReadableStream({
      pull(controller) {
        read.bytes += MB
        controller.enqueue(new Uint8Array(MB))
      },
    }, { highWaterMark: 0 })
    return { read, stream }
  }

  it('refuses a teacher, a student and a visitor before it reads the body', async () => {
    const { read, stream } = endless()
    await bankUnchanged(async () => {
      for (const who of [s.teacher, s.students[0]]) {
        await logIn(who)
        expect(await send(good)).toEqual(FORBIDDEN)
        expect(await send(good, { id: 'x' })).toEqual(FORBIDDEN)
      }
      expect(await send(stream)).toEqual(FORBIDDEN)
      clearCookies()
      expect(await redirectOf(() => send(good))).toBe('/login')
    })
    expect(read.bytes).toBe(0)
  })

  it('refuses another origin and none, also for admin', async () => {
    await logIn(s.admin)
    for (const origin of ['https://evil.example', 'null', '']) {
      expect(await bankUnchanged(() => send(good, { headers: { origin } }))).toEqual(FORBIDDEN)
    }
  })

  it('refuses another type and a wrong subject without reading the body', async () => {
    await logIn(s.admin)
    const { read, stream } = endless()
    await bankUnchanged(async () => {
      for (const type of ['text/plain', 'multipart/form-data; boundary=x', 'application/x-www-form-urlencoded', '']) {
        expect(await send(good, { headers: { 'content-type': type } })).toEqual(failed('academics.staleData'))
      }
      expect(await send(good, { id: 'x' })).toEqual(failed('academics.staleData'))
      expect(await send(stream, { id: randomUUID() })).toEqual(failed('academics.staleData'))
    })
    expect(read.bytes).toBe(0)
  })

  it('stops an endless body at the limit, whatever its length says', async () => {
    await logIn(s.admin)
    for (const headers of [{}, { 'content-length': '5' }, { 'content-length': 'x' }] as Record<string, string>[]) {
      const { read, stream } = endless()
      expect(await bankUnchanged(() => send(stream, { headers }))).toEqual(failed('questionImport.tooLarge'))
      expect(read.bytes).toBe(MAX_FILE_BYTES + MB)
    }
    const { read, stream } = endless()
    expect(await send(stream, { headers: { 'content-length': String(MAX_FILE_BYTES + 1) } })).toEqual(failed('questionImport.tooLarge'))
    expect(read.bytes).toBe(0)
  })

  it('reads at most 3 files of one admin at the same time, because each one needs memory', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const waiting: ReadableStreamDefaultController[] = []
    const slow = () => new ReadableStream({ start: (controller) => void waiting.push(controller) })
    await logIn(s.admin)
    const uploads = [slow(), slow(), slow()].map((body) => send(body))
    await vi.waitFor(async () => expect(await send(null)).toEqual(failed('auth.busy')), 5000)

    await logIn((await school(0)).admin)
    expect(await send(good)).toMatchObject({ body: { success: true } })

    await logIn(s.admin)
    const [first, second, third] = waiting
    first.error(new Error('broken'))
    await uploads[0].catch(() => {})
    expect(await send(good)).toMatchObject({ body: { success: true } })
    second.close()
    third.close()
    expect(await Promise.all(uploads.slice(1))).toEqual([failed('questionImport.damaged'), failed('questionImport.damaged')])
    for (let i = 0; i < 4; i++) expect(await send(null)).toEqual(failed('questionImport.damaged'))
    vi.restoreAllMocks()
  }, 20_000)

  it('answers what is wrong with a file, and saves nothing', async () => {
    await logIn(s.admin)
    await bankUnchanged(async () => {
      expect(await send(new Uint8Array(0))).toEqual(failed('questionImport.damaged'))
      expect(await send(null)).toEqual(failed('questionImport.damaged'))
      expect(await send(good.slice(0, 900))).toMatchObject({ body: { success: false } })
      expect(await send(new Uint8Array(makeDocx(lines(''))))).toEqual(failed('questionImport.noQuestions'))
    })
  })

  it('saves a preview for this admin with a clean name, and deletes the old ones', async () => {
    await logIn(s.admin)
    const old = await db.importPreview.create({
      data: { subjectId: s.subjectId, createdById: s.admin, fileName: 'x', fileHash: 'x', items: [], createdAt: new Date(Date.now() - 24 * 3_600_000) },
    })
    const names: [string | undefined, string][] = [
      [encodeURIComponent('C:\\ملفات\\أسئلة\u202E الفقه.docx'), 'أسئلة الفقه.docx'],
      [encodeURIComponent('/etc/../a\n\0b\u2028.docx'), 'ab.docx'],
      [encodeURIComponent(`${'س'.repeat(199)}😀😀.docx`), `${'س'.repeat(199)}😀`],
      [encodeURIComponent('<b>x</b>'), 'b>'],
      ['%E0%A4%A', 'Word'],
      [undefined, 'Word'],
    ]
    for (const [header, name] of names) {
      const { status, body } = await send(good, { headers: header === undefined ? {} : { 'x-file-name': header } })
      expect([status, body.success]).toEqual([200, true])
      const row = await db.importPreview.findUniqueOrThrow({ where: { id: body.data.previewId } })
      expect(row).toMatchObject({ fileName: name, createdById: s.admin, subjectId: s.subjectId })
    }
    expect(await db.importPreview.count({ where: { id: old.id } })).toBe(0)
  })

  it('answers status 500 without content when the body breaks off, and logs no name and no text', async () => {
    await logIn(s.admin)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = new ReadableStream({ pull: (controller) => controller.error(new Error('secret-text')) })
    const request = new Request('https://site.example/x', {
      method: 'POST', body: broken, duplex: 'half', headers: { ...HEADERS, 'x-file-name': 'secret-name' },
    } as RequestInit)
    const response = await POST(request, { params: Promise.resolve({ id: s.subjectId }) })
    expect([response.status, await response.text()]).toEqual([500, ''])
    expect(log.mock.calls.join()).toContain('Reading a Word file failed:')
    expect(log.mock.calls.join()).not.toMatch(/secret/)
    log.mockRestore()
  })
})

/** Next.js cuts a large body before the route sees it, so only the real server shows whether the limit is right */
describe('the built site', () => {
  let server: Awaited<ReturnType<typeof startBuiltServer>>
  let cookie = ''
  beforeAll(async () => {
    const { token } = await db.$transaction((tx) => createSession(tx, s.admin, null, false))
    cookie = `session=${token}`
    server = await startBuiltServer()
  }, 30_000)
  afterAll(() => server?.stop())

  const send = async (body: Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}) => {
    const response = await fetch(`${server.url}/api/subjects/${s.subjectId}/question-imports`, {
      method: 'POST', body, redirect: 'manual',
      headers: { cookie, origin: server.url, 'content-type': 'application/octet-stream', 'x-file-name': 'secret-name.docx', ...headers },
    })
    return { status: response.status, body: await response.json().catch(() => null) }
  }

  it('accepts exactly 10 MB, and refuses one byte more, 11 MB and 30 MB as too large (6.2)', async () => {
    expect(await send(docxOf(MAX_FILE_BYTES))).toEqual({ status: 200, body: { success: true, data: { previewId: expect.any(String) } } })
    await bankUnchanged(async () => {
      for (const size of [MAX_FILE_BYTES + 1, 11 * MB, 11 * MB + 1, 30 * MB]) {
        expect([size, await send(docxOf(size))]).toEqual([size, failed('questionImport.tooLarge')])
      }
    })
  }, 30_000)

  it('refuses another origin and a visitor', async () => {
    await bankUnchanged(async () => {
      expect(await send(good, { origin: 'https://evil.example' })).toEqual(FORBIDDEN)
      expect(await send(good, { cookie: '' })).toMatchObject({ status: 307 })
    })
  })

  it('stores the file nowhere, and logs neither its name nor its text (6.12, 12.7)', async () => {
    const marker = 'نصسريجدا'
    const file = new Uint8Array(makeDocx(lines(Q.replace('ما حكم النية؟', marker))))
    expect((await send(file)).body.success).toBe(true)
    expect((await send(file.slice(0, -30))).body.success).toBe(false)
    expect(server.output()).not.toMatch(/نصسريجدا|secret-name/)
    const storage = process.env.STORAGE_LOCAL_DIR!
    const stored = readdirSync(storage, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(join(storage, name)).isFile())
    expect(stored).toEqual([])
    const { items, ...row } = (await db.importPreview.findMany({ orderBy: { createdAt: 'desc' }, take: 1 }))[0]
    expect(JSON.stringify(items)).toContain(marker)
    expect(JSON.stringify(row)).not.toContain(Buffer.from(file).toString('base64').slice(0, 40))
  })
})

it('the route has no other method', () => {
  const source = readFileSync(join(import.meta.dirname, '../../../src/app/api/subjects/[id]/question-imports/route.ts'), 'utf8')
  expect(source.match(/export async function \w+/g)).toEqual(['export async function POST'])
})

import { globSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import { hebronNow } from '@/lib/academics/calendar'
import { createSession } from '@/lib/auth'
import { startUpload } from '@/lib/books'
import { db } from '@/lib/db'
import { testPdf } from '../../../scripts/test-pdf'
import { lines, makeDocx, Q } from '../../unit/question-import/make-docx'
import { saved, unchanged } from '../academics/world'
import { newEdition } from '../books/world'
import { newQuestion, publish, published, school, type School } from '../exams/world'
import { lecture } from '../lectures/world'
import { made } from '../practice/world'
import { startBuiltServer } from '../setup/built-server'
import { added, sendTwice } from './twice'

// Every route that changes data, twice, in the production build as a browser reaches it. It needs `npm run build`

const PDF = new Uint8Array(testPdf({ pages: 3 }))
const HOUR = 3_600_000

let server: Awaited<ReturnType<typeof startBuiltServer>>
beforeAll(async () => { server = await startBuiltServer() }, 60_000)
afterAll(() => server?.stop())

async function cookieOf(userId: string): Promise<string> {
  const { token } = await db.$transaction((tx) => createSession(tx, userId, null, false))
  return `session=${token}`
}

type Request = { method?: 'PUT'; path: string; body: object | Uint8Array<ArrayBuffer>; headers?: Record<string, string>; confirm?: true }
async function send(cookie: string, { method, path, body, headers }: Request) {
  const isFile = body instanceof Uint8Array
  const response = await fetch(server.url + path, {
    method: method ?? 'POST', redirect: 'manual', body: isFile ? body : JSON.stringify(body),
    headers: { 'content-type': isFile ? 'application/octet-stream' : 'application/json', cookie, origin: server.url, ...headers },
  })
  const json = await response.json().catch(() => ({}))
  return { ...json, status: response.status, to: response.headers.get('location') }
}
type Sent = Awaited<ReturnType<typeof send>>

// ---- The routes ----

const running = async (s: School) => {
  await published(s, 2)
  await publish(s.midterm, { startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + HOUR) })
  return s.midterm
}
const started = async (s: School, cookie: string) => {
  const { data: { attemptId } } = await send(cookie, { path: `/api/exams/${await running(s)}/attempt`, body: { intro: [] } })
  return attemptId as string
}
const upload = async (s: School) => (await saved(
  startUpload(s.admin, { subjectId: s.subjectId, fileName: 'book.pdf', sizeBytes: PDF.length })
)).uploadId
const partOf = (uploadId: string): Request => ({ method: 'PUT', path: `/api/books/uploads/${uploadId}/parts/1`, body: PDF })
const today = hebronNow(new Date()).day

type Row = { who: Role; ask: (s: School, cookie: string) => Promise<Request>; temporary?: string }
const answers = (submit: boolean): Row => ({
  who: 'STUDENT',
  ask: async (s, cookie) => {
    const id = await started(s, cookie)
    const { data: { page, tag, questions } } = await send(cookie, { path: `/api/attempts/${id}/page`, body: {} })
    return { method: 'PUT', path: `/api/attempts/${id}/answers`, body: { page, tag, submit, choices: [[questions[0].id, 2, page, 1]] } }
  },
})
const ROUTES: Record<string, Row> = {
  'exams/[id]/attempt': { who: 'STUDENT', ask: async (s) => ({ path: `/api/exams/${await running(s)}/attempt`, body: { intro: [] } }) },
  'attempts/[id]/page': { who: 'STUDENT', ask: async (s, cookie) => ({ path: `/api/attempts/${await started(s, cookie)}/page`, body: {} }) },
  'attempts/[id]/answers': answers(false),
  'attempts/[id]/answers, the hand-in': answers(true),
  'practice-exams/[id]/answers': {
    who: 'STUDENT',
    ask: async (s) => {
      for (let i = 0; i < 5; i++) await newQuestion(s)
      const id = await made(s.students[0], s.subjectId, new Date())
      return { path: `/api/practice-exams/${id}/answers`, body: { answers: [[1, 1]], submit: true } }
    },
  },
  'subjects/[id]/question-imports': {
    who: 'ADMIN', temporary: 'import_previews',
    ask: async (s) => ({
      path: `/api/subjects/${s.subjectId}/question-imports`, body: new Uint8Array(await makeDocx(lines(Q))), headers: { 'x-file-name': 'x.docx' },
    }),
  },
  'lectures/[id]/attendance': {
    who: 'TEACHER',
    ask: async (s) => {
      const { id, day, start, end } = await lecture(s.offeringId, `${today} 00:00-23:59`, { created: '2026-09-01' })
      const choices = [{ id: s.students[0], value: 'PRESENT', seen: [null] }]
      return { path: `/api/lectures/${id}/attendance`, body: { lecture: { day, start, end }, choices, confirmed: [] } }
    },
  },
  'offerings/[id]/activities': {
    who: 'TEACHER',
    ask: async (s) => {
      const { id } = await db.enrollment.findFirstOrThrow({ where: { studentId: s.students[0] } })
      return { path: `/api/offerings/${s.offeringId}/activities`, body: { percentage: '20', grades: [{ id, value: '9', seen: [null] }] } }
    },
  },
  'classes/[id]/semester-recitations': {
    who: 'TEACHER',
    ask: async (s) => {
      await db.requiredHizb.upsert({
        where: { studyYear_semester: { studyYear: 1, semester: 'FIRST' } }, update: {},
        create: { studyYear: 1, semester: 'FIRST', numbers: [7], updatedById: s.admin, updatedAt: new Date() },
      })
      const results = [{ studentId: s.students[0], result: 'PASSED' }]
      return { path: `/api/classes/${s.classId}/semester-recitations`, body: { semester: 'FIRST', recitedOn: '2026-10-05', hizb: [7], results } }
    },
  },
  'books/editions/[editionId]/position': {
    who: 'STUDENT',
    ask: async (s) => {
      const { id, fileId } = await newEdition(s.subjectId)
      return { method: 'PUT', path: `/api/books/editions/${id}/position`, body: { fileId, page: 2 } }
    },
  },
  'books/uploads/[uploadId]/parts/[part]': { who: 'ADMIN', ask: async (s) => partOf(await upload(s)) },
  'books/uploads/[uploadId]/check': {
    who: 'ADMIN',
    ask: async (s, cookie) => {
      const id = await upload(s)
      expect((await send(cookie, partOf(id))).success).toBe(true)
      return { path: `/api/books/uploads/${id}/check`, body: {} }
    },
  },
}

async function prepared({ who, ask }: Row) {
  const s = await school(1)
  const userId = { ADMIN: s.admin, TEACHER: s.teacher, STUDENT: s.students[0] }[who]
  const cookie = await cookieOf(userId)
  return { userId, cookie, request: await ask(s, cookie) }
}

it('has a row for every route that changes data', () => {
  const files = globSync('src/app/api/**/route.ts')
    .filter((file) => /export (async function|const) (POST|PUT|PATCH|DELETE)\b/.test(readFileSync(file, 'utf8')))
    .map((file) => file.replace(/^src\/app\/api\/|\/route\.ts$/g, ''))
  expect(files.filter((file) => !ROUTES[file])).toEqual([])
})

describe('the same request twice', () => {
  it.each(Object.entries(ROUTES))('%s', (_, row) => sendTwice({
    temporary: row.temporary,
    prepare: async () => {
      const { cookie, request } = await prepared(row)
      return () => send(cookie, request)
    },
  }), 60_000)
})

describe('after a login on another device', () => {
  it.each(Object.entries(ROUTES))('%s: the first device saves nothing, and the second one goes on', async (_, row) => {
    const { userId, cookie, request } = await prepared(row)
    const second = await cookieOf(userId)
    const refused = await added(() => unchanged(() => send(cookie, request)))
    expect(refused).toEqual({ answers: { status: 307, to: '/login?expired=1' }, saved: { rows: {}, entries: [] } })
    expect(await send(second, request)).toMatchObject({ success: true, status: 200 })
  }, 60_000)

  it('a login in the middle of 40 saves: each one is saved, or answers with the login page', async () => {
    const { userId, cookie, request } = await prepared(answers(false))
    const body = request.body as { page: number; choices: [string, number, number, number][] }
    const [[question]] = body.choices
    const results: Sent[] = []
    await Promise.all([
      ...Array.from({ length: 40 }, async (_x, i) => {
        await new Promise((resolve) => setTimeout(resolve, i * 5))
        results[i] = await send(cookie, { ...request, body: { ...body, choices: [[question, (i % 4) + 1, body.page, i + 1]] } })
      }),
      new Promise((resolve) => setTimeout(resolve, 80)).then(() => cookieOf(userId)),
    ])
    for (const { status, to, success, error } of results) {
      expect(status === 307 ? to : success || error).toEqual(status === 307 ? '/login?expired=1' : true)
    }
    const last = results.findLastIndex(({ status }) => status === 200)
    if (last >= 0) {
      const [answer] = await db.examAnswer.findMany({ where: { questionId: question } })
      expect(answer).toMatchObject({ place: last + 1, optionKey: (last % 4) + 1 })
    }
  }, 60_000)
})

import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { unchanged, user } from '../academics/world'
import { hidesAnswers } from '../exams/secrets'
import { newAttempt, newStudent, publish, published, school, type School } from '../exams/world'
import { fetchMany, root, startBuiltServer } from '../setup/built-server'
import { newIntro, option, submitted } from './world'

// The pages and the request of a makeup exam in the production build: everything that reaches the browser, also what
// the page does not show. It needs `npm run build`

let server: Awaited<ReturnType<typeof startBuiltServer>>
const from = (minutes: number) => new Date(Date.now() + minutes * 60_000)

let s: School
/** One has started, one has submitted, one has not started */
let runs: string, sent: string, waits: string
let teacherWhoLeft: string, otherTeacher: string, otherStudent: string
const cookies = new Map<string, string>()
/** Texts, options and IDs of the questions */
let secrets: string[]

beforeAll(async () => {
  server = await startBuiltServer()
  const other = await school(1)
  s = await school(3)
  ;[runs, sent, waits] = s.students
  otherTeacher = other.teacher
  ;[otherStudent] = other.students
  teacherWhoLeft = await user('TEACHER')
  await db.teacherAssignment.create({
    data: {
      offeringId: s.offeringId, teacherId: teacherWhoLeft, startedOn: new Date('2026-09-01'), startedById: s.admin,
      endedOn: new Date('2026-10-01'), endedById: s.admin,
    },
  })
  await published(s, 3)
  const questionId = await newIntro(s.midterm, 1, { text: 'أين تسكن؟', required: false })
  await publish(s.midterm, { startsAt: from(-30), endsAt: from(60) })
  await newAttempt(s.midterm, runs, { startedAt: from(-5), endsAt: from(55), pageNumber: 1 })
  const attemptId = await newAttempt(s.midterm, sent, { startedAt: from(-20), endsAt: from(40) })
  const rows = await db.examQuestion.findMany({ where: { examId: s.midterm }, include: { questionVersion: true }, orderBy: { position: 'asc' } })
  secrets = rows.flatMap(({ id, questionId, questionVersion: { text, options } }) => [id, questionId, text, ...options])
  await db.examAnswer.create({
    data: { attemptId, examId: s.midterm, questionId: rows[0].id, optionKey: await option(rows[0].id, false), page: 1, place: 1, savedAt: from(-15) },
  })
  await db.examIntroAnswer.create({ data: { attemptId, questionId, text: 'في الخليل', boxes: [] } })
  await submitted(attemptId, from(-10))
  for (const id of [...s.students, s.admin, s.teacher, otherTeacher, teacherWhoLeft, otherStudent]) {
    const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
    cookies.set(id, `session=${token}`)
  }
}, 60_000)
afterAll(() => server?.stop())

type Answer = { status: number; location: string | null; body: string }
/** As a new page, and as the data that a link of the site asks for */
async function get(path: string, userId?: string): Promise<Answer[]> {
  const answers: Answer[] = []
  for (const extra of [{}, { rsc: '1' }] as Record<string, string>[]) {
    const ask = (address: string) => fetchMany(server.url + address, cookies.get(userId ?? '') ?? '', { headers: extra, redirect: 'manual' })
    let response = await ask(path)
    // Next.js wants a hash of the headers in the address
    const hashed = response.headers.get('location')
    if (hashed?.startsWith(`${path}?_rsc`)) response = await ask(hashed)
    expect(response.headers.get('content-type')).toContain(extra.rsc && response.status === 200 ? 'text/x-component' : 'text/')
    expect(response.headers.get('cache-control')).toContain('no-store')
    answers.push({ status: response.status, location: response.headers.get('location'), body: await response.text() })
  }
  return answers
}
const found = (answers: Answer[], words = secrets) => words.filter((word) => answers.some(({ body }) => body.includes(word)))

const studentPages = () => ['/student/dashboard', '/student/exams', `/exams/${s.midterm}`, `/exams/${s.midterm}/attempt`]
const all = async (paths: string[], userId?: string) => {
  const answers: Answer[] = []
  for (const path of paths) answers.push(...(await get(path, userId)))
  return answers
}
/** What is new in every answer: the nonce, the ID of the request, the stamp of SessionWatch and the clock */
const NEW = [/nonce(=|\\?":)\\?"[^"\\]+/g, /"[\w-]{21}[mv]"/g, /stamp\\?":\\?"[\da-f-]{36}/g, /\d{4}-\d\d-\d\dT[\d:.]+Z/g, /\b\d\d:\d\d\b/g, /left\\?":\d+/g]
const stable = (answers: Answer[]) => answers.map(({ status, location, body }) => [status, location, NEW.reduce((text, part) => text.replace(part, ''), body)])

describe('the pages of a student', () => {
  it.each([['before the start', 60, 120], ['while the exam runs', -30, 60], ['before the release', -90, -30]])('hold no question %s', async (_time, start, end) => {
    await publish(s.midterm, { startsAt: from(start), endsAt: from(end) })
    for (const id of [runs, sent, waits, otherStudent]) expect(found(await all(studentPages(), id))).toEqual([])
    // The questions before the exam only with the start button (18.1)
    const own = await get(`/exams/${s.midterm}`, waits)
    expect(found(own, ['أين تسكن؟'])).toHaveLength(start < 0 && end > 0 ? 1 : 0)
    expect(found(await get(`/exams/${s.midterm}`, otherStudent), ['أين تسكن؟', s.offeringId])).toEqual([])
  })

  it('do not change with the correct answers before the release', async () => {
    await publish(s.midterm, { startsAt: from(-90), endsAt: from(-30) })
    for (const id of [runs, sent]) expect(await hidesAnswers(async () => stable(await all(studentPages(), id)))).toBe(true)
  }, 60_000)

  it('show the result after the release, each student the own choice, and others nothing', async () => {
    await publish(s.midterm, { startsAt: from(-1600), endsAt: from(-1500) })
    const [own] = await get(`/exams/${s.midterm}`, sent)
    expect(own.body).toContain(secrets[2])
    const label = (body: string) => body.split('إجابتك').length
    const [theirs] = await get(`/exams/${s.midterm}`, waits)
    expect(label(own.body)).toBeGreaterThan(label(theirs.body))
    expect(found(await all(studentPages(), otherStudent))).toEqual([])
    expect(found(await all(studentPages()))).toEqual([])
    // The tests above would find it
    expect(await hidesAnswers(async () => stable(await get(`/exams/${s.midterm}`, sent)))).toBe(false)
    await publish(s.midterm, { startsAt: from(-30), endsAt: from(60), releasedAt: null })
  })
})

describe('the pages of staff', () => {
  const pages = (area: 'admin' | 'teacher') => [
    `/${area}/exams/${s.midterm}`, `/${area}/exams/${s.midterm}/preview`, `/${area}/exams/${s.midterm}/questions/add`,
    `/${area}/exams/${s.midterm}/students/${sent}`, `/${area}/question-bank/${s.subjectId}`,
    `/${area}/question-bank/${s.subjectId}/questions/${secrets[1]}`,
  ]
  const onlyAdmin = () => [
    `/admin/exams/${s.midterm}/intro-answers`, '/admin/exams', '/admin/makeup-requests', '/admin/question-bank',
    `/admin/question-bank/${s.subjectId}/import`, `/admin/question-bank/${s.subjectId}/imports`,
  ]

  it('send nothing with a refusal', async () => {
    const names = (await db.user.findMany({ where: { id: { in: s.students } } })).map(({ fullName }) => fullName)
    // The address of the page of a question has its ID, and comes back
    const words = [...secrets.filter((word) => word !== secrets[1]), ...names, 'أين تسكن؟']
    const refused = async (paths: string[], userId?: string) => {
      const answers = await all(paths, userId)
      expect([userId, found(answers, words)]).toEqual([userId, []])
      const target = userId ? '/403' : '/login'
      for (const { status, location, body } of answers) {
        if (status === 200) expect(body).toContain(`NEXT_REDIRECT;replace;${target};307;`) // The data for a link
        else expect([status, location]).toEqual([307, target])
      }
    }
    expect(found(await all(pages('teacher'), s.teacher), words)).toEqual(expect.arrayContaining(secrets.slice(2, 7)))
    for (const id of [otherStudent, otherTeacher, teacherWhoLeft]) await refused([...pages('teacher'), ...pages('admin'), ...onlyAdmin()], id)
    await refused([...pages('admin'), ...onlyAdmin()], s.teacher)
    await refused(pages('teacher'), s.admin)
    await refused([...pages('teacher'), ...pages('admin'), ...onlyAdmin()])
  })

  it('give the teacher no phone, ID number, reason or answer before the exam (12.7)', async () => {
    await db.makeupRequest.create({ data: { examId: s.midterm, studentId: sent, reason: 'سبب سري', createdAt: from(-10) } })
    const words = ['سبب سري', 'في الخليل', '0599000000']
    expect(found(await all(pages('teacher'), s.teacher), words)).toEqual([])
    expect(found(await all([...pages('admin'), ...onlyAdmin()], s.admin), words)).toEqual(['سبب سري', 'في الخليل'])
  })
})

describe('the request of a makeup exam as a Server Action', () => {
  const idOf = (name: string) => {
    const { node } = JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8'))
    return Object.entries(node as Record<string, { exportedName: string }>).find(([, action]) => action.exportedName === name)![0]
  }
  async function send(input: unknown, userId?: string, { origin = server.url, path = `/exams/${s.midterm}` } = {}) {
    const headers = { 'next-action': idOf('requestMakeupAction'), 'content-type': 'text/plain;charset=UTF-8', origin }
    const response = await fetchMany(server.url + path, cookies.get(userId ?? '') ?? '', { method: 'POST', headers, body: JSON.stringify([input]), redirect: 'manual' })
    return { status: response.status, headers: response.headers, body: await response.text() }
  }
  const FORBIDDEN = '"error":"auth.actionForbidden"'
  const reason = 'كنت مريضًا جدًا'
  beforeEach(async () => {
    await publish(s.midterm, { startsAt: from(-30), endsAt: from(60) })
  })

  it('refuses everybody else, a foreign origin and more fields, and saves nothing', async () => {
    const input = { examId: s.midterm, reason }
    for (const id of [otherStudent, s.teacher, s.admin, teacherWhoLeft]) {
      // Also sent to a page that this person may open
      for (const path of [`/exams/${s.midterm}`, '/403']) {
        const { body } = await unchanged(() => send(input, id, { path }))
        expect(body).toContain(FORBIDDEN)
        expect(found([{ status: 0, location: '', body }], [...secrets, reason, 'أين تسكن؟'])).toEqual([])
      }
    }
    const visitor = await unchanged(() => send(input))
    expect(visitor.headers.get('x-action-redirect')).toMatch(/^\/login/)
    expect(visitor.body).not.toContain(reason)
    expect((await unchanged(() => send(input, waits, { origin: 'https://evil.example' }))).status).toBeGreaterThanOrEqual(400)
    for (const extra of [{ studentId: sent }, { decision: 'ACCEPTED' }, { confirmed: [] }, { examId: 'x' }]) {
      expect((await unchanged(() => send({ ...input, ...extra }, waits))).body).toContain('"error":"academics.staleData"')
    }
    expect((await unchanged(() => send({ examId: randomUUID(), reason }, waits))).body).toContain(FORBIDDEN)
  })

  it('saves it for the student of the session, once, and the answer and the logs hold no question and no reason', async () => {
    const student = await newStudent(s)
    const { token } = await db.$transaction((tx) => createSession(tx, student, null, false))
    cookies.set(student, `session=${token}`)
    const answers = await Promise.all(Array.from({ length: 4 }, () => send({ examId: s.midterm, reason }, student)))
    expect(answers.filter(({ body }) => body.includes('"success":true'))).toHaveLength(1)
    expect(answers.filter(({ body }) => body.includes('makeups.alreadySent'))).toHaveLength(3)
    for (const { headers } of answers) expect(headers.get('cache-control')).toContain('no-store')
    expect(answers.flatMap(({ body }) => secrets.filter((word) => body.includes(word)))).toEqual([])
    expect(await db.makeupRequest.findMany({ where: { studentId: { not: sent } }, select: { studentId: true, reason: true } })).toEqual([{ studentId: student, reason }])
    expect(JSON.stringify(await db.auditLog.findMany())).not.toContain(reason)
    expect(server.output()).not.toContain(reason)
  })
})

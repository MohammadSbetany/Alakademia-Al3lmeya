import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { globSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { PUT as saveRoute } from '@/app/api/attempts/[id]/answers/route'
import { POST as openRoute } from '@/app/api/attempts/[id]/page/route'
import { POST as startRoute } from '@/app/api/exams/[id]/attempt/route'
import AttemptPage from '@/app/exams/[id]/attempt/page'
import ExamPage from '@/app/exams/[id]/page'
import StudentExamsPage from '@/app/student/exams/page'
import { db } from '@/lib/db'
import { attemptList, staffAttempt, studentAttempts, studentResult } from '@/lib/db/queries/exam-results'
import { ownExam } from '@/lib/db/queries/own-exams'
import { unchanged } from '../academics/world'
import { newStudent, publish, published, school, type School } from '../exams/world'
import { logIn } from '../setup/log-in'
import { newAttempt } from './world'

// The table of §11 of the design. The pages of staff are in the table of tests/integration/exams/permission-matrix.test.ts

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({}),
}))

const from = (minutes: number) => new Date(Date.now() + minutes * 60_000)

let s: School, other: School
let teacherWhoLeft: string, leftBefore: string
/** The attempt of the first student. The second one has not started */
let attemptId: string
let people: Record<string, string>
beforeAll(async () => {
  ;[s, other] = [await school(2), await school(1)]
  for (const x of [s, other]) {
    await published(x, 2)
    await publish(x.midterm, { startsAt: from(-10), endsAt: from(120) })
  }
  teacherWhoLeft = (await school(0)).teacher
  await db.teacherAssignment.create({
    data: {
      offeringId: s.offeringId, teacherId: teacherWhoLeft, startedOn: new Date('2026-09-01'), startedById: s.admin,
      endedOn: new Date('2026-10-01'), endedById: s.admin,
    },
  })
  leftBefore = await newStudent(s, '2026-10-01')
  attemptId = await newAttempt(s.midterm, s.students[0], { startedAt: from(-5), endsAt: from(55), pageNumber: 1 })
  people = {
    admin: s.admin, teacher: s.teacher, 'another teacher': other.teacher, 'a teacher who left': teacherWhoLeft,
    'a classmate': s.students[1], 'a student who left': leftBefore, 'a student of another class': other.students[0],
  }
})

const FORBIDDEN = [403, { success: false, error: 'auth.actionForbidden' }]
const UNKNOWN = [200, { success: false, error: 'auth.forbidden' }]

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>
async function ask(handler: Handler, method: string, id: string, input: unknown) {
  delete (globalThis as { examRequests?: unknown }).examRequests // Not the limit of 5.8
  const body = JSON.stringify(input)
  const headers = { host: 'site.example', origin: 'https://site.example', 'content-type': 'application/json', 'content-length': `${body.length}` }
  return handler(new Request('https://site.example/', { method, headers, body }), { params: Promise.resolve({ id }) })
}
const start = (id: string) => ask(startRoute, 'POST', id, { intro: [] })
const open = (id: string) => ask(openRoute, 'POST', id, {})
const submit = (id: string) => ask(saveRoute, 'PUT', id, { page: 1, tag: '', submit: true, choices: [] })
const read = async (response: Promise<Response>) => [(await response).status, await (await response).json()]

describe('start, open, save and submit', () => {
  it.each([
    ['admin', FORBIDDEN], ['teacher', FORBIDDEN], ['another teacher', FORBIDDEN], ['a teacher who left', FORBIDDEN],
    ['a classmate', UNKNOWN], ['a student who left', UNKNOWN], ['a student of another class', UNKNOWN],
  ])('%s cannot use the attempt of a student', async (name, refusal) => {
    await logIn(people[name])
    for (const request of [open, submit]) {
      expect(await unchanged(() => read(request(attemptId)))).toEqual(refusal)
      expect(await read(request(randomUUID()))).toEqual(refusal) // Nobody learns which ID exists
    }
    // The classmate may start the exam, but not another one
    const exam = name === 'a classmate' ? other.midterm : s.midterm
    if (name !== 'a student of another class') expect(await unchanged(() => read(start(exam)))).toEqual(refusal)
    else expect(await unchanged(() => read(start(s.final)))).toEqual(refusal)
  })

  it('a visitor goes to the login', async () => {
    clearCookies()
    for (const request of [() => start(s.midterm), () => open(attemptId), () => submit(attemptId)]) {
      expect(await unchanged(() => redirectOf(request))).toBe('/login')
    }
  })

  it('the student may', async () => {
    await logIn(s.students[0])
    expect(await read(start(s.midterm))).toEqual([200, { success: true, data: { attemptId } }])
    expect(await read(open(attemptId))).toMatchObject([200, { data: { state: 'RUNNING', page: 2 } }])
  })
})

describe('the pages of a student', () => {
  const PAGES = {
    'student/exams': () => StudentExamsPage({ searchParams: Promise.resolve({}) }),
    'exams/[id]': (id: string) => ExamPage({ params: Promise.resolve({ id }) }),
    'exams/[id]/attempt': (id: string) => AttemptPage({ params: Promise.resolve({ id }) }),
  }
  const where = async (id: string) => {
    const all: (string | null)[] = []
    for (const page of Object.values(PAGES)) all.push(await redirectOf(() => page(id)))
    return all
  }

  it('has a row for every page', () => {
    const found = globSync(['src/app/exams/**/page.tsx', 'src/app/student/exams/**/page.tsx']).map((path) => path.slice(8, -9))
    expect(found.sort()).toEqual(Object.keys(PAGES).sort())
  })

  it('open only for the student, and nobody learns which ID exists', async () => {
    await logIn(s.students[0])
    expect(await where(s.midterm)).toEqual([null, null, null])
    await logIn(s.students[1]) // Has not started
    expect(await where(s.midterm)).toEqual([null, null, `/exams/${s.midterm}`])
    const nothing = [null, '/403', '/403']
    for (const id of [s.final, other.midterm, randomUUID(), 'x']) expect(await where(id)).toEqual(nothing)
    for (const name of ['a student who left', 'a student of another class']) {
      await logIn(people[name])
      expect(await where(s.midterm)).toEqual(nothing)
    }
  })

  it('send staff to their own page of the exam, which checks their right', async () => {
    for (const [name, area] of [['admin', 'admin'], ['teacher', 'teacher'], ['another teacher', 'teacher'], ['a teacher who left', 'teacher']]) {
      await logIn(people[name])
      for (const id of [s.midterm, randomUUID()]) expect(await where(id)).toEqual(['/403', `/${area}/exams/${id}`, '/403'])
      expect(await where('x')).toEqual(['/403', '/403', '/403'])
    }
  })

  it('send visitors and deactivated accounts to the login', async () => {
    clearCookies()
    expect(await where(s.midterm)).toEqual(['/login', ...Array(2).fill(`/login?exam=${s.midterm}`)])
    const student = await newStudent(s)
    await logIn(student)
    await db.user.update({ where: { id: student }, data: { deactivatedAt: new Date() } })
    for (const path of await where(s.midterm)) expect(path).toMatch(/^\/login\?expired=1/)
  })
})

describe('what the queries give', () => {
  const now = () => from(60) // The attempt has ended
  it.each([['teacher', 1], ['another teacher', 0], ['a teacher who left', 0], ['admin', 1]])('to %s', async (name, count) => {
    const asking = { teacherId: name === 'admin' ? null : people[name] }
    const { items, totals } = await attemptList(db, s.midterm, { ...asking, page: 1 }, now())
    expect(items.filter((row) => row.attemptId === attemptId)).toHaveLength(count)
    expect(Object.values(totals).some((total) => total > 0)).toBe(count === 1)
    expect(await studentAttempts(db, { studentId: s.students[0] }, asking, now())).toHaveLength(count)
    const attempt = await staffAttempt(db, attemptId, asking, now())
    if (count === 0) expect(attempt).toBeNull()
    else expect(attempt!.result!.questions).toHaveLength(2)
  })

  it('the exam and its result only to the students of the offering, each with the own choices', async () => {
    const released = from(120 + 24 * 60 + 1)
    const [a, b] = s.students
    const { questionOrder: [question] } = await db.examAttempt.findUniqueOrThrow({ where: { id: attemptId } })
    await db.examAnswer.create({ data: { attemptId, examId: s.midterm, questionId: question, optionKey: 2, page: 1, place: 1, savedAt: from(0) } })
    const chosen = async (id: string) => (await studentResult(db, s.midterm, id, released))?.questions.flatMap((q) => q.chosenKey ?? [])
    expect([await chosen(a), await chosen(b)]).toEqual([[2], []])
    for (const id of [other.students[0], leftBefore, s.teacher, s.admin, randomUUID()]) {
      expect([await ownExam(db, id, s.midterm, released), await chosen(id)]).toEqual([null, undefined])
    }
  })
})

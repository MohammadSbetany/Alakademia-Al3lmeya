import '../setup/next-mocks'
import { globSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { fillText, messages } from '@/lib/i18n'
import { user } from '../academics/world'
import { hidesAnswers, hidesQuestions } from '../exams/secrets'
import { newAttempt, newQuestion, publish, published, school, type School } from '../exams/world'
import { made, save } from '../practice/world'
import { fetchMany, root, startBuiltServer } from '../setup/built-server'
import { option, submitted } from './world'

// All pages and GET routes of the whole site, as real requests of students to the production build. Only the correct answers, or only
// the questions, change in the database, and every answer must stay the same: also of pages that have nothing to do with exams.
// A new page or route stops the test until it is in one of the lists. It needs `npm run build`

let server: Awaited<ReturnType<typeof startBuiltServer>>
let s: School
/** One runs, one has submitted, one has not started. All submitted the final, which has ended without results, and a practice exam */
let runs: string, sent: string, waits: string
let done: Record<string, string>
let open: Record<string, string>
let bankId: string
const cookies = new Map<string, string>()
const from = (minutes: number) => new Date(Date.now() + minutes * 60_000)

beforeAll(async () => {
  server = await startBuiltServer()
  s = await school(3)
  ;[runs, sent, waits] = s.students
  ;[done, open] = [{}, {}]
  const [first] = await published(s, 3)
  bankId = first
  await published(s, 2, s.final)
  await newQuestion(s)
  await db.exam.updateMany({ where: { id: { in: [s.midterm, s.final] } }, data: { publishedAt: null } })
  for (const id of s.students) {
    // Now, because a result shows its questions for only 24 hours
    done[id] = await made(id, s.subjectId, from(-2))
    await save(id, done[id], [[1, 1], [2, 2], [3, 3]], true, from(-2))
    open[id] = await made(id, s.subjectId, from(-1))
    await save(id, open[id], [[1, 1], [2, 2]], false, from(-1))
  }
  await publish(s.midterm, { startsAt: from(-30), endsAt: from(60) })
  await publish(s.final, { startsAt: from(-100), endsAt: from(-31) })
  const answer = async (attemptId: string, examId: string, minutes: number) => {
    const rows = await db.examQuestion.findMany({ where: { examId }, orderBy: { position: 'asc' } })
    const data = await Promise.all(rows.map(async ({ id }, i) => (
      { attemptId, examId, questionId: id, optionKey: await option(id, i === 0), page: 1, place: i + 1, savedAt: from(minutes) }
    )))
    await db.examAnswer.createMany({ data })
  }
  for (const id of s.students) {
    const attemptId = await newAttempt(s.final, id, { startedAt: from(-80), endsAt: from(-31) })
    await answer(attemptId, s.final, -60)
    await submitted(attemptId, from(-40))
  }
  await answer(await newAttempt(s.midterm, runs, { startedAt: from(-5), endsAt: from(55), pageNumber: 1 }), s.midterm, -3)
  const over = await newAttempt(s.midterm, sent, { startedAt: from(-20), endsAt: from(40) })
  await answer(over, s.midterm, -15)
  await submitted(over, from(-10))
  const teacherWhoLeft = await user('TEACHER')
  await db.teacherAssignment.create({
    data: {
      offeringId: s.offeringId, teacherId: teacherWhoLeft, startedOn: new Date('2026-09-01'), startedById: s.admin,
      endedOn: new Date('2026-10-01'), endedById: s.admin,
    },
  })
  strangers.push(teacherWhoLeft, (await school(0)).teacher)
  for (const id of [...s.students, ...strangers]) {
    const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
    cookies.set(id, `session=${token}`)
  }
}, 60_000)
afterAll(() => server?.stop())
const strangers: string[] = []

/** The addresses for this person. Without one, the reason */
const PAGES: Record<string, (id: string) => string[]> = {
  '403': () => ['/403'], '': () => ['/'], login: () => ['/login'],
  books: () => ['/books'], 'books/problem': () => ['/books/problem'], 'books/[editionId]': () => [`/books/${s.subjectId}`],
  'exams/[id]': () => [`/exams/${s.midterm}`, `/exams/${s.final}`],
  'exams/[id]/attempt': () => [`/exams/${s.midterm}/attempt`, `/exams/${s.final}/attempt`],
  'student/attendance': () => ['/student/attendance'], 'student/classes': () => ['/student/classes'],
  'student/classes/[id]': () => [`/student/classes/${s.classId}`], 'student/dashboard': () => ['/student/dashboard'],
  'student/exams': () => ['/student/exams', '/student/exams?past=2'], 'student/grades': () => ['/student/grades'],
  'student/lectures': () => ['/student/lectures'], 'student/practice': () => ['/student/practice'],
  'student/practice/[id]': (id) => [`/student/practice/${open[id]}`, `/student/practice/${done[id]}`],
  'student/practice/[id]/result': (id) => [`/student/practice/${done[id]}/result`, `/student/practice/${open[id]}/result`],
  'student/subjects': () => ['/student/subjects'],
}
const ROUTES: Record<string, () => string> = {
  session: () => '/api/session', health: () => '/api/health', 'health/alarms': () => '/api/health/alarms',
  'books/files/[fileId]/pages/[page]': () => `/api/books/files/${s.subjectId}/pages/1`,
  'ready-results/marks': () => `/api/ready-results/marks?exam=${s.midterm}&exam=${s.final}`,
  'ready-results/[examId]/answers': () => `/api/ready-results/${s.final}/answers`,
}
const STAFF_PAGES = () => ['admin', 'teacher'].flatMap((area) => [
  `/${area}/exams/${s.midterm}`, `/${area}/exams/${s.midterm}/preview`, `/${area}/exams/${s.midterm}/questions/add`,
  `/${area}/exams/${s.final}/students/${sent}`, `/${area}/question-bank`, `/${area}/question-bank/${s.subjectId}`,
  `/${area}/question-bank/${s.subjectId}/questions/${bankId}`,
]).concat([`/admin/ready-results/${s.final}`, '/admin/ready-results'])

/** The minutes that are left, in the only sentence that has them: a minute can pass between two answers */
const [beforeMinutes, afterMinutes] = messages.examTaking.lessTime.split('، ')[1].split('{minutes:minute}')
const minutesLeft = new RegExp(`(?<=${beforeMinutes})\\d+ دقيقة(?=${afterMinutes.replace('.', '\\.')})`, 'g')
/** What is new in every answer: the nonce, the ID of a request, the stamps, the clock, and the seconds and minutes that are left */
const NEW = [
  /nonce(=|\\?":)\\?"[^"\\]+/g, /"[\w-]{21}[mv]"/g, /stamp\\?":\\?"[\da-f-]{36}/g, /\d{4}-\d\d-\d\dT[\d:.]+Z/g, /\b\d\d:\d\d\b/g, /left\\?":\d+/g,
  minutesLeft,
]
const withoutNew = (body: string) => NEW.reduce((text, part) => text.replace(part, ''), body)
async function get(path: string, userId: string): Promise<unknown[]> {
  const answers: unknown[] = []
  for (const headers of path.startsWith('/api/') ? [{}] : [{}, { rsc: '1' }] as Record<string, string>[]) {
    const ask = (address: string) => fetchMany(server.url + address, cookies.get(userId)!, { headers, redirect: 'manual' })
    let response = await ask(path)
    const to = response.headers.get('location')
    if (headers.rsc && to?.match(/[?&]_rsc\b/)) response = await ask(to)
    const body = withoutNew(await response.text())
    answers.push([path, response.status, response.headers.get('location'), response.headers.get('content-disposition'), body])
  }
  return answers
}
const all = async (userId: string, paths: string[]) => (await Promise.all(paths.map((path) => get(path, userId)))).flat()
const own = (id: string) => [...Object.values(PAGES).flatMap((paths) => paths(id)), ...Object.values(ROUTES).map((path) => path())]

it('knows every page and every GET route that is not only for staff', () => {
  const names = (files: string[], cut: RegExp) => files.map((file) => file.replace(cut, '').replace(/\/?(page\.tsx|route\.ts)$/, '')).sort()
  expect(names(globSync('src/app/**/page.tsx', { cwd: root, exclude: ['src/app/admin', 'src/app/teacher'] }), /^src\/app\//)).toEqual(Object.keys(PAGES).sort())
  const routes = globSync('src/app/**/route.ts', { cwd: root })
    .filter((file) => /export (async function|const) GET\b/.test(readFileSync(`${root}/${file}`, 'utf8')))
  expect(names(routes, /^src\/app\/api\//)).toEqual(Object.keys(ROUTES).sort())
})

it('leaves out the minutes that are left, and no other number', () => {
  const minutes = (count: number) => withoutNew(fillText(messages.examTaking.lessTime, { time: '10:30 ص', minutes: count }))
  expect(minutes(58)).toBe(minutes(59))
  expect(minutes(58)).toContain(beforeMinutes)
  for (const text of ['المدة 59 دقيقة', '59 دقيقة فقط', `${beforeMinutes}59 سؤال`, 'النقاط 59']) expect(withoutNew(text)).toBe(text)
})

describe('while an exam runs and the results of another one are not released', () => {
  it.each([['who writes the exam', () => runs], ['who has submitted', () => sent], ['who has not started', () => waits]])(
    'no answer to a student %s changes with the correct answers and difficulties', async (_name, id) => {
      expect(await hidesAnswers(() => all(id(), own(id())))).toBe(true)
    }, 180_000)

  it('no page or route changes with the questions, for the student who has not started', async () => {
    // Only the total of the points, which the page of the exam shows before the start (1.7)
    const total = new RegExp(`(${messages.examTakingNew.totalPoints}.{0,120}?)\\b\\d+\\b`, 'g')
    const answers = async () => (await all(waits, own(waits))).map((answer) => JSON.stringify(answer).replace(total, '$1'))
    expect(await hidesQuestions(answers)).toBe(true)
  }, 60_000)

  it('no page of staff tells a student, a former teacher or another teacher anything', async () => {
    for (const id of [sent, ...strangers]) expect(await hidesQuestions(() => all(id, STAFF_PAGES()))).toBe(true)
    expect(await hidesAnswers(() => all(sent, STAFF_PAGES()))).toBe(true)
  }, 180_000)
})

describe('the report of a question, the only action of students in a file that reaches the correct answers', () => {
  const { node } = JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8'))
  const [actionId] = Object.entries(node as Record<string, { exportedName: string }>).find(([, action]) => action.exportedName === 'reportQuestionAction')!
  const headers = () => ({ 'next-action': actionId, 'content-type': 'text/plain;charset=UTF-8', origin: server.url })
  const report = async (place: number, text: string) => {
    const response = await fetchMany(`${server.url}/403`, cookies.get(sent)!, {
      method: 'POST', headers: headers(), body: JSON.stringify([{ practiceExamId: done[sent], place, text }]), redirect: 'manual',
    })
    return [response.status, (await response.text()).split('\n').filter((line) => line.includes('"success"'))]
  }

  it('gives the same answer for every correct answer', async () => {
    const answers = async () => [await report(1, ' '), await report(1, 'خطأ'), await report(2, 'خطأ'), await report(9, 'خطأ')]
    expect(JSON.stringify(await answers())).toContain('practice.openExam')
    expect(await hidesAnswers(answers)).toBe(true)
    // The practice exam is open again, as soon as the student has no open exam
    await publish(s.midterm, { startsAt: from(-90), endsAt: from(-30) })
    await answers()
    expect(JSON.stringify(await answers())).not.toContain('practice.openExam')
    expect(await hidesAnswers(answers)).toBe(true)
  }, 60_000)

  it('the test finds the correct answers on the page of the result, which may show them now', async () => {
    expect(await hidesAnswers(() => all(sent, [`/student/practice/${done[sent]}/result`]))).toBe(false)
  })
})

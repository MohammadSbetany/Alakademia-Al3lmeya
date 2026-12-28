import { captureOutput } from '../setup/no-secrets'
import { clearCookies, redirectOf } from '../setup/next-mocks'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as getFile } from '@/app/api/ready-results/[examId]/answers/route'
import { GET as getMarks } from '@/app/api/ready-results/marks/route'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { AnswersTooLong } from '@/lib/ready-results'
import { content, newQuestion, publish, putIn } from '../exams/world'
import { gradeSchool, sit } from '../grades/world'
import { startBuiltServer } from '../setup/built-server'
import { itIsOnlyForAdmins, logIn, logInAs } from '../setup/log-in'
import { changeRole } from '../setup/owner-db'
import { packed, readPdf } from './helpers/pdf'
import { rename } from './helpers/read'

/** What happens in place of the program that makes the file */
const program = vi.hoisted(() => ({ run: null as null | (() => Promise<unknown>), signals: [] as (AbortSignal | undefined)[] }))
vi.mock('@/lib/ready-results/answers-pdf', async (original) => {
  const real = await original<typeof import('@/lib/ready-results/answers-pdf')>()
  const answersPdf: typeof real.answersPdf = (data, signal) => {
    program.signals.push(signal)
    return program.run ? (program.run() as never) : real.answersPdf(data, signal)
  }
  return { ...real, answersPdf }
})
beforeEach(clearCookies)
afterEach(() => {
  Object.assign(program, { run: null, signals: [] })
  vi.restoreAllMocks()
})

const SITE = 'https://academy.example/api/ready-results'
const file = (examId: string, request = new Request(`${SITE}/x/answers`)) => getFile(request, { params: Promise.resolve({ examId }) })
const marks = (query: string) => getMarks(new Request(`${SITE}/marks?${query}`))
const NO_STORE = { 'cache-control': 'private, no-store', 'x-accel-buffering': 'no' }

/** The midterm ended on 2026-11-10. With a secret question, a subject and a class that must never appear in a refusal */
async function secretExam() {
  const s = await gradeSchool(1)
  const offeringId = s.c.o['a@1']
  const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: offeringId } })
  await db.subject.update({ where: { id: subjectId }, data: { name: `سري ${s.tag}` } })
  await db.class.update({ where: { id: s.c.id }, data: { name: `سري ${s.tag}` } })
  const exam = s.exams['a@1'].midterm
  await putIn(exam, await newQuestion({ subjectId, admin: s.admin }, content('سري Q3')))
  await sit(s.students[0].id, exam, 20)
  await rename(s.students[0].id, `سري ${s.tag}`)
  return { s, exam, subjectId }
}
const later = (hours: number) => new Date(Date.now() + hours * 3_600_000)
const run = (exam: string, from: number, to: number) => publish(exam, { startsAt: later(from), endsAt: later(to) })

/** Everything that the answer has. A refusal never says anything about an exam */
async function refusal(response: Response) {
  const text = await response.text()
  expect(text + JSON.stringify([...response.headers])).not.toContain('سري')
  expect(Object.fromEntries(response.headers)).toEqual({ ...NO_STORE, 'content-type': 'text/plain; charset=utf-8' })
  return [response.status, text]
}
const NOT_READY = [409, 'نتائج هذا الامتحان غير جاهزة']
const NOT_FOUND = [404, 'الصفحة غير موجودة']
const FAILED = 'تعذّر إعداد الملف. حاول مرة أخرى'

describe('the answers PDF', () => {
  it('is a private file with its name', async () => {
    const { s, exam } = await secretExam()
    await logInAs('ADMIN')
    const response = await file(exam)
    expect(response.status).toBe(200)
    expect(Object.fromEntries(response.headers)).toEqual({
      ...NO_STORE, 'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="answers.pdf"; filename*=UTF-8''${encodeURIComponent(`سري ${s.tag} - امتحان نصفي - 2026-2027.pdf`)}`,
    })
    const { pages, outside } = await readPdf(new Uint8Array(await response.arrayBuffer()))
    expect(packed(pages.join(''))).toContain('Q3')
    expect(outside).toEqual([])
    expect((await file(exam.toUpperCase())).status).toBe(200)
  })

  it('does not exist before the release, also not for admin, and the program never starts (6.4)', async () => {
    const { exam } = await secretExam()
    await logInAs('ADMIN')
    const states: [string, () => Promise<unknown>][] = [
      ['in the future', () => run(exam, 24, 26)], ['running', () => run(exam, -1, 1)], ['waiting for the release', () => run(exam, -2, -1)],
      ['a draft', () => db.exam.update({ where: { id: exam }, data: { publishedAt: null } })],
    ]
    for (const [name, change] of states) {
      await change()
      expect([name, await refusal(await file(exam))]).toEqual([name, NOT_READY])
      expect([name, await (await marks(`exam=${exam}`)).json()]).toEqual([name, {}])
    }
    await publish(exam, { startsAt: new Date('2026-11-10T09:00:00Z'), endsAt: new Date('2026-11-10T12:00:00Z') })
    expect((await file(exam)).status).toBe(200)
    await db.exam.update({ where: { id: exam }, data: { cancelledAt: new Date() } })
    expect(await refusal(await file(exam))).toEqual(NOT_READY)
    expect(program.signals).toHaveLength(1)
  })

  it('does not exist for another kind of exam or a wrong ID (6.5)', async () => {
    const { exam } = await secretExam()
    await logInAs('ADMIN')
    for (const type of ['ADDITIONAL', 'DEMO'] as const) {
      await db.exam.update({ where: { id: exam }, data: { type, name: 'سري', percentage: 0 } })
      expect(await refusal(await file(exam))).toEqual(NOT_FOUND)
    }
    for (const id of [randomUUID(), 'x', '', `${exam}'--`, '../marks', '\r\nX: 1']) expect(await refusal(await file(id))).toEqual(NOT_FOUND)
    expect(program.signals).toEqual([])
  })

  it('names the question with an unknown sign (4.7)', async () => {
    const { s, exam, subjectId } = await secretExam()
    await putIn(exam, await newQuestion({ subjectId, admin: s.admin }, content('سري 中')))
    await logInAs('ADMIN')
    const output = captureOutput()
    expect(await refusal(await file(exam))).toEqual([422, 'تعذّر إعداد ملف الإجابات بسبب رمز غير معروف في السؤال رقم 4. صحّح السؤال في صفحة الامتحان'])
    expect(output).toEqual([])
  })

  it('fails with one sentence, and only the ID of the exam is in the log (4.15, 6.7)', async () => {
    const { exam } = await secretExam()
    await logInAs('ADMIN')
    const output = captureOutput()
    program.run = async () => { throw new Error('سري Q3') }
    expect(await refusal(await file(exam))).toEqual([500, FAILED])
    expect(output).toHaveLength(1)
    expect(output[0]).toMatch(new RegExp(`^The answers PDF of exam ${exam} failed: Error`))
    expect(String(output[0])).not.toMatch(/سري|Q3/)
    program.run = async () => { throw new AnswersTooLong('سري Q3') }
    expect(await refusal(await file(exam))).toEqual([422, messages.readyResults.answersTooLong])
    expect(String(output.pop())).not.toMatch(/سري|Q3/)
    program.run = async () => 'BUSY'
    expect(await refusal(await file(exam))).toEqual([503, FAILED])
    expect(output).toHaveLength(1)
  })

  // Up to five other files come first, so this can take minutes
  it('is not for somebody whose session ended while the file was made', async () => {
    const { exam } = await secretExam()
    const ends: [(id: string) => Promise<unknown>, string][] = [
      [(id) => db.session.deleteMany({ where: { userId: id } }), '/login?expired=1'],
      [(id) => db.user.update({ where: { id }, data: { deactivatedAt: new Date() } }), '/login?expired=1'],
      [(id) => changeRole(id, 'TEACHER'), '/403'],
    ]
    for (const [end, to] of ends) {
      const { id } = await logInAs('ADMIN')
      program.run = async () => {
        await end(id)
        return { bytes: new Uint8Array([1]) }
      }
      expect(await redirectOf(() => file(exam))).toBe(to)
    }
  })

  it('is stopped with its request', async () => {
    const { exam } = await secretExam()
    await logInAs('ADMIN')
    const controller = new AbortController()
    program.run = async () => 'BUSY'
    await file(exam, new Request(`${SITE}/x/answers`, { signal: controller.signal }))
    controller.abort()
    expect(program.signals[0]?.aborted).toBe(true)
  })
})

describe('the marks', () => {
  it('are only hashes, and change with the data (5.3)', async () => {
    const { s, exam } = await secretExam()
    const { final } = s.exams['a@1']
    await run(final, 24, 26)
    await logInAs('ADMIN')
    const ask = async (query: string) => {
      const response = await marks(query)
      expect([response.status, response.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
      return response.json() as Promise<Record<string, string>>
    }
    // The final is not ready, so it is missing
    const all = await ask(`exam=${exam}&exam=${final}&exam=${randomUUID()}`)
    expect(Object.keys(all)).toEqual([exam])
    expect(all[exam]).toMatch(/^[\w-]{22}$/)
    expect(await ask(`exam=${exam.toUpperCase()}&class=${s.c.id.toUpperCase()}`)).toEqual(all)
    await db.class.update({ where: { id: s.c.id }, data: { name: 'اسم آخر' } })
    expect((await ask(`exam=${exam}`))[exam]).not.toBe(all[exam])
    await db.exam.update({ where: { id: exam }, data: { cancelledAt: new Date() } })
    expect(await ask(`exam=${exam}`)).toEqual({})
  })

  it('need 1 to 20 valid IDs', async () => {
    await logInAs('ADMIN')
    const ids = (count: number) => Array.from({ length: count }, () => `exam=${randomUUID()}`).join('&')
    expect((await marks(ids(20))).status).toBe(200)
    for (const query of ['', ids(21), 'exam=x', `${ids(1)}&exam=`, `${ids(1)}&class=x`, `${ids(1)}&class=`, `exams=${randomUUID()}`]) {
      const response = await marks(query)
      expect([query, response.status, await response.text()]).toEqual([query, 400, ''])
    }
  })
})

describe('everybody except admin', () => {
  let ids: string[]
  let s: Awaited<ReturnType<typeof secretExam>>['s']
  beforeAll(async () => {
    const found = await secretExam()
    s = found.s
    ids = [found.exam, s.exams['a@1'].final, randomUUID(), 'x', '']
  })
  const nothingWasMade = async () => expect(program.signals).toEqual([])
  describe('gets no file', () => {
    itIsOnlyForAdmins(() => file(ids[0]), nothingWasMade)
  })
  describe('gets no marks', () => {
    itIsOnlyForAdmins(() => marks(`exam=${ids[0]}`), nothingWasMade)
  })

  it('gets the same answer for every ID, also the teacher and the student of the exam (6.2)', async () => {
    for (const user of [s.teacher, s.students[0].id]) {
      await logIn(user)
      for (const id of ids) {
        expect(await redirectOf(() => file(id))).toBe('/403')
        expect(await redirectOf(() => marks(`exam=${id}`))).toBe('/403')
      }
    }
    clearCookies()
    for (const id of ids) expect(await redirectOf(() => file(id))).toBe('/login')
    await nothingWasMade()
  })
})

// As a browser reaches them. It needs `npm run build`
describe('in the production build', () => {
  let server: Awaited<ReturnType<typeof startBuiltServer>>
  beforeAll(async () => { server = await startBuiltServer() }, 30_000)
  afterAll(() => server?.stop())
  /** A new login ends the one before, so each user needs one cookie for all requests */
  const cookieOf = async (userId: string) => `session=${(await db.$transaction((tx) => createSession(tx, userId, null, false))).token}`
  const ask = (cookie: string, path: string, init: RequestInit = {}) =>
    fetch(`${server.url}/api/ready-results/${path}`, { redirect: 'manual', headers: { cookie }, ...init })

  it('makes the file with its program, and keeps it private', async () => {
    const { s, exam } = await secretExam()
    const admin = await cookieOf(s.admin)
    const response = await ask(admin, `${exam}/answers`)
    expect([response.status, response.headers.get('content-type'), response.headers.get('cache-control')])
      .toEqual([200, 'application/pdf', 'private, no-store'])
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(packed((await readPdf(new Uint8Array(await response.arrayBuffer()))).pages.join(''))).toContain('Q3')
    expect(Object.keys(await (await ask(admin, `marks?exam=${exam}`)).json())).toEqual([exam])

    const others = [[await cookieOf(s.teacher), '/403'], [await cookieOf(s.students[0].id), '/403'], ['', '/login']]
    for (const [user, to] of others) {
      for (const path of [`${exam}/answers`, `${randomUUID()}/answers`, `marks?exam=${exam}`]) {
        const refused = await ask(user, path)
        expect([refused.status, refused.headers.get('location'), await refused.text()]).toEqual([307, to, ''])
        expect(refused.headers.get('cache-control')).toBe('private, no-store')
      }
    }
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) expect((await ask(admin, `${exam}/answers`, { method })).status).toBe(405)
    expect(server.output()).not.toMatch(/سري|Q3/)
  })

  it('makes one file at a time, refuses too many, and stops when the browser is gone', async () => {
    const { s, exam, subjectId } = await secretExam()
    const text = 'وقال أهل العلم في هذه المسألة إن الراجح ما دل عليه الدليل الصحيح '.repeat(28)
    const questions = await Promise.all(Array.from({ length: 120 }, (_, i) =>
      newQuestion({ subjectId, admin: s.admin }, content(String(i), { text: `${i} ${text}`, options: [1, 2, 3, 4].map((o) => `${o} ${text.slice(0, 480)}`) }))))
    for (const id of questions) await putIn(exam, id)
    /** The programs that this server has started and that still run */
    const programs = () => execFileSync('ps', ['-ax', '-o', 'ppid=,command='], { encoding: 'utf8' }).split('\n')
      .filter((line) => parseInt(line) === server.pid && line.includes('answers-maker.mjs')).length

    const admin = await cookieOf(s.admin)
    const browser = new AbortController()
    const answers = Array.from({ length: 12 }, () =>
      ask(admin, `${exam}/answers`, { signal: browser.signal }).then((r) => r.status, () => 'gone'))
    let most = 0
    const watch = setInterval(() => { most = Math.max(most, programs()) }, 40)
    // Six have a place, and the other six get their answer while the first file is still being made
    let refused = 0
    for (const answer of answers) void answer.then((status) => { if (status === 503) refused += 1 })
    await vi.waitFor(() => expect(refused).toBe(6), 20_000)
    // The refusals can come before the first program has started. `most` finds a second one
    await vi.waitFor(() => expect(programs()).toBe(1), 20_000)
    browser.abort()
    await vi.waitFor(() => expect(programs()).toBe(0), 5_000)
    clearInterval(watch)
    expect(most).toBe(1)
    expect((await Promise.all(answers)).filter((status) => status === 'gone').length).toBeGreaterThan(0)
    // The next one has its place at once
    expect((await ask(admin, `${exam}/answers`)).status).toBe(200)
    expect(server.output()).not.toMatch(/سري|failed/)
  }, 90_000)
})

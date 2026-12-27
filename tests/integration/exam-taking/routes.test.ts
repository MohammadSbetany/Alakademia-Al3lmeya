import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PUT as saveRoute } from '@/app/api/attempts/[id]/answers/route'
import { POST as openRoute } from '@/app/api/attempts/[id]/page/route'
import { POST as startRoute } from '@/app/api/exams/[id]/attempt/route'
import { db } from '@/lib/db'
import { unchanged } from '../academics/world'
import { publish, published, school } from '../exams/world'
import { logIn } from '../setup/log-in'
import { captureOutput, expectNoSecrets } from '../setup/no-secrets'
import { idNumbers } from '../setup/people'
import { answersOf, attempt, newAttempt } from './world'

// The routes use the real clock, so this exam runs now
const MINUTE = 60_000
const from = (minutes: number) => new Date(Date.now() + minutes * MINUTE)

/** An exam that runs now, with two questions and two students */
async function exam() {
  const s = await school(2)
  await published(s, 2)
  await publish(s.midterm, { startsAt: from(-10), endsAt: from(120) })
  const [a, b] = s.students
  return { ...s, a, b }
}
type Exam = Awaited<ReturnType<typeof exam>>
/** An attempt of `a` with an open page */
const started = ({ midterm, a }: Exam) =>
  newAttempt(midterm, a, { startedAt: from(-5), endsAt: from(55), pageNumber: 1 })
const firstQuestion = async (attemptId: string) => (await attempt(attemptId)).questionOrder[0]

beforeEach(() => {
  clearCookies()
  delete (globalThis as { examRequests?: unknown }).examRequests // The limit of 5.8 counts for each test
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const HOST = 'site.example'
const own = { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json' }
const ROUTES = {
  start: { method: 'POST', handler: startRoute, body: { intro: [] as unknown[] } },
  open: { method: 'POST', handler: openRoute, body: {} },
  save: { method: 'PUT', handler: saveRoute, body: { page: 1, tag: '', submit: false, choices: [] as unknown[] } },
}
type Name = keyof typeof ROUTES
const names = Object.keys(ROUTES) as Name[]

function send(name: Name, id: string, content?: unknown, headers: Record<string, string | null> = {}) {
  const { method, handler, body } = ROUTES[name]
  const text = typeof content === 'string' ? content : JSON.stringify(content ?? body)
  const all = Object.entries({ ...own, 'content-length': String(Buffer.byteLength(text)), ...headers })
  const request = new Request(`https://${HOST}/`, {
    method, body: text, headers: all.filter((entry): entry is [string, string] => entry[1] !== null),
  })
  return handler(request, { params: Promise.resolve({ id }) })
}
const read = async (response: Response) => ({ status: response.status, body: await response.json() })
const REFUSED = { status: 403, body: { success: false, error: 'auth.actionForbidden' } }
const UNKNOWN = { status: 200, body: { success: false, error: 'auth.forbidden' } }
const BUSY = { status: 200, body: { success: false, error: 'auth.busy' } }

/** Nothing is written, and the answer is this one */
const expectOnly = async (expected: object, ...request: Parameters<typeof send>) =>
  expect(await unchanged(async () => read(await send(...request)))).toEqual(expected)

describe('who gets an answer (14.1 to 14.3)', () => {
  let x: Exam
  let attemptId: string
  let targets: Record<Name, string>
  beforeAll(async () => {
    x = await exam()
    attemptId = await started(x)
    targets = { start: x.midterm, open: attemptId, save: attemptId }
  })

  it.each(names)('%s: refuses a foreign origin before the login, a visitor, an ended and a deactivated account', async (name) => {
    for (const origin of ['https://evil.example', null, 'null']) await expectOnly(REFUSED, name, targets[name], undefined, { origin })
    const target = () => unchanged(() => redirectOf(() => send(name, targets[name])))
    expect(await target()).toBe('/login')
    await logIn(x.a)
    await expectOnly(REFUSED, name, targets[name], undefined, { origin: 'https://evil.example' })
    await db.user.update({ where: { id: x.a }, data: { deactivatedAt: new Date() } })
    expect(await target()).toBe('/login?expired=1')
    await db.user.update({ where: { id: x.a }, data: { deactivatedAt: null } })
  })

  it.each(names)('%s: refuses admin and the teacher of the exam', async (name) => {
    for (const id of [x.admin, x.teacher]) {
      await logIn(id)
      await expectOnly(REFUSED, name, targets[name])
    }
  })

  it.each(names)('%s: answers the same for the ID of another student, an unknown ID and no ID', async (name) => {
    const other = await exam()
    await logIn(x.a)
    const foreign = name === 'start' ? other.midterm : await started(other)
    for (const id of [foreign, randomUUID(), 'x', `${targets[name]}' OR true`, '']) await expectOnly(UNKNOWN, name, id)
  })
})

describe('the input', () => {
  const id = randomUUID()
  const pick = (...choice: unknown[]) => ({ ...ROUTES.save.body, choices: [choice] })
  const answered = (change: object) => ({ intro: [{ id, text: 'x', boxes: [], ...change }] })
  it.each<[string, Name, unknown]>([
    ['a claimed student', 'start', { intro: [], studentId: id }],
    ['a claimed time', 'start', { intro: [], arrivedAt: '2030-01-01T00:00:00Z' }],
    ['11 answers before the exam', 'start', { intro: Array.from({ length: 11 }, () => ({ id, text: null, boxes: [] })) }],
    ['a text of 10,001 characters', 'start', answered({ text: 'x'.repeat(10_001) })],
    ['a box that cannot exist', 'start', answered({ boxes: [10] })],
    ['an extra field for the page', 'open', { page: 5 }],
    ['a claimed time', 'save', { ...ROUTES.save.body, arrivedAt: '2030-01-01T00:00:00Z' }],
    ['option 0', 'save', pick(id, 0, 1, 1)],
    ['option 5', 'save', pick(id, 5, 1, 1)],
    ['half an option', 'save', pick(id, 1.5, 1, 1)],
    ['a question without a correct ID', 'save', pick('x', 1, 1, 1)],
    ['a number that is too large', 'save', pick(id, 1, 1, 2 ** 31)],
    ['201 choices', 'save', { ...ROUTES.save.body, choices: Array.from({ length: 201 }, () => [id, 1, 1, 1]) }],
    ['no submit', 'save', { page: 1, tag: '', choices: [] }],
    ['broken JSON', 'save', '{"page":'],
    ['null', 'open', 'null'],
    ['300 KB', 'start', { intro: [], more: 'x'.repeat(300_000) }],
  ])('is refused with %s (%s)', async (_, name, content) => {
    const x = await exam()
    await logIn(x.a)
    await expectOnly(REFUSED, name, name === 'start' ? x.midterm : await started(x), content)
  })

  it('is refused with another content type, or without a length', async () => {
    const x = await exam()
    const attemptId = await started(x)
    await logIn(x.a)
    await expectOnly(REFUSED, 'save', attemptId, undefined, { 'content-type': 'text/plain' })
    await expectOnly(REFUSED, 'save', attemptId, undefined, { 'content-length': null })
  })
})

describe('the answers', () => {
  it('start, open, save and submit, never kept by a browser or a proxy', async () => {
    const x = await exam()
    await logIn(x.a)
    const output = captureOutput()
    const ask = async (...request: Parameters<typeof send>) => {
      const response = await send(...request)
      expect([response.status, response.headers.get('cache-control')]).toEqual([200, 'no-store'])
      const body = await response.json()
      expect(body.success).toBe(true)
      return body.data
    }
    const { attemptId } = await ask('start', x.midterm)
    const { page, tag, questions } = await ask('open', attemptId)
    const save = { page, tag, submit: false, choices: [[questions[0].id, 3, page, 1]] }
    expect(await ask('save', attemptId, save)).toMatchObject({ state: 'RUNNING', tag })
    expect(await ask('save', attemptId, { ...save, submit: true })).toMatchObject({ state: 'ENDED', by: 'SUBMITTED', lost: 0 })
    expect(await answersOf(attemptId)).toEqual({ [questions[0].id]: 3 })
    vi.restoreAllMocks()
    await expectNoSecrets(output, { idNumbers })
  })

  it('a body that arrives after the deadline is late, also when the request came before it (3.2)', async () => {
    const x = await exam()
    const attemptId = await started(x)
    await logIn(x.a)
    const question = await firstQuestion(attemptId)
    const text = JSON.stringify({ ...ROUTES.save.body, choices: [[question, 1, 1, 1]] })
    vi.useFakeTimers({ toFake: ['Date'] })
    const send = (wait: number) => {
      const body = new ReadableStream({
        pull(controller) {
          vi.setSystemTime(Date.now() + wait * MINUTE)
          controller.enqueue(new TextEncoder().encode(text))
          controller.close()
        },
      }, { highWaterMark: 0 })
      const headers = { ...own, 'content-length': String(text.length) }
      const request = new Request(`https://${HOST}/`, { method: 'PUT', headers, body, duplex: 'half' } as RequestInit)
      return saveRoute(request, { params: Promise.resolve({ id: attemptId }) })
    }
    const late = await read(await send(56))
    expect(late.body.data).toMatchObject({ state: 'ENDED', by: 'TIME', lost: 1 })
    expect(await answersOf(attemptId)).toEqual({})
    vi.setSystemTime(Date.now() - 56 * MINUTE)
    expect((await read(await send(1))).body.data.state).toBe('RUNNING')
  })

  it('refuses request 121 of a minute, over all three routes, for this student only (5.8)', async () => {
    const x = await exam()
    const attemptId = await started(x)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Math.ceil(Date.now() / MINUTE) * MINUTE)
    await logIn(x.a)
    const ask = (n: number) => (n % 3 === 0 ? send('start', x.midterm) : n % 3 === 1 ? send('open', 'x') : send('save', attemptId))
    for (let n = 1; n <= 120; n++) expect((await read(await ask(n))).body.error).not.toBe('auth.busy')
    for (const name of names) await expectOnly(BUSY, name, name === 'start' ? x.midterm : attemptId)
    await logIn(x.b)
    expect((await read(await send('start', x.midterm))).body.success).toBe(true)
    await logIn(x.a)
    vi.setSystemTime(Date.now() + MINUTE)
    expect((await read(await send('open', attemptId))).body.success).toBe(true)
  })

  it('an unexpected error tells the page to try again, and the log has no values', async () => {
    const x = await exam()
    const attemptId = await started(x)
    await logIn(x.a)
    const output = captureOutput()
    const question = await firstQuestion(attemptId)
    vi.spyOn(db, '$transaction').mockRejectedValueOnce(new Error(`broken ${question}`))
    expect(await read(await send('save', attemptId, { ...ROUTES.save.body, choices: [[question, 1, 1, 1]] }))).toEqual(BUSY)
    vi.restoreAllMocks()
    expect(output.join()).toContain('A request of an exam attempt failed')
    expect(output.join()).not.toContain(question)
  })
})

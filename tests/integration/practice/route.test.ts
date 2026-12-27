import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPracticeAction } from '@/app/actions/practice-exams'
import { POST } from '@/app/api/practice-exams/[id]/answers/route'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { codes } from '../academics/world'
import { newQuestion, putIn, school } from '../exams/world'
import { startBuiltServer } from '../setup/built-server'
import { logIn } from '../setup/log-in'
import { captureOutput } from '../setup/no-secrets'
import { answersRequest, bank, banks, everythingOf, HOUR, made, pageOf } from './world'

// The route and the action use the real clock
type Banks = Awaited<ReturnType<typeof banks>>
let s: Banks
let other: Banks
let id: string
let foreign: string
beforeAll(async () => {
  s = await banks(4, 6)
  other = await banks(1, 5)
  id = await made(s.student, s.subjects[0], new Date())
  foreign = await made(other.student, other.subjects[0], new Date())
})
beforeEach(clearCookies)

const send = async (content: unknown, { to = id, headers = {} as Record<string, string | null> } = {}) =>
  POST(answersRequest(to, content, headers), { params: Promise.resolve({ id: to }) })
const read = async (response: Response) => ({ status: response.status, body: await response.json() })
const FORBIDDEN = { status: 403, body: { success: false, error: 'auth.actionForbidden' } }
const STALE = { status: 200, body: { success: false, error: 'academics.staleData' } }
const one = { answers: [[1, 1]], submit: false }

/** Sends it, and shows that it changed nothing */
async function refused(expected: object, content: unknown = one, options: Parameters<typeof send>[1] = {}) {
  const before = [await everythingOf(s.student), await everythingOf(other.student)]
  expect(await read(await send(content, options))).toEqual(expected)
  expect([await everythingOf(s.student), await everythingOf(other.student)]).toEqual(before)
}

describe('the answers route', () => {
  it('refuses another origin before it looks at the login', async () => {
    for (const who of [null, s.student]) {
      if (who) await logIn(who)
      for (const origin of ['https://evil.example', null, 'null']) await refused(FORBIDDEN, one, { headers: { origin } })
    }
  })

  it('has one answer for a foreign, an unknown and a broken ID (7.3)', async () => {
    await logIn(s.student)
    for (const to of [foreign, randomUUID(), 'x', `${id}' OR true`]) await refused(FORBIDDEN, one, { to })
    for (const to of [foreign, randomUUID(), 'x']) await refused(FORBIDDEN, { answers: [], submit: true }, { to })
  })

  it.each<[string, unknown]>([
    ['the same place twice', { answers: [[1, 1], [1, 2]], submit: false }],
    ['place 0', { answers: [[0, 1]], submit: false }],
    ['place 31', { answers: [[31, 1]], submit: false }],
    ['option 5', { answers: [[1, 5]], submit: false }],
    ['option 1.5', { answers: [[1, 1.5]], submit: false }],
    ['an option as a text', { answers: [[1, '1']], submit: false }],
    ['three values in an answer', { answers: [[1, 1, 1]], submit: false }],
    ['no submit', { answers: [[1, 1]] }],
    ['an extra field', { ...one, studentId: '00000000-0000-4000-8000-000000000000' }],
    ['a claimed time', { ...one, now: '2020-01-01' }],
    ['broken JSON', '{"answers":'],
    ['null', 'null'],
  ])('refuses %s', async (_name, content) => {
    await logIn(s.student)
    await refused(STALE, content)
  })

  it('refuses another content type, and a place that this practice exam does not have', async () => {
    await logIn(s.student)
    await refused(STALE, one, { headers: { 'content-type': 'text/plain' } })
    await refused(FORBIDDEN, { answers: [[1, 1], [6, 1]], submit: true })
  })

  it('saves and submits, and the answer has only the state and is never kept', async () => {
    await logIn(s.student)
    const practice = await made(s.student, s.subjects[1], new Date())
    const response = await send({ answers: [[1, 4], [5, 2]], submit: false }, { to: practice })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await read(response)).toEqual({ status: 200, body: { success: true, data: { state: 'OPEN' } } })
    expect(await pageOf(s.student, practice, new Date())).toMatchObject({ questions: [{ chosen: 4 }, {}, {}, {}, { chosen: 2 }] })
    for (let i = 0; i < 2; i++) {
      expect(await read(await send({ answers: [[1, 1]], submit: true }, { to: practice })))
        .toEqual({ status: 200, body: { success: true, data: { state: 'SUBMITTED' } } })
    }
    expect((await read(await send(one, { to: practice }))).body).toEqual(STALE.body)
  })

  it('has no content after an unexpected error, and the log has no answer', async () => {
    await logIn(s.student)
    const output = captureOutput()
    const broken = vi.spyOn(db, '$transaction').mockRejectedValueOnce(new Error(`broken ${id}`))
    const response = await send(one)
    broken.mockRestore()
    vi.restoreAllMocks()
    expect([response.status, await response.text()]).toEqual([500, ''])
    expect(output.join()).toContain('Saving a practice exam failed')
    expect(output.join()).not.toContain(id)
  })
})

describe('createPracticeAction', () => {
  const create = (changes: object = {}) =>
    createPracticeAction({ id: randomUUID(), subjectId: s.subjects[2], count: '5', ends: null, ...changes })
  const countInvalid = { success: false, error: 'practice.countInvalid', field: 'count' }

  it.each(['4', '31', '', ' ', '5.5', '٥٫٥', '-5', '+5', '1e1', 'خمسة', '5 5', '010', '500'])('refuses the number "%s" (1.4)', async (count) => {
    await logIn(s.student)
    const before = await everythingOf(s.student)
    expect(await create({ count })).toEqual(countInvalid)
    expect(await everythingOf(s.student)).toEqual(before)
  })

  it('takes a number in Arabic digits, asks, and creates after the confirmation', async () => {
    await logIn(s.student)
    const first = await create({ count: ' ٥ ' })
    if (!first.success || !('id' in first.data)) throw new Error(codes(first))
    expect(await create({ count: '۶' })).toEqual({ success: true, data: { ask: 'UNFINISHED', unfinishedId: first.data.id } })
    expect(await create({ count: '30' })).toEqual({ success: true, data: { ask: 'FEWER', count: 6 } })
    expect(await create({ count: '6', ends: first.data.id })).toEqual({ success: true, data: { id: expect.any(String) } })
  })

  it('refuses input that the form never sends', async () => {
    await logIn(s.student)
    for (const extra of [{ studentId: other.student }, { id: 'x' }, { subjectId: 'x' }, { count: 5 }, { ends: 'x' }, { ends: undefined }, { limit: 1000 }]) {
      expect(codes(await create(extra))).toBe('academics.staleData')
    }
    expect(codes(await createPracticeAction(null))).toBe('academics.staleData')
    expect(codes(await create({ subjectId: other.subjects[0] }))).toBe('auth.actionForbidden')
  })

  it('uses the limit of the server (1.8)', async () => {
    await logIn(s.student)
    vi.stubEnv('PRACTICE_EXAMS_PER_DAY', '1')
    const outcome = await create({ subjectId: s.subjects[3] })
    vi.unstubAllEnvs()
    expect(outcome).toMatchObject({ error: 'practice.dayLimit', params: { count: '1' } })
  })
})

it('an open exam closes the route and the action at once (2.5, 2.8)', async () => {
  const x = await school(1)
  await bank(x, 5)
  const practice = await made(x.students[0], x.subjectId, new Date())
  await putIn(x.midterm, await newQuestion(x))
  await db.exam.update({
    where: { id: x.midterm },
    data: { startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + HOUR), durationMinutes: 60, publishedAt: new Date(Date.now() - HOUR) },
  })
  await logIn(x.students[0])
  const before = await everythingOf(x.students[0])
  const text = { success: false, error: 'practice.openExam', params: { exam: 'امتحان نصفي' } }
  for (const submit of [false, true]) expect((await read(await send({ answers: [[1, 1]], submit }, { to: practice }))).body).toMatchObject(text)
  expect(await createPracticeAction({ id: randomUUID(), subjectId: x.subjectId, count: '5', ends: practice })).toMatchObject(text)
  expect(await everythingOf(x.students[0])).toEqual(before)
})

describe('the built site', () => {
  let server: Awaited<ReturnType<typeof startBuiltServer>>
  beforeAll(async () => {
    server = await startBuiltServer()
  }, 30_000)
  afterAll(() => server?.stop())

  it('saves one answer over HTTP, and sends a visitor to the login page', async () => {
    const { token } = await db.$transaction((tx) => createSession(tx, s.student, null, false))
    const practice = await made(s.student, s.subjects[3], new Date())
    const post = (headers: Record<string, string>) => fetch(`${server.url}/api/practice-exams/${practice}/answers`, {
      method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ answers: [[3, 2]], submit: false }),
    })
    const cookie = `session=${token}`
    expect((await post({ cookie, origin: 'https://evil.example' })).status).toBe(403)
    const visitor = await post({ origin: server.url })
    expect([visitor.status, visitor.headers.get('location')]).toEqual([307, expect.stringMatching(/\/login$/)])
    const response = await post({ cookie, origin: server.url })
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(await read(response)).toEqual({ status: 200, body: { success: true, data: { state: 'OPEN' } } })
    expect(await pageOf(s.student, practice, new Date())).toMatchObject({ questions: [{}, {}, { chosen: 2 }, {}, {}] })
    expect(server.output()).not.toContain(practice)
  })
})

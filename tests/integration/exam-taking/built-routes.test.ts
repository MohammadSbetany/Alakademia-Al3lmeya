import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { published, publish, school } from '../exams/world'
import { startBuiltServer } from '../setup/built-server'
import { answersOf } from './world'

// The three routes in the production build, as a browser reaches them. It needs `npm run build`

let server: Awaited<ReturnType<typeof startBuiltServer>>
beforeAll(async () => {
  server = await startBuiltServer()
}, 30_000)
afterAll(() => server?.stop())

const NO_STORE = 'private, no-store' // The proxy of the site sets it on every answer

async function exam() {
  const s = await school(2)
  await published(s, 2)
  await publish(s.midterm, { startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 3_600_000) })
  const cookies = await Promise.all(s.students.map(async (id) => {
    const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
    return `session=${token}`
  }))
  return { examId: s.midterm, cookies }
}

const send = (method: string, path: string, body: unknown, cookie = '', origin = server.url) =>
  fetch(server.url + path, {
    method, redirect: 'manual', body: JSON.stringify(body), headers: { 'content-type': 'application/json', cookie, origin },
  })

it('start, open, save and submit, and every answer is no-store', async () => {
  const { examId, cookies: [a, b] } = await exam()
  const ask = async (cookie: string, ...request: [method: string, path: string, body: unknown]) => {
    const response = await send(...request, cookie)
    expect([response.status, response.headers.get('cache-control')]).toEqual([200, NO_STORE])
    return response.json()
  }
  const { data: { attemptId } } = await ask(a, 'POST', `/api/exams/${examId}/attempt`, { intro: [] })
  const { data: { page, tag, questions } } = await ask(a, 'POST', `/api/attempts/${attemptId}/page`, {})
  const path = `/api/attempts/${attemptId}/answers`
  const choices = [[questions[1].id, 2, page, 1]]
  expect((await ask(b, 'PUT', path, { page, tag, choices, submit: true })).error).toBe('auth.forbidden')
  expect((await ask(b, 'PUT', `/api/attempts/${randomUUID()}/answers`, { page, tag, choices, submit: true })).error).toBe('auth.forbidden')
  expect((await ask(a, 'PUT', path, { page, tag, choices, submit: true })).data).toMatchObject({ state: 'ENDED', by: 'SUBMITTED' })
  expect(await answersOf(attemptId)).toEqual({ [questions[1].id]: 2 })
})

it('a foreign origin and a visitor get nothing', async () => {
  const { examId, cookies: [a] } = await exam()
  const path = `/api/exams/${examId}/attempt`
  const foreign = await send('POST', path, { intro: [] }, a, 'https://evil.example')
  expect([foreign.status, foreign.headers.get('cache-control')]).toEqual([403, NO_STORE])
  const visitor = await send('POST', path, { intro: [] })
  expect([visitor.status, visitor.headers.get('location')]).toEqual([307, '/login'])
  expect((await send('GET', path, undefined, a)).status).toBe(405)
  expect(await db.examAttempt.count({ where: { examId } })).toBe(0)
})

it('the limit counts over the three routes, which are built as separate files (5.8)', async () => {
  const { examId, cookies: [a] } = await exam()
  // Two minutes of requests, so the edge of a minute does not matter
  const wanted = Array.from({ length: 245 }, (_, n) =>
    n % 2 ? () => send('POST', `/api/exams/${examId}/attempt`, {}, a) : () => send('POST', '/api/attempts/x/page', {}, a))
  const errors: string[] = []
  for (const ask of wanted) errors.push((await (await ask()).json()).error)
  expect(errors.filter((error) => error === 'auth.busy').length).toBeGreaterThanOrEqual(1)
})

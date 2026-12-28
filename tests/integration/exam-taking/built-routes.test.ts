import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { connect } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { published, publish, school } from '../exams/world'
import { startBuiltServer } from '../setup/built-server'
import { ownerDb } from '../setup/owner-db'
import { answersOf, newIntro } from './world'

// The three routes in the production build, as a browser reaches them. It needs `npm run build`

let server: Awaited<ReturnType<typeof startBuiltServer>>
beforeAll(async () => {
  server = await startBuiltServer()
}, 30_000)
afterAll(() => server?.stop())

const NO_STORE = 'private, no-store' // The proxy of the site sets it on every answer

async function exam(minutes = 60) {
  const s = await school(2)
  await published(s, 2)
  await publish(s.midterm, { startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + minutes * 60_000) })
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

/** Sends the parts with a pause between them, as nobody can do it with fetch() */
function sendSlowly(cookie: string, path: string, body: string, cut: number, pause: number): Promise<string> {
  const { host, hostname, port } = new URL(server.url)
  const head = [
    `PUT ${path} HTTP/1.1`, `Host: ${host}`, `Origin: ${server.url}`, `Cookie: ${cookie}`, 'Connection: close',
    'Content-Type: application/json', `Content-Length: ${body.length}`, '', '',
  ].join('\r\n')
  return new Promise((resolve, reject) => {
    let response = ''
    const socket = connect(Number(port), hostname)
    socket.on('data', (data) => (response += data)).on('end', () => resolve(response)).on('error', reject)
    socket.write(head + body.slice(0, cut))
    void sleep(pause).then(() => socket.write(body.slice(cut)))
  })
}

it('a request that begins before the deadline and ends after it is late (3.2)', async () => {
  const { examId, cookies: [a] } = await exam()
  const { data: { attemptId } } = await (await send('POST', `/api/exams/${examId}/attempt`, { intro: [] }, a)).json()
  const { data: { page, tag, questions } } = await (await send('POST', `/api/attempts/${attemptId}/page`, {}, a)).json()
  // The space makes the JSON complete before the body is
  const body = (submit: boolean) => `${JSON.stringify({ page, tag, submit, choices: [[questions[0].id, 1, page, 1]] })} `
  const path = `/api/attempts/${attemptId}/answers`
  // Only now, so that a slow computer cannot use up the time before the requests begin
  const endsAt = new Date(Date.now() + 2000)
  await ownerDb.examAttempt.update({ where: { id: attemptId }, data: { endsAt } })
  const left = endsAt.getTime() - Date.now()
  expect(left).toBeGreaterThan(500) // The requests below begin in time
  const responses = await Promise.all([
    sendSlowly(a, path, body(false), body(false).length - 1, left + 300), sendSlowly(a, path, body(true), 5, left + 300),
  ])
  for (const response of responses) expect(response).toMatch(/"state":"ENDED","by":"TIME",.*"lost":1/)
  expect(await answersOf(attemptId)).toEqual({})
}, 15_000)

it('real errors of the database leave no text, choice or ID in the log (13.7)', async () => {
  const { examId, cookies: [a] } = await exam()
  const intro = [{ id: await newIntro(examId, 1), text: 'نص سري', boxes: [] }]
  const start = () => send('POST', `/api/exams/${examId}/attempt`, { intro }, a)
  const failing = async (table: string, request: () => Promise<Response>) => {
    // The message of such an error has the whole row
    await ownerDb.$executeRawUnsafe(`ALTER TABLE ${table} ADD CONSTRAINT broken CHECK (false) NOT VALID`)
    expect(await (await request()).json()).toEqual({ success: false, error: 'auth.busy' })
    await ownerDb.$executeRawUnsafe(`ALTER TABLE ${table} DROP CONSTRAINT broken`)
  }
  await failing('exam_intro_answers', start)
  const { data: { attemptId } } = await (await start()).json()
  const { data: { page, tag, questions } } = await (await send('POST', `/api/attempts/${attemptId}/page`, {}, a)).json()
  const choices = [[questions[0].id, 2, page, 1]]
  await failing('exam_answers', () => send('PUT', `/api/attempts/${attemptId}/answers`, { page, tag, choices, submit: false }, a))
  expect(server.output().match(/A request of an exam attempt failed/g)).toHaveLength(2)
  for (const secret of ['نص سري', questions[0].id, questions[0].text, attemptId, a]) expect(server.output()).not.toContain(secret)
})

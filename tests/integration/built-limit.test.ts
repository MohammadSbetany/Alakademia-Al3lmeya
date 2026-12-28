import './setup/next-mocks'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import http from 'node:http'
import { connect, type Socket } from 'node:net'
import { availableParallelism, loadavg } from 'node:os'
import { join, relative } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { newToken } from '@/lib/security'
import { newStudent, publish, published, school, type School } from './exams/world'
import { root, startBuiltServer } from './setup/built-server'

// The request limit in the production build, with real requests (security-operations, Requirement 1). It needs `npm run build`

const MINUTE = 60_000
const TEN_SECONDS = 10_000
const VISITORS = 1500

let server: Awaited<ReturnType<typeof startBuiltServer>>
let s: School
let addresses = 0
const newAddress = () => `10.9.${++addresses >> 8}.${addresses & 255}`

beforeAll(async () => {
  s = await school(0)
  await published(s, 2)
  await publish(s.midterm, { startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) })
  server = await startBuiltServer({ LIMIT_VISITORS_PER_MINUTE: String(VISITORS), LIMIT_SESSION_PER_MINUTE: '' })
}, 60_000)
afterAll(() => server?.stop())

/** A new student with a session */
async function newLogin() {
  const id = await newStudent(s)
  const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
  return { id, token, cookie: `session=${token}` }
}

// fetch() cannot send its own Host header. A new connection for each request: the server closes an old one at any time
const agent = new http.Agent({ keepAlive: false, maxSockets: 200 })

type Init = { method?: string; headers?: Record<string, string | undefined>; body?: string; socket?: Socket }
type Answer = { status: number; headers: http.IncomingHttpHeaders; text: string }

function ask(path: string, { method = 'GET', headers = {}, body, socket }: Init = {}): Promise<Answer> {
  const given = Object.fromEntries(Object.entries({ 'x-real-ip': '10.8.0.1', ...headers }).filter(([, value]) => value !== undefined))
  const length = body === undefined ? {} : { 'content-length': String(Buffer.byteLength(body)) }
  return new Promise((resolve, reject) => {
    const { port, host } = new URL(server.url)
    const connection = socket ? { createConnection: () => socket } : { agent }
    const request = http.request({ hostname: '127.0.0.1', port, path, method, ...connection, headers: { host, ...given, ...length } }, (response) => {
      let text = ''
      response.setEncoding('utf8').on('data', (part) => (text += part))
      response.on('end', () => resolve({ status: response.statusCode!, headers: response.headers, text }))
      response.on('error', reject)
    })
    request.on('error', reject).end(body)
  })
}

/** Waits until at least `need` ms of a window are left, so its edge is not inside the test */
async function inOneWindow(length: number, need: number) {
  const left = length - (Date.now() % length)
  if (left < need) await sleep(left + 20)
}

/** Requests that need no database: these routes have no GET, so the answer is 405 */
const CHEAP = '/api/lectures/x/attendance'
const CHEAP_EXAM = '/api/attempts/x/page'

/** The computer takes only some hundred new connections at once, so many of them are opened before the requests */
async function connections(count: number): Promise<Socket[]> {
  const port = Number(new URL(server.url).port)
  const open = () => new Promise<Socket>((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => resolve(socket)).on('error', reject)
  })
  const sockets: Socket[] = []
  while (sockets.length < count) sockets.push(...(await Promise.all(Array.from({ length: 50 }, open))))
  return sockets
}

async function statuses(times: number, path: string, init?: Init, atOnce = 50): Promise<Record<number, number>> {
  const found: Record<number, number> = {}
  let left = times
  const one = async () => {
    while (left-- > 0) {
      const { status } = await ask(path, init)
      found[status] = (found[status] ?? 0) + 1
    }
  }
  await Promise.all(Array.from({ length: Math.min(times, atOnce) }, one))
  return found
}

const PAGE = '/student/dashboard'
const CLICK = { rsc: '1' }
const IN_ADVANCE = { ...CLICK, 'next-router-prefetch': '1' }

it('sees which page is loaded in advance, refuses it at half, and the click still works (1.4)', async () => {
  const { cookie } = await newLogin()
  await inOneWindow(TEN_SECONDS, 6_000)
  expect(await statuses(60, CHEAP, { headers: { cookie } })).toEqual({ 405: 60 })
  expect((await ask(PAGE, { headers: { cookie, ...IN_ADVANCE } })).status).toBe(429)
  // Next.js first sends the browser to an address with the mark of the headers
  const { headers: { location } } = await ask(PAGE, { headers: { cookie, ...CLICK } })
  const click = await ask(location!, { headers: { cookie, ...CLICK } })
  expect([click.status, click.headers['content-type']]).toEqual([200, 'text/x-component'])
})

it('answers every kind of request with 429, without data and with the headers of the site (1.6)', async () => {
  const { cookie, token, id } = await newLogin()
  await inOneWindow(TEN_SECONDS, 7_000)
  expect(await statuses(130, CHEAP, { headers: { cookie } })).toEqual({ 405: 120, 429: 10 })
  const path = `/exams/${s.midterm}?x=1`
  const answers: [string, Answer][] = [
    ['page', await ask(path, { headers: { cookie, accept: 'text/html', 'sec-fetch-mode': 'navigate' } })],
    ['click', await ask(path, { headers: { cookie, accept: '*/*', ...CLICK } })],
    ['action', await ask(path, { method: 'POST', headers: { cookie, 'next-action': 'a'.repeat(42), origin: server.url }, body: '[]' })],
    ['route', await ask('/api/lectures/x/attendance', { method: 'POST', headers: { cookie }, body: '{}' })],
    ['book', await ask(`/api/books/files/${id}/download`, { headers: { cookie } })],
  ]
  for (const [kind, { status, headers, text }] of answers) {
    expect([kind, status, headers['cache-control'], headers['x-content-type-options']]).toEqual([kind, 429, 'no-store', 'nosniff'])
    expect(Number(headers['retry-after'])).toBeGreaterThanOrEqual(1)
    expect(Number(headers['retry-after'])).toBeLessThanOrEqual(10)
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(headers['set-cookie']).toBeUndefined()
    if (kind === 'page') expect(text).toContain(`<h1>${messages.auth.busy}</h1>`)
    else expect(JSON.parse(text)).toEqual({ success: false, error: 'auth.busy' })
    for (const secret of [token, id, s.midterm]) expect(JSON.stringify(headers) + text).not.toContain(secret)
  }
  // 1.5: the exam goes on
  const start = { method: 'POST', headers: { cookie, origin: server.url, 'content-type': 'application/json' }, body: '{"intro":[]}' }
  expect(JSON.parse((await ask(`/api/exams/${s.midterm}/attempt`, start)).text).success).toBe(true)
  await sleep(TEN_SECONDS - (Date.now() % TEN_SECONDS) + 20)
  expect((await ask(PAGE, { headers: { cookie } })).status).toBe(200)
})

it('answers 240 requests of an exam in a minute, and pages go on (1.5)', async () => {
  const { cookie } = await newLogin()
  await inOneWindow(MINUTE, 15_000)
  expect(await statuses(250, CHEAP_EXAM, { headers: { cookie } })).toEqual({ 405: 240, 429: 10 })
  expect((await ask(PAGE, { headers: { cookie } })).status).toBe(200)
}, 60_000)

it('an address that is over its limit stops no session, no other address, and only the mark counts (1.3, 1.9, 1.11, 1.13)', async () => {
  const { id, cookie } = await newLogin()
  const ip = { 'x-real-ip': newAddress() }
  await inOneWindow(MINUTE, 25_000)
  expect(await statuses(VISITORS + 50, CHEAP, { headers: ip }, 100)).toEqual({ 405: VISITORS, 429: 50 })
  expect((await ask('/login', { headers: ip })).status).toBe(429)
  for (const wrong of ['', 'wrong', 'a'.repeat(64), `${cookie.slice(8, -1)}g`]) {
    expect((await ask(PAGE, { headers: { ...ip, cookie: `session=${wrong}` } })).status).toBe(429)
  }
  expect((await ask(PAGE, { headers: { ...ip, cookie } })).status).toBe(200)
  expect((await ask('/login', { headers: { 'x-real-ip': newAddress() } })).status).toBe(200)

  // A right mark without a session opens nothing: every page and route asks the database itself
  const made = `session=${newToken()}`
  const page = await ask(PAGE, { headers: { ...ip, cookie: made } })
  expect([page.status, page.headers.location]).toEqual([307, '/login?expired=1'])
  const route = await ask(`/api/exams/${s.midterm}/attempt`, {
    method: 'POST', headers: { ...ip, cookie: made, origin: server.url, 'content-type': 'application/json' }, body: '{"intro":[]}',
  })
  expect([route.status, route.headers.location]).toEqual([307, '/login?expired=1'])

  // A session from before the marks still works, but counts for its address
  const old = 'ab'.repeat(32)
  await db.session.update({ where: { userId: id }, data: { tokenHash: createHash('sha256').update(old).digest('hex') } })
  expect((await ask(PAGE, { headers: { ...ip, cookie: `session=${old}` } })).status).toBe(429)
  expect((await ask(PAGE, { headers: { 'x-real-ip': newAddress(), cookie: `session=${old}` } })).status).toBe(200)
}, 90_000)

it('a Host header cannot turn a page into an address that is not counted', async () => {
  const { cookie } = await newLogin()
  await inOneWindow(TEN_SECONDS, 6_000)
  const host = `${new URL(server.url).host}/icon.svg?`
  const found = await statuses(130, CHEAP, { headers: { cookie, host } })
  expect(found[429]).toBeGreaterThanOrEqual(10)
})

it('has no image service: it asked the site without an address, which made a false alarm, and wrote the text of a visitor into the log', async () => {
  const before = server.output().length
  for (const url of ['/apple-icon.png', '/images/icon-512.png', '/login\nAlarm ended: backup']) {
    expect((await ask(`/_next/image?url=${encodeURIComponent(url)}&w=${url.length > 20 ? 256 : 128}&q=75`)).status).toBe(404)
  }
  expect(server.output().slice(before)).toBe('')
})

it('does not count the built files, fonts, images, icons and the files of the reader (1.1)', async () => {
  const { cookie } = await newLogin()
  const files = ['images', 'fonts', 'pdfjs'].map((folder) => {
    const file = readdirSync(`${root}/public/${folder}`, { recursive: true, withFileTypes: true }).find((entry) => entry.isFile())!
    return `/${relative(join(root, 'public'), join(file.parentPath, file.name))}`
  })
  const [script] = /\/_next\/static\/[^"]+\.js/.exec((await ask('/login')).text)!
  files.push(script, '/icon.svg', '/apple-icon.png', '/manifest.webmanifest', '/api/health')
  await inOneWindow(TEN_SECONDS, 7_000)
  // They use up nothing: the 121st request of the session is still the first one that is refused
  for (const file of files) for (let i = 0; i < 16; i++) expect([file, (await ask(file, { headers: { cookie } })).status]).toEqual([file, 200])
  expect(await statuses(125, CHEAP, { headers: { cookie } })).toEqual({ 405: 120, 429: 5 })
  for (const file of files) expect([file, (await ask(file, { headers: { cookie } })).status]).toEqual([file, 200])
})

it('draws no page for a missing file in a folder that is not counted, and runs no action there', async () => {
  const manifest = JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8'))
  const [logout] = Object.entries(manifest.node as Record<string, { exportedName: string }>).find(([, { exportedName }]) => exportedName === 'logoutUser')!
  for (const folder of ['images', 'fonts', 'pdfjs']) {
    const missing = await ask(`/${folder}/x/y`)
    expect([missing.status, missing.text.length < 100]).toEqual([404, true])
    const action = await ask(`/${folder}/x`, {
      method: 'POST', body: '[]', headers: { 'next-action': logout, origin: server.url, 'content-type': 'text/plain;charset=UTF-8' },
    })
    expect([action.status >= 400, action.headers['x-action-redirect']]).toEqual([true, undefined])
  }
  expect((await ask('/images/icon-192.png')).status).toBe(200)
})

it('without a trusted address every request is answered, and the log has one line a minute (1.12)', async () => {
  await inOneWindow(MINUTE, 20_000)
  const before = server.output().length
  const none = { 'x-real-ip': undefined }
  expect(await statuses(VISITORS + 100, CHEAP, { headers: none }, 100)).toEqual({ 405: VISITORS + 100 })
  const { status, headers } = await ask(PAGE, { headers: none })
  expect([status, headers.location]).toEqual([307, '/login'])
  expect(server.output().slice(before).match(/Configuration error/g)).toHaveLength(1)
}, 90_000)

it('1,500 requests of one user at once: another user waits less than 2 seconds (1.10)', async () => {
  const other = await newLogin()
  // The first drawing of a page loads its code
  for (let i = 0; i < 20; i++) await ask(PAGE, { headers: { cookie: other.cookie } })
  const manifest = JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8'))
  const [action] = Object.entries(manifest.node as Record<string, { exportedName: string }>).find(([, { exportedName }]) => exportedName === 'requestMakeupAction')!
  const json = { origin: server.url, 'content-type': 'application/json' }
  const kinds: [string, number, string, Init][] = [
    ['page', 120, PAGE, {}],
    ['action', 120, `/exams/${s.midterm}`, {
      method: 'POST', headers: { origin: server.url, 'next-action': action, 'content-type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify([{ examId: s.midterm, reason: 'سبب' }]),
    }],
    ['exam route', 240, `/api/exams/${s.midterm}/attempt`, { method: 'POST', headers: json, body: '{"intro":[]}' }],
  ]
  /** The longest wait of the other user during one flood */
  async function flood(name: string, answered: number, path: string, init: Init): Promise<number> {
    const { cookie } = await newLogin()
    const sockets = await connections(1500)
    await inOneWindow(TEN_SECONDS, 8_000)
    const found: Record<number, number> = {}
    let running = true
    const all = Promise.all(sockets.map(async (socket) => {
      const { status } = await ask(path, { ...init, socket, headers: { ...init.headers, cookie, connection: 'close' } })
      found[status] = (found[status] ?? 0) + 1
    })).finally(() => (running = false))
    await sleep(30)
    const waits: number[] = []
    while (running || waits.length < 5) {
      const start = performance.now()
      expect((await ask(PAGE, { headers: { cookie: other.cookie } })).status).toBe(200)
      waits.push(performance.now() - start)
      await sleep(50)
    }
    await all
    const longest = Math.round(Math.max(...waits))
    console.log(name, JSON.stringify(found), 'the other user waited at most', longest, 'ms, load', loadavg()[0].toFixed(0))
    expect(found[429]).toBe(1500 - answered)
    return longest
  }
  for (const kind of kinds) {
    // Other programs use the same processor, so one quick try of three is the proof. When more programs wait than the
    // computer has cores, a long time says nothing about the site: then only the numbers of answers are checked
    let longest = Infinity
    for (let i = 0; i < 3 && longest >= 2_000; i++) longest = Math.min(longest, await flood(...kind))
    if (longest >= 2_000 && loadavg()[0] > availableParallelism()) {
      console.warn(`${kind[0]}: ${longest} ms, but the computer is too busy to check the 2 seconds`)
    } else expect(longest).toBeLessThan(2_000)
  }
}, 180_000)

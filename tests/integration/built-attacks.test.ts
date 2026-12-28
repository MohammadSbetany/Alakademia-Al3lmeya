import './setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { newAttempt, newMakeup, newRequest, newStudent, publish, published, school, type School } from './exams/world'
import { fetchMany, root, startBuiltServer } from './setup/built-server'

let server: Awaited<ReturnType<typeof startBuiltServer>>
let s: School, other: School
const cookies: Record<string, string> = {}
const from = (minutes: number) => new Date(Date.now() + minutes * 60_000)
const name = (id: string, fullName: string) => db.user.update({ where: { id }, data: { fullName } })

beforeAll(async () => {
  s = await school(3)
  other = await school(1)
  await published(s, 3)
  await publish(s.midterm, { startsAt: from(-30), endsAt: from(60) })
  await newAttempt(s.midterm, s.students[1], { startedAt: from(-20), endsAt: from(40), pageNumber: 1 })
  await name(s.students[0], 'أحمد الأول')
  await name(s.students[1], 'سعاد الثانية')
  await name(s.students[2], 'علي % الثالث')
  await name(other.students[0], 'زبيدة الغريبة')
  const gone = await newStudent(s, '2026-10-01')
  await name(gone, 'غادة المغادرة')
  for (const [who, id] of Object.entries({ admin: s.admin, teacher: s.teacher, stranger: other.teacher, student: s.students[0] })) {
    const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
    cookies[who] = `session=${token}`
  }
  server = await startBuiltServer({}, { port: 3241 })
}, 90_000)
afterAll(() => server?.stop())

type Action = { exportedName: string; filename: string }
const { node } = JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8')) as { node: Record<string, Action> }
const actionId = (wanted: string) => Object.entries(node).find(([, action]) => action.exportedName === wanted)![0]

function sendForm(action: string, fields: Record<string, string>, who: string, path: string) {
  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) body.append(`_1_${key}`, value)
  body.append('0', '["$K1"]')
  return fetch(server.url + path, {
    method: 'POST', body, redirect: 'manual',
    headers: { cookie: cookies[who], origin: server.url, 'next-action': actionId(action), accept: 'text/x-component' },
  })
}


/** As a new page, or as the data that a link of the site asks for */
async function get(path: string, cookie = '', rsc = false) {
  const ask = (address: string) => fetch(server.url + address, { headers: { cookie, ...(rsc && { rsc: '1' }) }, redirect: 'manual' })
  let response = await ask(path)
  const location = response.headers.get('location')
  if (rsc && location?.startsWith(`${path}?_rsc`)) response = await ask(location) // Next.js wants a hash in the address
  return { status: response.status, location: response.headers.get('location'), body: await response.text() }
}
const NAMES = ['أحمد الأول', 'سعاد الثانية', 'علي % الثالث', 'زبيدة الغريبة', 'غادة المغادرة']
const namesIn = (body: string) => NAMES.filter((fullName) => body.includes(fullName))

it('one search with a very long text does not stop the site for the others', async () => {
  const attacks = [`a${'\u200c'.repeat(100_000)}b`, `ا${'\u0651\u064E'.repeat(50_000)}`]
  for (const search of ['سعاد', ...attacks]) {
    const slow = sendForm('searchOfferingStudentsAction', { offeringId: s.offeringId, search }, 'teacher', `/teacher/offerings/${s.offeringId}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
    const start = performance.now()
    expect((await fetch(`${server.url}/api/health`)).status).toBe(200)
    // It was 7 to 9 seconds. The first one is only there because the page is slow the first time
    if (search !== 'سعاد') expect(performance.now() - start).toBeLessThan(4_000)
    expect((await slow).headers.get('set-cookie')).toContain('offering-search=')
  }
}, 60_000)

it('a teacher finds only the own students, also with a cookie made by hand', async () => {
  const [{ phoneNumber, idNumberLast4 }] = await db.user.findMany({ where: { id: s.students[0] } })
  const cases: [string, string[]][] = [
    ['', NAMES.slice(0, 3)], ['احمد', [NAMES[0]]], ['أحمد\0', [NAMES[0]]], ['%', [NAMES[2]]], ['％', [NAMES[2]]],
    ...['_', '\\', '\\%', '%%', 'أ_مد', '\ud800', "' OR 1=1 --", 'أ'.repeat(3_000), phoneNumber, idNumberLast4, NAMES[3], NAMES[4]]
      .map((text): [string, string[]] => [text, []]),
  ]
  for (const [text, found] of cases) {
    for (const [cookie, id, path] of [
      ['offering-search', s.offeringId, `/teacher/offerings/${s.offeringId}`], ['teacher-attempt-search', s.midterm, `/teacher/exams/${s.midterm}`],
    ]) {
      const { status, body } = await get(path, `${cookies.teacher}; ${cookie}=${Buffer.from(`${id} ${text}`).toString('base64url')}`)
      // The search field shows the text again
      expect([text, status, namesIn(body).filter((fullName) => fullName !== text)]).toEqual([text, 200, found])
    }
  }
}, 60_000)

it('no page of a teacher or student has the numbers of anybody, or the name of a person of another class', async () => {
  const people = await db.user.findMany()
  const numbers = people.flatMap((user) => [user.phoneNumber, user.idNumberHmac, `****${user.idNumberLast4}`])
  const ofTeacher = [
    '/teacher/dashboard', '/teacher/offerings', '/teacher/exams', '/teacher/lectures', '/teacher/question-bank', '/books',
    ...['', '/recitations', '/activities', `/students/${s.students[1]}/attendance`, `/students/${s.students[1]}/recitation`]
      .map((page) => `/teacher/offerings/${s.offeringId}${page}`),
    ...['', '/preview', `/students/${s.students[1]}`].map((page) => `/teacher/exams/${s.midterm}${page}`),
    `/teacher/question-bank/${s.subjectId}`,
  ]
  const ofStudent = [
    ...['dashboard', 'exams', 'grades', 'attendance', 'classes', `classes/${s.classId}`, 'lectures', 'subjects', 'practice'].map((page) => `/student/${page}`),
    `/exams/${s.midterm}`, '/books',
  ]
  for (const rsc of [false, true]) {
    for (const [who, paths, allowed] of [['teacher', ofTeacher, NAMES.slice(0, 3)], ['student', ofStudent, [NAMES[0]]]] as const) {
      for (const path of paths) {
        const { status, body } = await get(path, cookies[who], rsc)
        expect([path, status, body.includes('NEXT_REDIRECT')]).toEqual([path, 200, false])
        expect([path, numbers.filter((number) => body.includes(number)), body.includes('searchName')]).toEqual([path, [], false])
        expect([path, namesIn(body).filter((fullName) => !allowed.includes(fullName))]).toEqual([path, []])
      }
    }
  }
}, 100_000)

it('only admin opens the summary of the last release', async () => {
  const path = '/admin/grades/release/last'
  for (const rsc of [false, true]) {
    expect((await get(path, cookies.admin, rsc)).status).toBe(200)
    for (const who of ['teacher', 'student', 'nobody']) {
      const { status, location, body } = await get(path, cookies[who], rsc)
      const target = who === 'nobody' ? '/login' : '/403'
      expect([who, status, location]).toEqual(rsc ? [who, 200, null] : [who, 307, target])
      expect(body).toContain(`NEXT_REDIRECT;replace;${target};307;`)
      expect(body).not.toContain('page-3xl') // The frame of the page itself
    }
  }
})

it('the end of an attempt says the same with and without a makeup exam or a request of another student', async () => {
  const [student, second, third] = s.students
  const id = await newAttempt(s.midterm, student, { startedAt: from(-65), endsAt: from(-5), pageNumber: 1 })
  const state = async () => {
    const response = await fetch(`${server.url}/api/attempts/${id}/answers`, {
      method: 'PUT', headers: { cookie: cookies.student, origin: server.url, 'content-type': 'application/json' },
      body: JSON.stringify({ page: 1, tag: '', submit: false, choices: [] }),
    })
    return response.text()
  }
  await publish(s.midterm, { startsAt: from(-90), endsAt: from(-2) })
  const before = await state()
  expect(before).toContain('"ENDED"')
  await newMakeup(s, second, from(60 * 24 * 3), from(60 * 24 * 3 + 60))
  await newRequest(s, third)
  expect(await state()).toBe(before)
})

/** What is new in every answer: the nonce, two IDs of the request, times and the ID in the address */
const NEW = [/nonce(=|\\?":)\\?"[^"\\]+/g, /"[\w-]{21}[mv]"/g, /[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}/g, /\d{4}-\d\d-\d\dT[\d:.]+Z/g]

it('every page answers the ID of a thing of others like an ID that nobody has', async () => {
  const pages = readdirSync(`${root}/src/app`, { recursive: true }).map(String)
    .filter((file) => file.endsWith('page.tsx') && file.includes('[')).map((file) => `/${file.replace(/\/page\.tsx$/, '')}`)
  const foreign = [other.offeringId, other.midterm, other.classId, other.subjectId, other.students[0]]
  let compared = 0
  for (const [who, userId] of [['teacher', s.teacher], ['student', s.students[0]], ['visitor']]) {
    // The tests above have used up the requests of the first logins
    const cookie = userId ? `session=${(await db.$transaction((tx) => createSession(tx, userId, null, false))).token}` : ''
    for (const page of pages) {
      const ask = async (id: string) => {
        const address = server.url + page.replace(/\[\w+\]/g, id)
        const response = await fetchMany(address, cookie, { redirect: 'manual' })
        const parts = [response.headers.get('location') ?? '', await response.text()]
        return [who, page, response.status, ...parts.map((part) => NEW.reduce((text, sign) => text.replace(sign, ''), part))]
      }
      const unknown = await ask(randomUUID())
      for (const id of foreign) expect(await ask(id)).toEqual(unknown)
      compared++
    }
  }
  expect(compared).toBeGreaterThan(100)
}, 100_000)

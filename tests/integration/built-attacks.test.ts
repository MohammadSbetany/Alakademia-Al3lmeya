import './setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { groupWarnings } from '@/lib/academics/warnings'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { newAttempt, newExam, newMakeup, newRequest, newStudent, publish, published, putIn, school, type School } from './exams/world'
import { fetchMany, root, startBuiltServer } from './setup/built-server'
import { createUser, newPerson } from './setup/people'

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
  server = await startBuiltServer()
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
  if (rsc && location?.startsWith(`${path}${path.includes('?') ? '&' : '?'}_rsc`)) response = await ask(location) // Next.js wants a hash in the address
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
    ...['', '/sheet', '/sheet?kind=signatures', '/recitations', '/activities', `/students/${s.students[1]}/attendance`, `/students/${s.students[1]}/recitation`]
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

const newCookie = async (id: string) => `session=${(await db.$transaction((tx) => createSession(tx, id, null, false))).token}`

/** Everybody who may not change accounts, classes, subjects and years. The last one has the login of an admin on another site */
async function others(): Promise<[who: string, cookie: string, origin: string][]> {
  const { id } = await createUser(newPerson(), { role: 'ADMIN' })
  const deactivated = await newCookie(id)
  await db.user.update({ where: { id }, data: { deactivatedAt: new Date() } })
  return [
    ['teacher', await newCookie(s.teacher), server.url], ['student', await newCookie(s.students[0]), server.url], ['visitor', '', server.url],
    ['deactivated admin', deactivated, server.url], ['another site', await newCookie(s.admin), 'https://other.example'],
  ]
}
const act = (action: string, body: FormData | string, cookie: string, path: string, origin = server.url) =>
  fetch(server.url + path, {
    method: 'POST', body, redirect: 'manual',
    headers: {
      cookie, origin, 'next-action': actionId(action), accept: 'text/x-component',
      ...(typeof body === 'string' && { 'content-type': 'text/plain;charset=UTF-8' }),
    },
  })

describe('many accounts at once', () => {
  const path = '/admin/accounts/create-many'
  const pasted = (text: string, role = 'STUDENT') => {
    const body = new FormData()
    body.append('_1_text', text)
    body.append('_1_role', role)
    body.append('0', '["$K1"]')
    return body
  }
  const row = ({ phoneNumber, idNumber } = newPerson()) => ['سعاد', phoneNumber, idNumber].join('\t')

  it('are made only by an active admin on this site, and never an admin', async () => {
    const before = await db.user.count()
    const requests = await others()
    for (const [who, cookie, origin] of requests) {
      const answer = await (await act('createManyAccounts', pasted(row()), cookie, path, origin)).text()
      expect([who, answer.includes('"created"')]).toEqual([who, false])
    }
    const admin = await newCookie(s.admin)
    expect(await (await act('createManyAccounts', pasted(row(), 'ADMIN'), admin, path)).text()).toContain('account.roleInvalid')
    expect(await db.user.count()).toBe(before + 1) // The deactivated admin of others()
    await act('createManyAccounts', pasted(row()), admin, path)
    expect(await db.user.count()).toBe(before + 2)
  })

  it('a hostile text does not stop the site for the others', async () => {
    const numbers = '\t0599123456\t123456789'
    const texts = ['\u064b\u0650'.repeat(480), `a${'\u200c'.repeat(960)}b`, '\u202e'.repeat(960)]
      .map((name) => Array(60).fill(name + numbers).join('\n'))
    for (const text of [...texts, '\n'.repeat(119_000), 'x'.repeat(5_000_000)]) {
      const admin = await newCookie(s.admin)
      const slow = Array.from({ length: 10 }, () => act('createManyAccounts', pasted(text), admin, path).then((r) => r.text()))
      await new Promise((resolve) => setTimeout(resolve, 50))
      const start = performance.now()
      expect((await fetch(`${server.url}/api/health`)).status).toBe(200)
      expect(performance.now() - start).toBeLessThan(4_000)
      for (const answer of await Promise.all(slow)) expect(answer).not.toContain('"created":[1')
    }
  }, 60_000)
})

describe('an admin', () => {
  const NAME = 'مدير جديد'
  const confirmation = groupWarnings(null, [{ code: 'W59', params: { name: NAME } }])[0].fingerprint
  /** `null`: the answer before this one, which useActionState() sends too */
  const create = (roles: string[], confirmed: string[], cookie: string, origin?: string) => {
    const { phoneNumber, idNumber } = newPerson()
    const body = new FormData()
    for (const [key, value] of [
      ['fullName', NAME], ['phoneNumber', phoneNumber], ['idNumber', idNumber],
      ...roles.map((role) => ['role', role]), ...confirmed.map((text) => ['confirmed', text]),
    ]) body.append(`_1_${key}`, value)
    body.append('0', '[null,"$K1"]')
    return act('createAccount', body, cookie, '/admin/accounts/create', origin)
  }
  const admins = () => db.user.count({ where: { role: 'ADMIN' } })

  it('is made only by an active admin on this site, also with the right confirmation', async () => {
    const { id } = await createUser(newPerson(), { role: 'ADMIN' })
    const ended = await newCookie(id)
    await db.session.deleteMany({ where: { userId: id } })
    const requests = [...await others(), ['ended session', ended, server.url] as const]
    const before = await admins()
    for (const [who, cookie, origin] of requests) {
      await create(['ADMIN'], [confirmation], cookie, origin)
      expect([who, await admins()]).toEqual([who, before])
    }
  })

  it('needs the confirmation for this name, however the form is made', async () => {
    const cookie = await newCookie(s.admin)
    const before = await admins()
    const forOther = groupWarnings(null, [{ code: 'W59', params: { name: 'مدير آخر' } }])[0].fingerprint
    for (const [roles, confirmed] of [
      [['ADMIN'], []], [['ADMIN'], [forOther]], [['ADMIN'], [confirmation, forOther]], [['ADMIN'], ['yes']],
      [['STUDENT', 'ADMIN'], []], [['admin'], [confirmation]], [['ADMIN '], [confirmation]], [['TEACHER,ADMIN'], [confirmation]],
    ]) {
      expect(await (await create(roles, confirmed, cookie)).text()).toContain('"success":false')
    }
    expect(await admins()).toBe(before)
    await create(['ADMIN'], [confirmation], cookie)
    expect(await admins()).toBe(before + 1)
  })
})

it('only an active admin on this site deletes something empty', async () => {
  const { id } = await db.subject.create({ data: { name: 'مادة فارغة' } })
  const input = JSON.stringify([{ id, shown: { name: 'مادة فارغة', stopped: false } }])
  const isThere = async () => (await db.subject.count({ where: { id } })) === 1
  for (const [who, cookie, origin] of await others()) {
    await act('deleteSubjectAction', input, cookie, '/admin/subjects', origin)
    expect([who, await isThere()]).toEqual([who, true])
  }
  const admin = await newCookie(s.admin)
  const used = await db.subject.findUniqueOrThrow({ where: { id: s.subjectId } })
  const notEmpty = JSON.stringify([{ id: used.id, shown: { name: used.name, stopped: false } }])
  expect(await (await act('deleteSubjectAction', notEmpty, admin, '/admin/subjects')).text()).toContain('academics.staleData')
  await act('deleteSubjectAction', input, admin, '/admin/subjects')
  expect(await isThere()).toBe(false)
})

it('the main pages show only what the own lists show at this moment', async () => {
  const s = await school(3)
  const exam = async (name: string, data: Parameters<typeof newExam>[1] = {}, offeringId = s.offeringId) => {
    const id = await newExam(offeringId, { type: 'ADDITIONAL', percentage: 5, name })
    await publish(id, { startsAt: from(-30), endsAt: from(60), publishedAt: from(-9_000), ...data })
    return id
  }
  const found = {
    open: await exam('مفتوح'),
    draft: await exam('مسودة', { startsAt: from(60), endsAt: from(120), publishedAt: null }),
    cancelled: await exam('ملغى', { cancelledAt: from(-20) }),
    past: await exam('سابق', { startsAt: from(-300), endsAt: from(-200) }),
    foreign: await exam('غريب', {}, other.offeringId),
    makeup: s.midterm,
  }
  await publish(s.midterm, { startsAt: from(-3_000), endsAt: from(-2_900) })
  await newMakeup(s, s.students[1], from(-10), from(60))
  const former = await createUser(newPerson(), { role: 'TEACHER' })
  await db.teacherAssignment.create({
    data: {
      offeringId: s.offeringId, teacherId: former.id, startedById: s.admin, endedById: s.admin,
      startedOn: new Date('2026-09-01'), endedOn: new Date('2026-10-01'),
    },
  })
  const cases: [string, string, string[]][] = [
    ['student', s.students[0], ['open']], ['student', s.students[1], ['open', 'makeup']],
    ['student', await newStudent(s, '2026-10-01'), []],
    ['teacher', s.teacher, ['draft']], ['teacher', former.id, []], ['teacher', other.teacher, []],
  ]
  for (const [role, id, shown] of cases) {
    const cookie = await newCookie(id)
    for (const rsc of [false, true]) {
      const { status, body } = await get(`/${role}/dashboard`, cookie, rsc)
      expect(status).toBe(200)
      expect(Object.entries(found).filter(([, examId]) => body.includes(examId)).map(([name]) => name).sort()).toEqual([...shown].sort())
      expect(body).not.toMatch(/enrollmentId|makeupId|"released"/)
    }
  }
})

it('only admin sees the continued warnings, without the other fields of the log, and a name stays text', async () => {
  const path = '/admin/continued-warnings'
  const hostile = '<img src=x onerror=alert(1)></script><script>alert(2)</script>'
  const hidden = 'مخفي'
  const log = (userId: string | null, action: string, code: string, params: object) => db.auditLog.create({
    data: {
      userId, action, ipAddress: '203.0.113.9',
      details: { warnings: [{ code, params }], reason: hidden, old: { name: hidden }, new: { name: hidden }, phoneNumber: '0591112223', idNumber: '987654321' },
    },
  })
  await log(s.admin, 'admin_created', 'W59', { name: `م ${hostile}`, phoneNumber: hidden, idNumber: hidden })
  await log(s.admin, 'class_student_transferred', 'W10', { class: `ص ${hostile}`, reason: hidden })
  await log(null, 'admin_created', 'W59', { name: hidden }) // The command on the server
  await log(s.teacher, 'attendance_changed', 'W59', { name: hidden })

  const page = await get(path, await newCookie(s.admin))
  expect(page.body).toContain('م &lt;img src=x onerror=alert(1)&gt;')
  expect(page.body).toContain('ص &lt;img src=x')
  expect(page.body).not.toMatch(/<img src=x|<script>alert/)
  const data = await get(path, await newCookie(s.admin), true)
  expect(data.body).toContain('onerror')
  for (const { body } of [page, data]) expect(body).not.toMatch(/مخفي|203\.0\.113\.9|0591112223|987654321/)

  for (const [who, cookie, origin] of await others()) {
    if (origin !== server.url) continue
    for (const rsc of [false, true]) {
      const { body } = await get(path, cookie, rsc)
      expect([who, body.includes('NEXT_REDIRECT;replace;'), body.includes('onerror')]).toEqual([who, true, false])
    }
  }
})

it('a question of an exam can be reported exactly when the own page shows it with the points', async () => {
  const s = await school(2)
  const bank = await published(s, 1)
  const [me, twin] = s.students
  const exam = async (data: object, attempt = true) => {
    const id = await newExam(s.offeringId, { type: 'ADDITIONAL', percentage: 1 })
    const questionId = await putIn(id, bank[0])
    await publish(id, { startsAt: from(-3_600), endsAt: from(-3_000), publishedAt: from(-9_000), ...data })
    if (attempt) await newAttempt(id, me, { startedAt: from(-3_590), endsAt: from(-3_560) })
    return { examId: id, questionId }
  }
  const releasedAt = from(-1_200)
  const makeup = async (student: string, start: number, end: number) => {
    const e = await exam({ releasedAt })
    await newMakeup({ ...s, midterm: e.examId }, student, from(start), from(end))
    return e
  }
  const undecided = await exam({})
  await newRequest(s, twin, undecided.examId)
  const cases: [string, Awaited<ReturnType<typeof exam>>, boolean][] = [
    ['released', await exam({}), true], ['within the 24 hours', await exam({ endsAt: from(-300) }), false],
    ['not taken', await exam({}, false), false], ['an undecided request', undecided, false],
    ['cancelled after the release', await exam({ releasedAt, cancelledAt: from(-60) }), false],
    ['a draft again', await exam({ releasedAt, publishedAt: null }), false],
    ['own makeup exam open', await makeup(me, -10, 60), false], ['own makeup exam later', await makeup(me, 60, 120), false],
    ['own makeup exam over', await makeup(me, -600, -540), true],
  ]
  const cookie = await newCookie(me)
  const send = async (input: object, cookie: string, origin?: string) =>
    (await act('reportExamQuestionAction', JSON.stringify([{ text: 'خطأ', ...input }]), cookie, '/student/dashboard', origin)).text()
  for (const [state, e, open] of cases) {
    const { body } = await get(`/exams/${e.examId}`, cookie, true)
    // Without an attempt, the page shows the questions but no button
    expect([state, body.includes(e.questionId)]).toEqual([state, open || state === 'not taken'])
    expect(body).not.toContain(bank[0])
    expect([state, (await send(e, cookie)).includes('"success":true')]).toEqual([state, open])
  }
  const [[, released], [, waits]] = cases
  expect(await send(released, cookie)).toContain('questionReports.already')
  const before = await db.questionReport.count()
  expect(await send({ ...released, questionId: waits.questionId }, cookie)).toContain('auth.actionForbidden')
  expect(await send({ ...released, questionId: bank[0] }, cookie)).toContain('auth.actionForbidden')
  for (const [, cookie, origin] of [...await others(), ['twin', await newCookie(twin), server.url]]) {
    expect(await send(released, cookie, origin)).not.toContain('"success":true')
  }
  expect(await db.questionReport.count()).toBe(before)
})

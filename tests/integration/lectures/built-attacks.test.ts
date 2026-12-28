import '../setup/next-mocks'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import { hebronNow } from '@/lib/academics/calendar'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { klass, member, unchanged, year } from '../academics/world'
import { root, startBuiltServer } from '../setup/built-server'
import { findSecrets } from '../setup/no-secrets'
import { ownerDb } from '../setup/owner-db'
import { createUser, idNumbers, newPerson } from '../setup/people'
import { lecture, mark, markAsMistake, record, teach, type TestLecture } from './world'

// Attacks on the production build, as a browser or a script reaches it. It needs `npm run build`

const today = hebronNow(new Date()).day
/** The current semester, so no lecture is outside of it, whatever the date is */
const thisYear = Number(today.slice(0, 4))
const START = `${thisYear - 1}-01-01`

let server: Awaited<ReturnType<typeof startBuiltServer>>
type Person = { id: string; name: string; phone: string; cookie: string }
let people: Record<'admin' | 'teacher' | 'colleague' | 'stranger' | 'former' | 'ali' | 'badr' | 'gone' | 'wrong' | 'foreign', Person>
let offeringId: string, classId: string
let l: Record<'today' | 'past' | 'cancelled' | 'mistake' | 'foreign', TestLecture>

async function person(name: string, role: Role): Promise<Person> {
  const p = newPerson()
  const { id } = await createUser(p, { role })
  await db.user.update({ where: { id }, data: { fullName: `Name-${name}` } })
  const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
  return { id, name: `Name-${name}`, phone: p.phoneNumber, cookie: `session=${token}` }
}

beforeAll(async () => {
  const day = (text: string) => new Date(`${text}T00:00:00Z`)
  const { id: yearId } = await db.academicYear.create({
    data: {
      startDate: day(START), endDate: day(`${thisYear + 1}-12-31`), semester1Start: day(START), semester1End: day(`${thisYear + 1}-06-30`),
      semester2Start: day(`${thisYear + 1}-07-01`), semester2End: day(`${thisYear + 1}-12-31`),
    },
  })
  const c = await klass(yearId, 1, ['attack@1'])
  const other = await klass(await year(2040), 1, ['attack other@1'])
  offeringId = c.all[0]
  classId = c.id
  people = {
    admin: await person('admin', 'ADMIN'), teacher: await person('teacher', 'TEACHER'), colleague: await person('colleague', 'TEACHER'),
    stranger: await person('stranger', 'TEACHER'), former: await person('former', 'TEACHER'), ali: await person('ali', 'STUDENT'),
    badr: await person('badr', 'STUDENT'), gone: await person('gone', 'STUDENT'), wrong: await person('wrong', 'STUDENT'), foreign: await person('foreign', 'STUDENT'),
  }
  await teach(offeringId, people.teacher.id)
  await teach(offeringId, people.colleague.id)
  await teach(other.all[0], people.stranger.id)
  const left = await teach(offeringId, people.former.id)
  await db.teacherAssignment.update({ where: { id: left.id }, data: { endedOn: day('2030-10-01'), endedById: people.admin.id } })
  const ali = await member(people.ali.id, c, c.all, START)
  await member(people.badr.id, c, c.all, START)
  const gone = await member(people.gone.id, c, c.all, START, { leftOn: `${thisYear - 1}-03-01` })
  const wrong = await member(people.wrong.id, c, c.all, START, { leftOn: `${thisYear - 1}-03-01` })
  await member(people.foreign.id, other, other.all, START)
  const created = START
  l = {
    today: await lecture(offeringId, `${today} 00:00-23:59`, { created }),
    past: await lecture(offeringId, `${thisYear - 1}-02-01 10:00-11:00`, { created }),
    cancelled: await lecture(offeringId, `${thisYear - 1}-02-02 10:00-11:00`, { status: 'CANCELLED', created }),
    mistake: await lecture(offeringId, `${thisYear - 1}-02-03 10:00-11:00`, { status: 'MISTAKE', created }),
    foreign: await lecture(other.all[0], `${today} 00:00-23:59`, { created }),
  }
  const through = ({ id, enrollments }: typeof ali) => ({ membershipId: id, enrollmentId: enrollments[offeringId] })
  await record(l.past, people.ali.id, through(ali), 'PRESENT', people.colleague.id)
  await record(l.past, people.gone.id, through(gone), 'ABSENT', people.colleague.id)
  await record(l.past, people.wrong.id, through(wrong), 'ABSENT', people.colleague.id)
  await record(l.cancelled, people.ali.id, through(ali), 'ABSENT', people.colleague.id)
  await markAsMistake(wrong.id)
  server = await startBuiltServer()
}, 60_000)
afterAll(() => server?.stop())

type Who = keyof typeof people | null
const cookieOf = (who: Who) => (who ? people[who].cookie : '')
const get = (path: string, who: Who) => fetch(server.url + path, { redirect: 'manual', headers: { cookie: cookieOf(who) } })

describe('the whole answer of a page, with the data for the scripts', () => {
  /** What is in it of these people and lectures. The address is there again, so its IDs do not count */
  async function contents(path: string, who: Who) {
    const response = await get(path, who)
    const text = await response.text()
    expect([path, response.headers.get('cache-control')]).toEqual([path, 'private, no-store'])
    const known = (Object.entries(people) as [string, Person][]).filter(([name]) => name !== who)
    return {
      status: response.status,
      names: known.filter(([, p]) => text.includes(p.name)).map(([name]) => name),
      ids: known.filter(([, p]) => text.includes(p.id) && !path.includes(p.id)).map(([name]) => name),
      phones: Object.values(people).filter((p) => text.includes(p.phone)).length,
      lectures: Object.entries(l).filter(([, x]) => text.includes(x.id) && !path.includes(x.id)).map(([name]) => name),
      // Words for things that only admin or nobody may know
      words: ['enrollmentId', 'membershipId', 'savedBy', '\\"listed\\"', '\\"other\\"', 'idNumber', 'phoneNumber'].filter((word) => text.includes(word)),
      idNumbers: idNumbers.filter((id) => text.includes(id)).length,
    }
  }
  const nothing = { status: 200, names: [], ids: [], phones: 0, lectures: [], words: [], idNumbers: 0 }

  it('for a teacher', async () => {
    expect(await contents('/teacher/lectures', 'teacher')).toEqual({ ...nothing, lectures: ['today', 'past', 'cancelled'] })
    expect(await contents(`/teacher/lectures/${l.today.id}`, 'teacher')).toEqual({ ...nothing, names: ['ali', 'badr'], ids: ['ali', 'badr'] })
    // Who left is on the old list, without a word about it, and the one of the wrong class is not (9.4, 5.7)
    expect(await contents(`/teacher/lectures/${l.past.id}`, 'teacher')).toEqual({ ...nothing, names: ['ali', 'badr', 'gone'], ids: [] })
    expect(await contents(`/teacher/lectures/${l.cancelled.id}`, 'teacher')).toEqual(nothing)
    expect(await contents(`/teacher/offerings/${offeringId}`, 'teacher')).toEqual({
      ...nothing, names: ['ali', 'badr'], ids: ['ali', 'badr'], lectures: ['today', 'past', 'cancelled'],
    })
    expect(await contents(`/teacher/offerings/${offeringId}/students/${people.ali.id}/attendance`, 'teacher')).toEqual({ ...nothing, names: ['ali'] })
    expect(await contents('/teacher/lectures', 'former')).toEqual(nothing)
  })

  it('for a student', async () => {
    for (const who of ['ali', 'gone', 'wrong', 'foreign'] as const) {
      for (const path of ['/student/lectures', '/student/attendance', `/student/attendance?class=${classId}&offering=${offeringId}`]) {
        expect(await contents(path, who)).toEqual(nothing)
      }
    }
  })

  it('for everybody else is only the way to another page', async () => {
    const student = (name: 'ali' | 'gone' | 'wrong') => `/teacher/offerings/${offeringId}/students/${people[name].id}/attendance`
    const refused: [Who, string][] = [
      ['teacher', `/teacher/lectures/${l.mistake.id}`], ['teacher', `/teacher/lectures/${l.foreign.id}`], ['teacher', student('gone')], ['teacher', student('wrong')],
      ['former', `/teacher/lectures/${l.today.id}`], ['former', `/teacher/offerings/${offeringId}`], ['stranger', `/teacher/lectures/${l.today.id}`], ['stranger', student('ali')],
      ['ali', `/teacher/lectures/${l.today.id}`], ['ali', `/admin/lectures/${l.today.id}`], ['teacher', `/admin/lectures/${l.today.id}`], ['teacher', '/admin/lectures'], [null, '/admin/lectures'],
    ]
    for (const [who, path] of refused) {
      expect([path, await contents(path, who)]).toEqual([path, { ...nothing, status: 307 }])
      expect((await get(path, who)).headers.get('location')).toBe(who ? '/403' : '/login')
    }
  })
})

// ---- Changes ----

const shown = ({ id, day, start, end, status }: TestLecture) => ({ id, day, start, end, status })

function save(x: TestLecture, who: Who, { choices = [mark(people.ali.id, 'PRESENT')], origin = server.url, method = 'POST' } = {}) {
  const body = JSON.stringify({ lecture: { day: x.day, start: x.start, end: x.end }, choices, confirmed: [] })
  return fetch(`${server.url}/api/lectures/${x.id}/attendance`, {
    method, redirect: 'manual', headers: { cookie: cookieOf(who), origin, 'content-type': 'application/json' }, ...(method !== 'GET' && { body }),
  })
}

type Action = { exportedName: string; filename: string }
const { node } = JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8')) as { node: Record<string, Action> }
const actionIds = Object.fromEntries(
  Object.entries(node).filter(([, action]) => action.filename === 'src/app/actions/lectures.ts').map(([id, action]) => [action.exportedName, id])
)
/** Calls an action by its ID from any page, as a script can do it */
const act = (name: string, input: object, who: Who, path: string, origin = server.url) =>
  fetch(server.url + path, {
    method: 'POST', redirect: 'manual', body: JSON.stringify([input]),
    headers: { cookie: cookieOf(who), origin, 'next-action': actionIds[name], 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component' },
  })
const newLecture = (day: string) => ({ offeringId, lectures: [{ day, start: '14:00', end: '15:00' }], confirmed: [] })

describe('changes', () => {
  it('actions that are called by their ID change nothing, from every page', async () => {
    const inputs: Record<string, object> = {
      createLecturesAction: newLecture(`${thisYear + 1}-05-01`), restoreLectureAction: { lecture: shown(l.cancelled), confirmed: [] },
      updateLecturesAction: { lectures: [shown(l.foreign)], start: '12:00', end: '13:00', confirmed: [] },
      closeLecturesAction: { lectures: [shown(l.today)], status: 'MISTAKE', confirmed: [] },
    }
    expect(Object.keys(actionIds).sort()).toEqual(Object.keys(inputs).sort())
    await unchanged(async () => {
      for (const [name, input] of Object.entries(inputs)) {
        for (const path of ['/admin/lectures', '/login']) {
          for (const who of ['teacher', 'ali'] as const) expect(await (await act(name, input, who, path)).text()).toContain('"error":"auth.actionForbidden"')
          expect((await act(name, input, null, path)).headers.get('x-action-redirect')).toMatch(/^\/login/)
        }
        expect((await act(name, input, 'admin', '/admin/lectures', 'https://evil.example')).status).toBe(403)
      }
    })
  })

  it('the route changes nothing for others, another origin or another method', async () => {
    await unchanged(async () => {
      for (const who of ['former', 'stranger', 'ali'] as const) for (const x of [l.today, l.past, l.mistake]) expect((await save(x, who)).status).toBe(403)
      expect((await save(l.today, 'teacher', { origin: 'https://evil.example' })).status).toBe(403)
      expect((await save(l.today, null)).headers.get('location')).toBe('/login')
      for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) expect((await save(l.today, 'teacher', { method })).status).toBe(405)
    })
  })

  it('a new and a restored lecture with the same start: only one of the two requests at the same time wins', async () => {
    for (let i = 1; i <= 10; i++) {
      const day = `${thisYear + 1}-04-${String(i).padStart(2, '0')}`
      const x = await lecture(offeringId, `${day} 14:00-15:00`, { status: 'CANCELLED' })
      const texts = await Promise.all([
        act('restoreLectureAction', { lecture: shown(x), confirmed: [] }, 'admin', '/admin/lectures'),
        act('createLecturesAction', newLecture(day), 'admin', '/admin/lectures'),
      ].map(async (response) => (await response).text()))
      expect(texts.filter((text) => text.includes('"success":true'))).toHaveLength(1)
      expect(texts.filter((text) => text.includes('lectures.alreadyExists'))).toHaveLength(1)
      expect(await db.lecture.count({ where: { offeringId, day: new Date(`${day}T00:00:00Z`), status: 'SCHEDULED' } })).toBe(1)
    }
  })

  it('a teacher gets nothing saved with a request that is sent after the assignment ended', async () => {
    const assignment = await teach(offeringId, people.former.id)
    let ended = false
    const ending = sleep(100)
      .then(() => db.teacherAssignment.update({ where: { id: assignment.id }, data: { endedOn: new Date('2030-10-02'), endedById: people.admin.id } }))
      .then(() => { ended = true })
    const early: Promise<Response>[] = [], late: Promise<Response>[] = []
    // Without waiting for the answers, so many are on their way when the assignment ends
    for (let i = 0; late.length < 10; i++) {
      const choices = [mark(people.badr.id, i % 2 ? 'ABSENT' : 'PRESENT', null, 'PRESENT', 'ABSENT')]
      ;(ended ? late : early).push(save(l.today, 'former', { choices }))
      await sleep(8)
    }
    await ending
    expect((await Promise.all(late)).map((response) => response.status)).toEqual(Array(10).fill(403))
    for (const response of await Promise.all(early)) expect([200, 403]).toContain(response.status)
  })
})

it('real errors of the database leave no name, status or ID in the answer and in the log', async () => {
  const day = `${thisYear + 1}-05-20`
  const failing = async (table: string, request: () => Promise<Response>) => {
    // The message of such an error has the whole row
    await ownerDb.$executeRawUnsafe(`ALTER TABLE ${table} ADD CONSTRAINT broken CHECK (false) NOT VALID`)
    const response = await request()
    await ownerDb.$executeRawUnsafe(`ALTER TABLE ${table} DROP CONSTRAINT broken`)
    return [response.status, await response.text()] as const
  }
  const x = await lecture(offeringId, `${today} 00:01-23:58`)
  expect(await failing('attendance', () => save(x, 'teacher'))).toEqual([500, ''])
  expect((await failing('lectures', () => act('createLecturesAction', newLecture(day), 'admin', '/admin/lectures')))[1]).toContain('"error":"auth.busy"')
  expect(server.output()).toContain('Saving attendance failed')
  expect(server.output()).toContain('A change of the academic structure failed')
  const { ali, teacher } = people
  for (const secret of [x.id, offeringId, day, 'PRESENT', ali.id, ali.name, ali.phone, teacher.id, teacher.cookie.slice(8)]) {
    expect(server.output()).not.toContain(secret)
  }
  expect(findSecrets(server.output(), { idNumbers })).toEqual([])
})

it('no audit entry of all this has a phone number, an ID number or an HMAC (12.6)', async () => {
  // In the test above, the same request can win every time. So here is one entry of each kind
  const days = [`${thisYear + 1}-06-01`, `${thisYear + 1}-06-02`]
  const cancelled = await lecture(offeringId, `${days[0]} 14:00-15:00`, { status: 'CANCELLED' })
  expect(await (await act('restoreLectureAction', { lecture: shown(cancelled), confirmed: [] }, 'admin', '/admin/lectures')).text()).toContain('"success":true')
  expect(await (await act('createLecturesAction', newLecture(days[1]), 'admin', '/admin/lectures')).text()).toContain('"success":true')
  // And one of the attendance: in the test of the teacher who left, every request can come too late, and then nothing is saved
  const recorded = await lecture(offeringId, `${today} 00:02-23:57`)
  expect(await (await save(recorded, 'teacher')).json()).toMatchObject({ success: true, data: { saved: true } })
  const entries = await db.auditLog.findMany({ where: { OR: [{ action: { startsWith: 'lecture_' } }, { action: { startsWith: 'attendance_' } }] } })
  expect(entries.map((entry) => entry.action)).toEqual(expect.arrayContaining(['lecture_restored', 'lecture_created', 'attendance_recorded']))
  expect(new Set(entries.map((entry) => entry.action)).size).toBeGreaterThan(2)
  for (const entry of entries) {
    expect(findSecrets(entry, { idNumbers })).toEqual([])
    for (const { phone, name } of Object.values(people)) for (const text of [phone, name]) expect(JSON.stringify(entry.details)).not.toContain(text)
  }
})

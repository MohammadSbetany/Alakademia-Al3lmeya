import { clearCookies, redirectOf } from '../setup/next-mocks'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/lectures/[id]/attendance/route'
import { hebronNow } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { klass, member, unchanged, user, year } from '../academics/world'
import { logIn, logInAs } from '../setup/log-in'
import { captureOutput, expectNoSecrets } from '../setup/no-secrets'
import { idNumbers } from '../setup/people'
import { lecture, mark, record, teach, type TestLecture } from './world'

// The route uses the real clock, so the lecture is today and takes the whole day
const today = hebronNow(new Date()).day
const START = '2020-09-01'
const NOBODY = '00000000-0000-4000-8000-000000000000'

let l: TestLecture
let past: TestLecture
let ids: string[]
let foreign: string
let teacher: string
let through: { membershipId: string; enrollmentId: string }
beforeAll(async () => {
  const y = await year(2030)
  const c = await klass(y, 1, ['route@1'])
  l = await lecture(c.all[0], `${today} 00:00-23:59`)
  past = await lecture(c.all[0], '2024-10-05 10:00-11:00')
  ids = [await user('STUDENT'), await user('STUDENT')]
  const first = await member(ids[0], c, c.all, START)
  through = { membershipId: first.id, enrollmentId: first.enrollments[c.all[0]] }
  await member(ids[1], c, c.all, START)
  foreign = await user('STUDENT')
  const other = await klass(y, 1, ['route other@1'])
  await member(foreign, other, other.all, START)
  teacher = (await logInAs('TEACHER')).id
  await teach(c.all[0], teacher)
})
beforeEach(clearCookies)

const HOST = 'site.example'
const own = { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json' }
const shown = ({ day, start, end }: TestLecture) => ({ day, start, end })
const body = (changes: object = {}) =>
  ({ lecture: shown(l), choices: [mark(ids[0], 'PRESENT')], confirmed: [], ...changes })

function send(content: unknown = body(), { id = l.id, headers = {} as Record<string, string | null> } = {}) {
  const text = typeof content === 'string' ? content : JSON.stringify(content)
  const all = { ...own, 'content-length': String(Buffer.byteLength(text)), ...headers }
  const sent = Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== null)
  const request = new Request(`https://${HOST}/api/lectures/${id}/attendance`, { method: 'POST', headers: sent, body: text })
  return POST(request, { params: Promise.resolve({ id }) })
}
const read = async (response: Response) => ({ status: response.status, body: await response.json() })
const FORBIDDEN = { status: 403, body: { success: false, error: 'auth.actionForbidden' } }
const STALE = { status: 200, body: { success: false, error: 'academics.staleData' } }
const refused = async (expected: object, ...request: Parameters<typeof send>) =>
  expect(await unchanged(async () => read(await send(...request)))).toEqual(expected)

describe('who gets an answer', () => {
  it('refuses a foreign, a missing and a broken origin, before it looks at the login', async () => {
    for (const who of [null, teacher]) {
      if (who) await logIn(who)
      for (const origin of ['https://evil.example', null, 'null']) await refused(FORBIDDEN, body(), { headers: { origin } })
    }
  })

  it('sends a visitor, an ended session and a deactivated teacher to the login page', async () => {
    const target = () => unchanged(() => redirectOf(() => send()))
    expect(await target()).toBe('/login')
    await logIn(teacher)
    await db.session.deleteMany({ where: { userId: teacher } })
    expect(await target()).toBe('/login?expired=1')
    const { id } = await logInAs('TEACHER')
    await teach(l.offeringId, id)
    await db.user.update({ where: { id }, data: { deactivatedAt: new Date() } })
    expect(await target()).toBe('/login?expired=1')
  })

  it('refuses a student, also one of this lecture and with a claimed role', async () => {
    await logIn(ids[0])
    await refused(FORBIDDEN)
    await refused(FORBIDDEN, body({ role: 'ADMIN' }))
    await refused(FORBIDDEN, body(), { id: NOBODY })
    await refused(FORBIDDEN, body(), { id: 'x' })
  })

  it('gives a teacher the same answer for a foreign lecture, a mistake, a wrong ID and no ID', async () => {
    const mistake = await lecture(l.offeringId, `${today} 00:00-23:59`, { status: 'MISTAKE' })
    await logIn(teacher)
    for (const id of [mistake.id, NOBODY, 'x', `${l.id}' OR true`]) await refused(FORBIDDEN, body(), { id })
    await logInAs('TEACHER')
    for (const id of [l.id, NOBODY, 'x']) await refused(FORBIDDEN, body(), { id })
    await refused(FORBIDDEN, body({ lecture: shown(past) }), { id: past.id }) // Not the text about the time
  })

  it('refuses a teacher whose assignment has just ended, with the page still open', async () => {
    const { id } = await logInAs('TEACHER')
    const assignment = await teach(l.offeringId, id)
    expect((await read(await send(body({ choices: [mark(ids[1], null)] })))).body).toMatchObject({ success: true })
    await db.teacherAssignment.update({ where: { id: assignment.id }, data: { endedOn: new Date('2031-01-01'), endedById: id } })
    await refused(FORBIDDEN)
  })

  it('tells admin about a wrong ID', async () => {
    await logInAs('ADMIN')
    for (const id of [NOBODY, 'x']) await refused(STALE, body(), { id })
  })
})

describe('the input', () => {
  beforeEach(() => logIn(teacher))

  it.each<[string, () => unknown]>([
    ['an extra field', () => body({ savedById: ids[1] })],
    ['a claimed role', () => body({ role: 'ADMIN' })],
    ['a claimed time', () => body({ arrivedAt: '2030-01-01T00:00:00Z' })],
    ['an extra field in a choice', () => body({ choices: [{ ...mark(ids[0], 'PRESENT'), classId: NOBODY }] })],
    ['the same student twice', () => body({ choices: [mark(ids[0], 'PRESENT'), mark(ids[0], 'ABSENT')] })],
    ['no choice', () => body({ choices: [] })],
    ['more than 1000 choices', () => body({ choices: Array.from({ length: 1001 }, (_, i) => mark(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, 'ABSENT')) })],
    ['another status', () => body({ choices: [{ id: ids[0], value: 'EXCUSED', seen: [null] }] })],
    ['a choice without what the page knew', () => body({ choices: [{ id: ids[0], value: 'PRESENT', seen: [] }] })],
    ['a student without a correct ID', () => body({ choices: [mark('x', 'PRESENT')] })],
    ['a wrong day', () => body({ lecture: { ...shown(l), day: '2026-02-30' } })],
    ['a wrong time', () => body({ lecture: { ...shown(l), start: '24:00' } })],
    ['no lecture', () => body({ lecture: undefined })],
    ['broken JSON', () => '{"lecture":'],
    ['null', () => 'null'],
    ['300 KB', () => body({ confirmed: Array.from({ length: 4600 }, () => 'a'.repeat(64)) })],
  ])('is refused with %s', async (_, content) => {
    await refused(STALE, content())
  })

  it('is refused with another content type, or without a length', async () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', null]) {
      await refused(STALE, body(), { headers: { 'content-type': type } })
    }
    await refused(STALE, body(), { headers: { 'content-length': null } })
  })
})

describe('the answer', () => {
  it('has the statuses of the list and nothing else, and is never kept', async () => {
    await logIn(teacher)
    const output = captureOutput()
    const response = await send(body({ choices: [mark(ids[0], 'PRESENT'), mark(foreign, 'PRESENT')] }))
    vi.restoreAllMocks()
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await read(response)).toEqual({
      status: 200, body: { success: true, data: { saved: true, notInList: 1, values: { [ids[0]]: 'PRESENT', [ids[1]]: null } } },
    })
    await expectNoSecrets(output, { idNumbers })
    const [entry] = await db.auditLog.findMany({ where: { action: 'attendance_recorded' } })
    expect(entry).toMatchObject({ userId: teacher, details: { studentId: ids[0] } })
    expect(entry.ipAddress).not.toBeNull()
  })

  it('tells only what is saved now when another person was faster', async () => {
    await record(l, ids[0], through, 'ABSENT')
    await logIn(teacher)
    await refused({ status: 200, body: { success: true, data: { saved: false, conflicts: [{ id: ids[0], value: 'ABSENT' }] } } })
  })

  it('has the text for a teacher after the day, and saves for admin', async () => {
    const request = [body({ lecture: shown(past), choices: [mark(ids[1], 'ABSENT')] }), { id: past.id }] as const
    await logIn(teacher)
    await refused({ status: 200, body: { success: false, error: 'lectures.dayEnded' } }, ...request)
    await logInAs('ADMIN')
    expect((await read(await send(...request))).body).toMatchObject({ data: { saved: true, values: { [ids[1]]: 'ABSENT' } } })
  })

  it('has no content after an unexpected error, and the log has no values', async () => {
    await logIn(teacher)
    const output = captureOutput()
    const broken = vi.spyOn(db, '$transaction').mockRejectedValueOnce(new Error(`broken ${ids[0]}`))
    const response = await send()
    broken.mockRestore()
    vi.restoreAllMocks()
    expect(response.status).toBe(500)
    expect(await response.text()).toBe('')
    expect(output.join()).toContain('Saving attendance failed')
    expect(output.join()).not.toContain(ids[0])
  })
})

describe('every status', () => {
  it('can be saved, also with all of them as what the page knew', async () => {
    await logIn(teacher)
    for (const value of ['PRESENT', 'LATE', 'ABSENT', null] as const) {
      const choices = [mark(ids[1], value, null, 'PRESENT', 'LATE', 'ABSENT')]
      expect((await read(await send(body({ choices })))).body).toMatchObject({ success: true, data: { values: { [ids[1]]: value } } })
    }
  })
})

import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/offerings/[id]/activities/route'
import { endMembership } from '@/lib/academics'
import { db } from '@/lib/db'
import { gradesInClass } from '@/lib/db/queries/student-grades'
import { ACTIVITIES } from '@/lib/grades'
import { activitiesField, saveActivities, type ActivitiesInput } from '@/lib/grades/activities'
import { releaseGrades } from '@/lib/grades/operations'
import { at, codes, entriesOf, failsWithItsAuditEntry, insist, saved, unchanged, user } from '../academics/world'
import { teach } from '../lectures/world'
import { logIn, logInAs } from '../setup/log-in'
import { captureOutput } from '../setup/no-secrets'
import { asAdmin, asTeacher, enter, factOf, fill, gradeSchool, NOW, parts, release, sit, type School } from './world'

const A = 'a@1'
const stale = { success: false, error: 'academics.staleData' }
const forbidden = { success: false, error: 'auth.actionForbidden' }
type Grade = ActivitiesInput['grades'][number]
const row = (id: string, value: string, ...seen: (string | null)[]): Grade => ({ id, value, seen: seen.length ? seen : [null] })
const save = (s: School, grades: Grade[], { ctx = asTeacher(s.teacher), percentage = '20', offeringId = s.c.o[A] } = {}) =>
  saveActivities(ctx, { offeringId, percentage, grades })
const history = async (enrollmentId: string) =>
  (await db.enteredGrade.findMany({ where: { enrollmentId, examId: null }, orderBy: { number: 'asc' } })).map((x) => x.value?.toString() ?? null)
const nameOf = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).fullName
const answer = (values: object, released: object[] = []) => ({ saved: true, values, released })
async function school(students = 2) {
  const s = await gradeSchool(students)
  return { s, ids: s.students.map(({ e }) => e[A]) }
}

describe('saveActivities', () => {
  it('records, changes and clears several grades, for a teacher and admin (4.1 to 4.3, 4.5)', async () => {
    const { s, ids: [a, b] } = await school()
    const student = () => gradesInClass(db, s.students[0].id, s.c.id, NOW)
    const before = await student()
    const first = await entriesOf(() => saved(save(s, [row(a, ' ١٧٫٥ '), row(b, '0')])))
    expect(first.data).toEqual(answer({ [a]: '35/2', [b]: '0/1' }))
    const place = { studentId: s.students[0].id, enrollmentId: a, offeringId: s.c.o[A], classId: s.c.id }
    expect(first.entries).toHaveLength(2)
    expect(first.entries).toContainEqual({ userId: s.teacher, action: 'activities_grade_recorded', details: {
      ...place, old: null, oldOutOf: null, new: '17.5', outOf: '20',
    } })
    // Another teacher or admin may change it
    const second = await entriesOf(() => saved(save(s, [row(a, '20', '35/2'), row(b, '', '0/1')], { ctx: asAdmin(s.admin) })))
    expect(second.data).toEqual(answer({ [a]: '20/1', [b]: null }))
    expect(second.entries).toContainEqual({ userId: s.admin, action: 'activities_grade_changed', details: {
      ...place, old: '17.5', oldOutOf: '20', new: '20', outOf: '20',
    } })
    expect(second.entries).toContainEqual(expect.objectContaining({
      action: 'activities_grade_cleared', details: expect.objectContaining({ enrollmentId: b, old: '0', new: null }),
    }))
    expect([await history(a), await history(b)]).toEqual([['17.5', '20'], ['0', null]])
    expect(await parts(b)).toMatch(/NO GRADE$/) // Never 0 (3.4)
    expect(await student()).toEqual(before) // Hidden until the release (12.3)
  })

  it('one wrong value saves nothing, and names the field (4.4)', async () => {
    const { s, ids: [a, b] } = await school()
    for (const wrong of ['20.01', '21', '-1', '1.234', 'x', '1e1', '١٧٫٥٥٥']) {
      expect(await unchanged(() => save(s, [row(a, '5'), row(b, wrong)])), wrong)
        .toEqual({ success: false, error: 'grades.valueInvalid', field: b, params: { max: '20' } })
    }
  })

  it('the same request again saves nothing, and another saved grade is a conflict for all (4.9, 15.4)', async () => {
    const { s, ids: [a, b] } = await school()
    await saved(save(s, [row(a, '17.5')]))
    // After a lost answer
    expect(await unchanged(() => save(s, [row(a, '17.50')]))).toEqual({ success: true, data: answer({ [a]: '35/2' }) })
    expect(await unchanged(() => save(s, [row(a, '10'), row(b, '3')])))
      .toEqual({ success: true, data: { saved: false, conflicts: [{ id: a, value: '35/2' }] } })
    // Saving again: now the page knows the grade
    expect(await saved(save(s, [row(a, '10', '35/2'), row(b, '3')]))).toEqual(answer({ [a]: '10/1', [b]: '3/1' }))
  })

  it('another percentage: an old page is refused, and a scaled grade is no change (4.10, 5.2)', async () => {
    const { s, ids: [a] } = await school()
    await saved(save(s, [row(a, '17')]))
    await db.offering.update({ where: { id: s.c.o[A] }, data: { activitiesPercentage: '10' } })
    expect(await unchanged(() => save(s, [row(a, '18', '17/1')]))).toMatchObject(stale)
    expect(activitiesField(await factOf(a))).toEqual({ key: '17/2', text: '8.5' })
    expect(await unchanged(() => save(s, [row(a, '8.5', '17/2')], { percentage: '10' }))).toMatchObject({ success: true })
    // 17 of 20 is 28.3305 of 33.33, so two decimals cannot say it
    await db.offering.update({ where: { id: s.c.o[A] }, data: { activitiesPercentage: '33.33' } })
    expect(activitiesField(await factOf(a))).toEqual({ key: '56661/2000', text: '28.3' })
    await saved(save(s, [row(a, '28.33', '56661/2000')], { percentage: '33.33' }))
    expect(await history(a)).toEqual(['17', '28.33'])
    // 4.12
    await db.offering.update({ where: { id: s.c.o[A] }, data: { activitiesPercentage: '0' } })
    expect(await unchanged(() => save(s, [row(a, '0')], { percentage: '0' }))).toMatchObject({ error: 'grades.noActivities' })
    expect(await unchanged(() => save(s, [row(a, '1')], { percentage: '33.33' }))).toMatchObject(stale)
    expect(activitiesField(await factOf(a))).toEqual({ key: null, text: '' })
  })

  it('a released grade is refused by name, also for admin, and the others are saved (4.11, 7.1)', async () => {
    const { s, ids: [a, b] } = await school()
    await fill(s, s.students[0], A, 10, 20, '15')
    await release(s, a)
    for (const [ctx, value] of [[asTeacher(s.teacher), '7'], [asAdmin(s.admin), '8']] as const) {
      const { data, entries } = await entriesOf(() => saved(save(s, [row(a, '20', '15/1'), row(b, value, null, '7/1')], { ctx })))
      expect(data).toEqual(answer({ [b]: `${value}/1` }, [{ id: a, name: await nameOf(s.students[0].id) }]))
      expect(entries).toHaveLength(1)
    }
    expect(await history(a)).toEqual(['15'])
  })

  it('only for admin and a teacher with an open assignment, and for students of the offering (4.2, 14.2)', async () => {
    const { s, ids: [a, b] } = await school()
    const { s: other, ids: [foreign] } = await school(1)
    const student = { ...asTeacher(s.students[0].id), actor: { id: s.students[0].id, role: 'STUDENT' as const } }
    for (const ctx of [asTeacher(other.teacher), student]) {
      for (const offeringId of [s.c.o[A], randomUUID()]) {
        // The same answer for a good and a wrong request
        for (const grades of [[row(a, '5')], [row(foreign, 'x')]]) expect(await unchanged(() => save(s, grades, { ctx, offeringId }))).toMatchObject(forbidden)
      }
    }
    for (const id of [foreign, randomUUID()]) expect(await unchanged(() => save(s, [row(a, '5'), row(id, '5')]))).toMatchObject(stale)
    expect(await unchanged(() => save(s, [row(a, '5')], { ctx: asAdmin(s.admin), offeringId: randomUUID() }))).toMatchObject(stale)
    await saved(endMembership(at(s.admin, '2027-01-12'), { membershipId: s.students[1].membershipId, kind: 'LEFT', reason: 'x', endedOn: '2027-01-12' }))
    expect(await unchanged(() => save(s, [row(b, '5')]))).toMatchObject(stale)
    await failsWithItsAuditEntry(asTeacher(s.teacher), (ctx) => save(s, [row(a, '5')], { ctx }))
    await db.teacherAssignment.updateMany({ where: { teacherId: s.teacher }, data: { endedOn: new Date('2027-06-01'), endedById: s.admin } })
    expect(await unchanged(() => save(s, [row(a, '5')]))).toMatchObject(forbidden)
  })
})

describe('at the same moment', () => {
  it('two teachers: different students are both saved, the same student is a conflict (4.8, 4.9)', async () => {
    const { s, ids: [a, b] } = await school()
    const second = await user('TEACHER')
    await teach(s.c.o[A], second)
    const both = await Promise.all([save(s, [row(a, '1')]), save(s, [row(b, '2')], { ctx: asTeacher(second) })])
    expect(both.map((x) => x.success && x.data.saved && x.data.values)).toEqual([{ [a]: '1/1' }, { [b]: '2/1' }])
    const same = await Promise.all([save(s, [row(a, '3', '1/1')]), save(s, [row(a, '4', '1/1')], { ctx: asTeacher(second) })])
    expect(same.map((x) => x.success && x.data.saved).sort()).toEqual([false, true])
    expect(await history(a)).toHaveLength(2)
  })

  it('a release and a teacher: the released grade has the last activities grade (15.9)', async () => {
    for (let i = 0; i < 4; i++) {
      const { s, ids: [a] } = await school(1)
      await sit(s.students[0].id, s.exams[A].midterm, 20)
      await sit(s.students[0].id, s.exams[A].final, 20)
      await enter(s, a, ACTIVITIES, '5')
      const [released, typed] = await Promise.all([
        insist((confirmed) => releaseGrades(asAdmin(s.admin), { offerings: [{ offeringId: s.c.o[A], ready: [a] }], confirmed })),
        save(s, [row(a, '6', '5/1')]),
      ])
      expect(codes(released)).toBe('saved')
      const wasFirst = typed.success && typed.data.saved && typed.data.released.length === 0
      const entry = await db.auditLog.findFirstOrThrow({ where: { action: 'subject_grade_released', details: { path: ['enrollmentId'], equals: a } } })
      expect([entry.details, await history(a)]).toEqual([
        expect.objectContaining({ grade: wasFirst ? '86' : '85' }), wasFirst ? ['5', '6'] : ['5'],
      ])
    }
  })
})

describe('the route', () => {
  const HOST = 'site.example'
  let s: School
  let id: string
  beforeAll(async () => { ({ s, ids: [id] } = await school(1)) })
  beforeEach(clearCookies)
  const body = (changes: object = {}) => ({ percentage: '20', grades: [row(id, '5')], ...changes })
  async function send(content: unknown = body(), { offering = s.c.o[A], origin = `https://${HOST}` as string | null, type = 'application/json' } = {}) {
    const text = JSON.stringify(content)
    const headers = { host: HOST, 'content-type': type, 'content-length': String(Buffer.byteLength(text)), ...(origin && { origin }) }
    const request = new Request(`https://${HOST}/api/offerings/${offering}/activities`, { method: 'POST', headers, body: text })
    return POST(request, { params: Promise.resolve({ id: offering }) })
  }
  const read = async (...request: Parameters<typeof send>) => {
    const response = await send(...request)
    return { status: response.status, body: await response.json() }
  }

  it('refuses another origin, a visitor, a student and a teacher of others', async () => {
    for (const who of [null, s.teacher]) {
      if (who) await logIn(who)
      for (const origin of ['https://evil.example', null]) {
        expect(await unchanged(() => read(body(), { origin }))).toEqual({ status: 403, body: forbidden })
      }
    }
    clearCookies()
    expect(await unchanged(() => redirectOf(() => send()))).toBe('/login')
    await logIn(s.students[0].id)
    expect(await unchanged(() => read())).toEqual({ status: 403, body: forbidden })
    await logInAs('TEACHER')
    for (const offering of [s.c.o[A], randomUUID(), 'x']) expect(await unchanged(() => read(body(), { offering }))).toEqual({ status: 403, body: forbidden })
    await logInAs('ADMIN')
    for (const offering of [randomUUID(), 'x']) expect((await unchanged(() => read(body(), { offering }))).body).toMatchObject(stale)
  })

  it('refuses input that the form never sends', async () => {
    await logIn(s.teacher)
    const many = Array.from({ length: 501 }, () => row(randomUUID(), '5'))
    for (const wrong of [
      { grades: [] }, { grades: many }, { grades: [row(id, '5'), row(id, '6')] }, { grades: [row(id, '5'), row(id.toUpperCase(), '6')] },
      { grades: [row('x', '5')] }, { grades: [{ ...row(id, '5'), seen: [] }] }, { grades: [row(id, '5', '1', '2')] }, { grades: [row(id, '5', '5')] },
      { grades: [{ id, value: 5, seen: [null] }] }, { grades: [row(id, '0'.repeat(11))] }, { grades: [{ ...row(id, '5'), role: 'ADMIN' }] },
      { offeringId: s.c.o[A] }, { percentage: 20 }, { percentage: undefined }, { confirmed: [] },
    ]) expect((await unchanged(() => read(body(wrong)))).body, JSON.stringify(wrong).slice(0, 80)).toMatchObject(stale)
    expect((await unchanged(() => read(body(), { type: 'text/plain' }))).body).toMatchObject(stale)
  })

  it('saves for the teacher, and an unexpected error has no content', async () => {
    await logIn(s.teacher)
    const output = captureOutput()
    const broken = vi.spyOn(db, '$transaction').mockRejectedValueOnce(new Error(`broken ${id}`))
    const response = await send()
    broken.mockRestore()
    vi.restoreAllMocks()
    expect([response.status, await response.text()]).toEqual([500, ''])
    expect(output.join()).toContain('Saving activities grades failed')
    expect(output.join()).not.toContain(id)
    expect(await read()).toEqual({ status: 200, body: { success: true, data: answer({ [id]: '5/1' }) } })
    expect(await db.auditLog.findFirst({ where: { action: 'activities_grade_recorded', details: { path: ['enrollmentId'], equals: id } } }))
      .toMatchObject({ userId: s.teacher })
  })
})

import { clearCookies, redirectOf } from '../setup/next-mocks'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { changeSemesterRecitationAction, setRequiredHizbAction } from '@/app/actions/semester-recitations'
import { POST } from '@/app/api/classes/[id]/semester-recitations/route'
import type { RecitationResult, Semester } from '@/generated/prisma/enums'
import { type ChangeContext } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { changeSemesterRecitation, recordRecitations, setRequiredHizb, type RecitationsInput } from '@/lib/grades/recitations'
import { itIsAnAdminAction } from '../academics/action-checks'
import {
  at, codes, confirm, entriesOf, failsWithItsAuditEntry, klass, member, saved, tally, unchanged, user, year, type TestClass,
} from '../academics/world'
import { markAsMistake, teach } from '../lectures/world'
import { logIn, logInAs } from '../setup/log-in'

const START = '2024-09-01'
const TODAY = '2024-11-10'
const DAY = '2024-11-03'
const NOBODY = '00000000-0000-4000-8000-000000000000'
const HIZB = [1, 2]

let y: string
let c: TestClass
let admin: string
let teacher: string
beforeAll(async () => {
  y = await year(2024)
  c = await klass(y, 1, ['r@1', 'r@2'])
  admin = await user('ADMIN')
  teacher = await user('TEACHER')
  await teach(c.o['r@1'], teacher)
  for (const semester of ['FIRST', 'SECOND'] as const) {
    await saved(setRequiredHizb(at(admin, TODAY), { studyYear: 1, semester, seen: [], numbers: HIZB }))
  }
}, 60_000)

const teaching = (id = teacher, day = TODAY): ChangeContext => ({ ...at(id, day), actor: { id, role: 'TEACHER' } })
async function student(k = c, offerings = k.all) {
  const id = await user('STUDENT')
  await member(id, k, offerings, START)
  return id
}
const input = (ids: string[], changes: Partial<RecitationsInput> = {}): RecitationsInput => ({
  classId: c.id, semester: 'FIRST', recitedOn: DAY, hizb: HIZB,
  results: ids.map((studentId) => ({ studentId, result: 'PASSED' })), ...changes,
})
const rowsOf = (studentId: string) => db.semesterRecitation.findMany({
  where: { studentId }, orderBy: { createdAt: 'asc' },
  select: { semester: true, classId: true, studyYear: true, hizbNumbers: true, result: true, recordedById: true, cancelledAt: true },
})
const refuses = async (error: string, ctx: ChangeContext, wrong: RecitationsInput) =>
  expect(codes(await unchanged(() => recordRecitations(ctx, wrong)))).toBe(error)

describe('the required hizb', () => {
  const set = (numbers: number[], seen: number[], semester: Semester = 'FIRST') =>
    setRequiredHizb(at(admin, TODAY), { studyYear: 4, semester, seen, numbers })

  it('are numbers from 1 to 60, sorted and each once', async () => {
    for (const wrong of [[], [0], [61], [1.5], [-1, 2], [NaN]]) {
      expect(codes(await unchanged(() => set(wrong, [])))).toBe('semesterRecitation.hizbInvalid')
    }
    const { entries } = await entriesOf(() => saved(set([60, 1, 60], [])))
    expect(entries).toEqual([
      { userId: admin, action: 'recitation_hizb_changed', details: { studyYear: 4, semester: 'FIRST', old: [], new: [1, 60] } },
    ])
    expect(codes(await unchanged(() => set([1, 60], [])))).toBe('saved')
    expect(codes(await unchanged(() => set([5], [])))).toBe('academics.staleData')
    await saved(set([5], [1, 60]))
  })

  it('are saved by one of two admins at the same time, and only by an admin', async () => {
    const both = await Promise.all([set([7], [], 'SECOND'), set([8], [], 'SECOND')])
    expect(tally(both)).toEqual({ saved: 1, 'academics.staleData': 1 })
    expect(codes(await unchanged(() => setRequiredHizb(teaching(), { studyYear: 4, semester: 'FIRST', seen: [5], numbers: [6] }))))
      .toBe('auth.actionForbidden')
  })
})

describe('recording', () => {
  it('saves several students, with the class, the study year and the numbers of now', async () => {
    const [a, b] = [await student(), await student()]
    const results: RecitationsInput['results'] = [{ studentId: a, result: 'PASSED' }, { studentId: b, result: 'NOT_PASSED' }]
    const { data, entries } = await entriesOf(() => saved(recordRecitations(teaching(), input([], { results }))))
    expect(data).toEqual({ saved: [a, b], refused: [] })
    const row = { semester: 'FIRST', classId: c.id, studyYear: 1, hizbNumbers: HIZB, recordedById: teacher, cancelledAt: null }
    expect(await rowsOf(a)).toEqual([{ ...row, result: 'PASSED' }])
    expect(await rowsOf(b)).toEqual([{ ...row, result: 'NOT_PASSED' }])
    // The entries of one change have no order
    expect(entries).toHaveLength(2)
    for (const r of results) expect(entries).toContainEqual({
      userId: teacher, action: 'semester_recitation_recorded',
      details: { recitationId: expect.any(String), ...r, classId: c.id, academicYearId: y, semester: 'FIRST', hizb: HIZB, date: DAY },
    })
  })

  it('refuses a missing hizb, other numbers than the page showed, a future date and a semester that has not started', async () => {
    const without = await klass(y, 3, ['no hizb@1'])
    await refuses('semesterRecitation.hizbMissing', at(admin, TODAY), input([await student(without)], { classId: without.id, hizb: [] }))
    const s = await student()
    await refuses('academics.staleData', teaching(), input([s], { hizb: [1] }))
    await refuses('academics.recitationDateInvalid', teaching(), input([s], { recitedOn: '2024-11-11' }))
    await refuses('academics.staleData', at(admin, TODAY), input([s], { semester: 'SECOND' }))
    await failsWithItsAuditEntry(teaching(), (ctx) => recordRecitations(ctx, input([s])))
    await saved(recordRecitations(teaching(), input([s], { recitedOn: TODAY })))
  })

  it('refuses everything for one student whom the teacher does not teach in this semester', async () => {
    const mine = await student()
    const other = await klass(y, 1, ['foreign@1'])
    const ended = await student()
    await db.enrollment.updateMany({
      where: { studentId: ended },
      data: { endedOn: new Date('2024-10-01'), endKind: 'REMOVED', endActionId: (await db.studentAction.create({ data: { studentId: ended, createdAt: new Date() } })).id },
    })
    for (const id of [await student(other), await student(c, [c.o['r@2']]), ended, NOBODY]) {
      await refuses('auth.actionForbidden', teaching(), input([mine, id]))
    }
    await refuses('auth.actionForbidden', teaching(), input([mine], { classId: NOBODY }))
    await refuses('auth.actionForbidden', teaching(), input([]))
    await refuses('auth.actionForbidden', { ...at(mine, TODAY), actor: { id: mine, role: 'STUDENT' } }, input([mine]))
    await refuses('academics.staleData', at(admin, TODAY), input([mine], { classId: NOBODY }))
    await refuses('academics.staleData', at(admin, TODAY), input([mine, NOBODY]))

    const former = await user('TEACHER')
    const { id } = await teach(c.o['r@1'], former)
    await db.teacherAssignment.update({ where: { id }, data: { endedOn: new Date('2030-09-02'), endedById: admin } })
    await refuses('auth.actionForbidden', teaching(former), input([mine]))
    const ofSecond = await user('TEACHER')
    await teach(c.o['r@2'], ofSecond)
    await refuses('auth.actionForbidden', teaching(ofSecond), input([mine]))
  })

  it('takes the first of two results, saves the others, and accepts the same request again', async () => {
    const second = await user('TEACHER')
    await teach(c.o['r@1'], second)
    const [a, b, d] = [await student(), await student(), await student()]
    const name = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).fullName
    const answers = await Promise.all([
      saved(recordRecitations(teaching(), input([a, b]))),
      saved(recordRecitations(teaching(second), input([b, a, d]))),
    ])
    for (const id of [a, b, d]) expect(await rowsOf(id)).toHaveLength(1)
    const [one, two] = answers
    expect(one.saved.length + two.saved.length).toBe(3)
    const loser = one.saved.length === 0 ? one : two
    expect(loser.refused).toEqual(
      (loser === one ? [a, b] : [b, a]).map((id) => ({ id, name: expect.any(String) }))
    )
    expect(loser.refused[0].name).toBe(await name(loser.refused[0].id))

    const e = await student()
    await saved(recordRecitations(teaching(), input([e])))
    expect(await unchanged(() => saved(recordRecitations(teaching(), input([e]))))).toEqual({ saved: [e], refused: [] })
    const changed = input([], { results: [{ studentId: e, result: 'NOT_PASSED' }] })
    expect(await unchanged(() => saved(recordRecitations(teaching(), changed)))).toMatchObject({ saved: [], refused: [{ id: e }] })
    expect(await unchanged(() => saved(recordRecitations(teaching(second), input([e]))))).toMatchObject({ refused: [{ id: e }] })
  })

  it('belongs to the main class of that semester, after a transfer to the later one', async () => {
    const next = await klass(y, 1, ['next@1', 'next@2'])
    const moved = async (from: string) => {
      const s = await user('STUDENT')
      await member(s, c, c.all, START, { leftOn: '2024-10-20' })
      await member(s, next, next.all, from)
      return s
    }
    const LATE = '2025-03-01'
    const inFirst = await moved('2024-10-21')
    await refuses('academics.staleData', at(admin, LATE), input([inFirst]))
    await saved(recordRecitations(at(admin, LATE), input([inFirst], { classId: next.id })))

    const inSecond = await moved('2025-02-05')
    await refuses('academics.staleData', at(admin, LATE), input([inSecond], { classId: next.id }))
    await saved(recordRecitations(at(admin, LATE), input([inSecond])))
    await refuses('academics.staleData', at(admin, LATE), input([inSecond], { semester: 'SECOND' }))
    await saved(recordRecitations(at(admin, LATE), input([inSecond], { classId: next.id, semester: 'SECOND' })))
    expect((await rowsOf(inSecond)).map((r) => r.classId)).toEqual([c.id, next.id])

    // A class that was a mistake, and a class for one subject, are no main class
    const s = await student()
    const wrong = await member(s, next, next.all, '2024-10-21', { kind: 'SUBJECT_ONLY' })
    await refuses('academics.staleData', at(admin, LATE), input([s], { classId: next.id }))
    await markAsMistake(wrong.id)
    await saved(recordRecitations(at(admin, LATE), input([s])))
  })
})

describe('a change by admin', () => {
  type Change = Parameters<typeof changeSemesterRecitation>[1]
  async function recorded(): Promise<Change & { s: string }> {
    const s = await student()
    await saved(recordRecitations(teaching(), input([s])))
    const { id } = await db.semesterRecitation.findFirstOrThrow({ where: { studentId: s } })
    return { s, id, seen: { result: 'PASSED', recitedOn: DAY }, result: 'NOT_PASSED', recitedOn: '2024-11-04' }
  }
  const change = ({ id, seen, result, recitedOn }: Change, ctx = at(admin, TODAY)) =>
    changeSemesterRecitation(ctx, { id, seen, result, recitedOn })
  const history = (recitationId: string) => db.semesterRecitationChange.findMany({
    where: { recitationId }, orderBy: { createdAt: 'asc' },
    select: { oldResult: true, oldRecitedOn: true, cancelled: true, changedById: true },
  })

  it('keeps the old values, also when it is cancelled, and then a new result is possible', async () => {
    const r = await recorded()
    const first = await entriesOf(() => saved(change(r)))
    const details = { recitationId: r.id, studentId: r.s, classId: c.id }
    const now = { result: 'NOT_PASSED' as RecitationResult, recitedOn: '2024-11-04' }
    expect(first.entries).toEqual([
      { userId: admin, action: 'semester_recitation_changed', details: { ...details, old: r.seen, new: now } },
    ])
    expect(codes(await unchanged(() => change(r)))).toBe('saved')

    const cancel = { ...r, seen: now, result: null, recitedOn: now.recitedOn }
    const second = await entriesOf(() => saved(change(cancel)))
    expect(second.entries).toEqual([{ userId: admin, action: 'semester_recitation_cancelled', details: { ...details, old: now } }])
    expect(codes(await unchanged(() => change(cancel)))).toBe('saved')
    expect(codes(await unchanged(() => change({ ...r, seen: now })))).toBe('academics.staleData')
    expect(await history(r.id)).toEqual([
      { oldResult: 'PASSED', oldRecitedOn: new Date(DAY), cancelled: false, changedById: admin },
      { oldResult: 'NOT_PASSED', oldRecitedOn: new Date(now.recitedOn), cancelled: true, changedById: admin },
    ])
    expect(await saved(recordRecitations(teaching(), input([r.s])))).toEqual({ saved: [r.s], refused: [] })
    expect(await rowsOf(r.s)).toHaveLength(2)
  })

  it('refuses a teacher, an old page, a future date and an unknown entry', async () => {
    const r = await recorded()
    const wrong: [string, Change, ChangeContext?][] = [
      ['auth.actionForbidden', r, teaching()],
      ['academics.staleData', { ...r, seen: { result: 'NOT_PASSED', recitedOn: DAY } }],
      ['academics.staleData', { ...r, seen: { result: 'PASSED', recitedOn: '2024-11-01' } }],
      ['academics.recitationDateInvalid', { ...r, recitedOn: '2024-11-11' }],
      ['academics.staleData', { ...r, id: NOBODY }],
    ]
    for (const [error, x, ctx] of wrong) expect(codes(await unchanged(() => change(x, ctx)))).toBe(error)
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => change(r, ctx))
    const two = await Promise.all([change(r), change({ ...r, result: null })])
    expect(tally(two)).toEqual({ saved: 1, 'academics.staleData': 1 })
  })
})

it('W16: a class with a semester recitation or an entered grade cannot be a mistake without a warning', async () => {
  const mark = (membershipId: string) => (confirmed: string[]) => markAddedByMistake(at(admin, TODAY), { membershipId, confirmed })
  const make = async () => {
    const s = await user('STUDENT')
    return { s, ...(await member(s, c, c.all, START)) }
  }
  const recited = await make()
  await saved(recordRecitations(teaching(), input([recited.s])))
  await confirm('W16', mark(recited.id))

  const cancelled = await make()
  await saved(recordRecitations(teaching(), input([cancelled.s])))
  const { id } = await db.semesterRecitation.findFirstOrThrow({ where: { studentId: cancelled.s } })
  await saved(changeSemesterRecitation(at(admin, TODAY), { id, seen: { result: 'PASSED', recitedOn: DAY }, result: null, recitedOn: DAY }))
  expect(codes(await mark(cancelled.id)([]))).toBe('saved')

  const graded = await make()
  await db.enteredGrade.create({
    data: {
      enrollmentId: graded.enrollments[c.o['r@1']], offeringId: c.o['r@1'], number: 1, value: '12.5', outOf: '20', savedById: admin,
      savedAt: new Date(),
    },
  })
  await confirm('W16', mark(graded.id))
})

describe('the actions', () => {
  let id: string
  beforeAll(async () => {
    const s = await student()
    await saved(recordRecitations(teaching(), input([s])))
    id = (await db.semesterRecitation.findFirstOrThrow({ where: { studentId: s } })).id
  })
  const seen = { result: 'PASSED', recitedOn: DAY }
  const change = () => ({ id, seen, result: 'NOT_PASSED', recitedOn: DAY })
  describe('change', () => itIsAnAdminAction(changeSemesterRecitationAction, change, [
    { id: 'x' }, { result: 'EXCUSED' }, { result: undefined }, { recitedOn: '2024-02-30' }, { seen: { ...seen, x: 1 } }, { seen: null },
  ]))
  const hizb = () => ({ studyYear: 2, semester: 'FIRST', seen: [], numbers: [3] })
  describe('hizb', () => itIsAnAdminAction(setRequiredHizbAction, hizb, [
    { studyYear: 5 }, { semester: 'THIRD' }, { numbers: ['3'] }, { numbers: Array(61).fill(1) }, { seen: null },
  ]))
  it('save for an admin', async () => {
    clearCookies()
    await logInAs('ADMIN')
    expect(codes(await setRequiredHizbAction({ ...hizb(), numbers: [61] }))).toBe('semesterRecitation.hizbInvalid')
    expect(codes(await setRequiredHizbAction(hizb()))).toBe('saved')
    expect(codes(await changeSemesterRecitationAction(change()))).toBe('saved')
  })
})

describe('the route', () => {
  beforeEach(clearCookies)
  const HOST = 'site.example'
  const body = (ids: string[], changes: object = {}) => {
    const { semester, recitedOn, hizb, results } = input(ids)
    return { semester, recitedOn, hizb, results, ...changes }
  }
  async function send(content: unknown, { id = c.id, origin = `https://${HOST}` } = {}) {
    const text = JSON.stringify(content)
    const headers = { host: HOST, origin, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)) }
    const request = new Request(`https://${HOST}/api/classes/${id}/semester-recitations`, { method: 'POST', headers, body: text })
    const response = await POST(request, { params: Promise.resolve({ id }) })
    return { status: response.status, body: await response.json() }
  }
  const FORBIDDEN = { success: false, error: 'auth.actionForbidden' }
  const STALE = { success: false, error: 'academics.staleData' }

  it('refuses a foreign origin, a visitor, a student and a teacher of others', async () => {
    const s = await student()
    await logIn(teacher)
    expect(await unchanged(() => send(body([s]), { origin: 'https://evil.example' }))).toEqual({ status: 403, body: FORBIDDEN })
    clearCookies()
    expect(await unchanged(() => redirectOf(() => send(body([s]))))).toBe('/login')
    await logIn(s)
    expect(await unchanged(() => send(body([s])))).toEqual({ status: 403, body: FORBIDDEN })
    await logInAs('TEACHER')
    for (const id of [c.id, NOBODY, 'x']) expect((await unchanged(() => send(body([s]), { id }))).body).toEqual(FORBIDDEN)
  })

  it('refuses input that the page never sends, and saves for the teacher', async () => {
    const s = await student()
    await logIn(teacher)
    const row = { studentId: s, result: 'PASSED' }
    for (const wrong of [
      { results: [] }, { results: [row, row] }, { results: [{ ...row, studentId: 'x' }] }, { results: [{ ...row, result: 'x' }] },
      { semester: 'x' }, { recitedOn: '2024-13-01' }, { classId: c.id }, { hizb: [1.5] },
    ]) expect((await unchanged(() => send(body([s], wrong)))).body).toEqual(STALE)
    expect((await send(body([s]))).body).toEqual({ success: true, data: { saved: [s], refused: [] } })
  })
})

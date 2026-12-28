import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { changeMakeupAction, giveMakeupsAction, withdrawMakeupAction } from '@/app/actions/makeups'
import { db } from '@/lib/db'
import { changeMakeup, giveMakeups, updateExam, withdrawMakeup } from '@/lib/exams'
import { confirm, entriesOf, failsWithItsAuditEntry, fingerprints, klass, member, saved, unchanged, user, year } from '../academics/world'
import { logIn } from '../setup/log-in'
import { itIsAnExamAction } from './action-checks'
import {
  as, newExam, newMakeup, newRequest, NOVEMBER, publish, published, result, school, starts, T, type School,
} from './world'

const NOW = T('11-10T13:00') // After the exam, before the release
const RELEASED = T('11-12T08:00')
const DATES = { startsAt: T('11-15T09:00'), endsAt: T('11-15T12:00') }
const LATER = { startsAt: T('11-16T09:00'), endsAt: T('11-16T12:00') }
const text = ({ startsAt, endsAt }: typeof DATES) => ({ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() })
const admin = (s: School, now = NOW) => as(s.admin, 'ADMIN', now)
const teacher = (s: School, now = NOW) => as(s.teacher, 'TEACHER', now)
const makeupsOf = (examId: string) => db.examMakeup.findMany({ where: { examId }, orderBy: { createdAt: 'asc' } })
const ready = async (students = 2) => {
  const s = await school(students)
  await published(s, 1)
  return s
}
type Extra = { confirmed?: string[]; now?: Date; examId?: string; startsAt?: Date; endsAt?: Date }
const give = (s: School, studentIds: string[], { now, ...extra }: Extra = {}) =>
  giveMakeups(admin(s, now), { examId: s.midterm, studentIds, ...DATES, confirmed: [], ...extra })

describe('giveMakeups (11.2 to 11.5)', () => {
  it('gives each student an own makeup exam with an own entry', async () => {
    const s = await ready()
    const { data, entries } = await entriesOf(() => give(s, [...s.students, s.students[0]]))
    expect(data).toEqual({ success: true, data: { given: [...s.students].sort(), refused: [] } })
    const rows = await makeupsOf(s.midterm)
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row).toMatchObject({ ...DATES, withdrawnAt: null, createdById: s.admin, createdAt: NOW })
      const details = { examId: s.midterm, offeringId: s.offeringId, makeupId: row.id, studentId: row.studentId, ...text(DATES), request: false }
      expect(entries).toContainEqual({ userId: s.admin, action: 'makeup_granted', details })
    }
    expect(entries).toHaveLength(2)
    await failsWithItsAuditEntry(admin(s), (ctx) => withdrawMakeup(ctx, { makeupId: rows[0].id, confirmed: [] }))
    const other = await ready()
    await failsWithItsAuditEntry(admin(other), (ctx) => giveMakeups(ctx, { examId: other.midterm, studentIds: other.students, ...DATES, confirmed: [] }))
  })

  it('refuses a draft, a teacher, wrong dates and everyone who is not a student', async () => {
    const s = await ready()
    expect(result(await unchanged(() => give(s, s.students, { examId: s.final })))).toBe('academics.staleData')
    const byTeacher = () => giveMakeups(teacher(s), { examId: s.midterm, studentIds: s.students, ...DATES, confirmed: [] })
    expect(result(await unchanged(byTeacher))).toBe('auth.actionForbidden')
    for (const id of [s.teacher, randomUUID()]) expect(result(await unchanged(() => give(s, [s.students[0], id])))).toBe('academics.staleData')
    const cases = [
      [{ endsAt: DATES.startsAt }, 'exams.endBeforeStart'], [{ startsAt: T('11-09T09:00'), endsAt: NOW }, 'exams.endPassed'],
      [{ endsAt: T('11-15T09:59') }, 'exams.durationTooLong'],
    ] as const
    for (const [dates, error] of cases) expect(await unchanged(() => give(s, s.students, dates))).toEqual({ success: false, error, field: 'end' })
  })

  it('refuses a student who was never there, or only by mistake, and one whose makeup exam still runs', async () => {
    const s = await ready()
    const stranger = await user('STUDENT')
    const mistake = await user('STUDENT')
    const own = await klass(await year(2060), 1, ['خطأ@1'])
    const offeringId = own.all[0]
    const { id } = await member(mistake, own, [offeringId], '2060-09-01')
    const action = await db.studentAction.create({ data: { studentId: mistake, createdAt: NOW } })
    await db.classMembership.update({ where: { id }, data: { mistakeActionId: action.id } })
    const exam = await newExam(offeringId)
    await publish(exam)

    expect(await unchanged(() => give(s, [mistake], { examId: exam }))).toEqual({
      success: false, error: 'makeups.notEnrolled', field: undefined, refused: [{ id: mistake, error: 'makeups.notEnrolled' }],
    })
    // The others go on, and those who are refused are listed with their names
    const some = await give(s, [stranger, s.students[0]])
    const { fullName: name } = await db.user.findUniqueOrThrow({ where: { id: stranger } })
    expect(some).toEqual({ success: true, data: { given: [s.students[0]], refused: [{ studentId: stranger, name, error: 'makeups.notEnrolled' }] } })
    expect(result(await unchanged(() => give(s, [s.students[0]], LATER)))).toBe('makeups.stillOpen')
    expect(result(await unchanged(() => give(s, [stranger, s.students[0]])))).toMatch(/^makeups\./)
    // After its end, and after a withdrawal, another one is possible
    expect(result(await give(s, [s.students[0]], { ...LATER, now: new Date(DATES.endsAt.getTime() - 1) }))).toBe('makeups.stillOpen')
    await confirm('W30 W49', (confirmed) => give(s, [s.students[0]], { ...LATER, now: DATES.endsAt, confirmed }))
    await newMakeup(s, s.students[1], DATES.startsAt, DATES.endsAt, { withdrawnAt: NOW })
    expect(result(await give(s, [s.students[1]]))).toBe('W30 W49') // Not refused
    expect((await makeupsOf(s.midterm)).filter((m) => !m.withdrawnAt)).toHaveLength(2)
  })

  it('only one of two requests at the same time gives the makeup exam', async () => {
    const s = await ready()
    const all = await Promise.all([give(s, [s.students[0]]), give(s, [s.students[0]], LATER), give(s, [s.students[0]])])
    expect(all.map(result).sort()).toEqual(['makeups.stillOpen', 'makeups.stillOpen', 'saved'])
    expect(await makeupsOf(s.midterm)).toHaveLength(1)
  })

  it('W33, W34 and W9 under the name of the student, each in the own entry only', async () => {
    const s = await ready(3)
    const [a, b, c] = s.students
    await starts(s.midterm, a)
    const { id: endActionId } = await db.studentAction.create({ data: { studentId: b, createdAt: NOW } })
    const left = { endedOn: new Date('2026-11-05'), endKind: 'LEFT', endActionId } as const
    await db.enrollment.updateMany({ where: { studentId: b }, data: left })
    await db.classMembership.updateMany({ where: { studentId: b }, data: left })
    await db.user.update({ where: { id: c }, data: { deactivatedAt: NOW } })

    const outcome = await unchanged(() => give(s, s.students))
    if (!('warnings' in outcome)) throw new Error(result(outcome))
    const found = Object.fromEntries(outcome.warnings.map((g) => [g.student!.id, g.warnings.map((w) => w.code)]))
    expect(found).toEqual({ [a]: ['W33'], [b]: ['W34'], [c]: ['W9'] })
    // One more student is another question to admin
    expect(result(await unchanged(() => give(s, s.students, { confirmed: fingerprints(outcome).slice(1) })))).toBe('W33 W34 W9')
    const { entries } = await entriesOf(() => saved(give(s, s.students, { confirmed: fingerprints(outcome) })))
    for (const [studentId, code] of [[a, 'W33'], [b, 'W34'], [c, 'W9']]) {
      expect(entries).toContainEqual(expect.objectContaining({ details: expect.objectContaining({ studentId, warnings: [{ code, params: {} }] }) }))
    }
  })

  it('W30 after the release, and the results stay visible', async () => {
    const s = await ready()
    await confirm('W30 W49', (confirmed) => give(s, [s.students[0]], { now: RELEASED, confirmed }))
    expect((await db.exam.findUniqueOrThrow({ where: { id: s.midterm } })).releasedAt).toEqual(T('11-11T12:00'))
  })

  it('W32 when it does not end before the next semester, in both semesters (11.4)', async () => {
    const s = await ready()
    // Semester 2 starts on 2027-02-01, at midnight in Hebron
    const midnight = new Date('2027-01-31T22:00Z')
    const outcome = await unchanged(() => give(s, [s.students[0]], { endsAt: new Date(midnight.getTime() + 1) }))
    expect(outcome).toMatchObject({ warnings: [{ student: null, warnings: [{ code: 'W32', params: { date: '2027-02-01' } }] }] })
    expect(result(await give(s, [s.students[0]], { endsAt: midnight }))).toBe('saved')

    const own = await klass(await year(2070), 1, ['نحو@2'])
    const [first, second] = [await user('STUDENT'), await user('STUDENT')]
    for (const id of [first, second]) await member(id, own, own.all, '2070-09-01')
    const exam = await newExam(own.all[0], { type: 'ADDITIONAL' })
    await publish(exam)
    const long = { examId: exam, endsAt: new Date('2071-10-01T09:00Z') }
    expect(result(await give(s, [first], long))).toBe('saved') // The next year is not in the site yet
    await year(2071)
    expect(await unchanged(() => give(s, [second], long))).toMatchObject({ warnings: [{ warnings: [{ code: 'W32', params: { date: '2071-09-01' } }] }] })
  })

  it('accepts the request, also a rejected one and one with an older makeup exam (11.10)', async () => {
    const s = await ready(3)
    const [waiting, rejected, other] = s.students
    const [first, second, foreign] = [await newRequest(s, waiting), await newRequest(s, rejected), await newRequest(s, other)]
    await db.makeupRequest.update({
      where: { id: second }, data: { decision: 'REJECTED', note: 'ملاحظة خاصة', decidedAt: NOW, decidedById: s.admin },
    })
    const request = (id: string) => db.makeupRequest.findUniqueOrThrow({ where: { id }, include: { makeup: true } })
    const { entries } = await entriesOf(() => saved(give(s, [waiting, rejected])))
    expect(entries).toMatchObject([{ details: { request: true } }, { details: { request: true } }])
    expect(JSON.stringify(entries)).not.toMatch(/مرض|ملاحظة/)
    for (const id of [first, second]) {
      expect(await request(id)).toMatchObject({ decision: 'ACCEPTED', note: null, decidedAt: NOW, decidedById: s.admin, makeup: DATES })
    }
    expect((await request(foreign)).decision).toBeNull()

    const [row] = (await makeupsOf(s.midterm)).filter((m) => m.studentId === waiting)
    await saved(withdrawMakeup(admin(s), { makeupId: row.id, confirmed: [] }))
    expect((await request(first)).makeup).toMatchObject({ withdrawnAt: NOW })
    await saved(give(s, [waiting], LATER))
    expect((await request(first)).makeup).toMatchObject({ ...LATER, withdrawnAt: null })
  })
})

describe('changeMakeup (11.12)', () => {
  const change = (s: School, makeupId: string, extra: Extra & { seen?: typeof DATES } = {}) => {
    const { now, ...rest } = extra
    return changeMakeup(admin(s, now), { makeupId, seen: DATES, ...LATER, confirmed: [], ...rest })
  }

  it('saves new dates once, and finds an old page', async () => {
    const s = await ready()
    const id = await newMakeup(s, s.students[0], DATES.startsAt, DATES.endsAt)
    const { data, entries } = await entriesOf(() => Promise.all([change(s, id), change(s, id)]))
    expect(data.map(result)).toEqual(['saved', 'saved'])
    expect(await makeupsOf(s.midterm)).toMatchObject([LATER])
    const details = { examId: s.midterm, offeringId: s.offeringId, makeupId: id, studentId: s.students[0], old: text(DATES), new: text(LATER) }
    expect(entries).toEqual([{ userId: s.admin, action: 'makeup_updated', details }])
    expect(result(await unchanged(() => change(s, id, { startsAt: DATES.startsAt })))).toBe('academics.staleData')
    await failsWithItsAuditEntry(admin(s), (ctx) => changeMakeup(ctx, { makeupId: id, seen: LATER, ...DATES, confirmed: [] }))
  })

  it('checks the dates. Only a new end must be in the future', async () => {
    const s = await ready()
    const id = await newMakeup(s, s.students[0], DATES.startsAt, DATES.endsAt)
    expect(result(await unchanged(() => change(s, id, { endsAt: LATER.startsAt })))).toBe('exams.endBeforeStart')
    expect(result(await unchanged(() => change(s, id, { startsAt: T('11-16T11:30') })))).toBe('exams.durationTooLong')
    expect(result(await unchanged(() => change(s, id, { startsAt: T('11-01T09:00'), endsAt: NOW })))).toBe('exams.endPassed')
    await confirm('W30', (confirmed) => change(s, id, { ...DATES, startsAt: T('11-15T08:00'), now: T('11-20T08:00'), confirmed }))
  })

  it('does not open an old one again beside a newer one', async () => {
    const s = await ready()
    const old = await newMakeup(s, s.students[0], DATES.startsAt, DATES.endsAt)
    await newMakeup(s, s.students[0], T('11-20T09:00'), T('11-20T12:00'))
    const open = { now: T('11-16T08:00'), startsAt: T('11-17T09:00'), endsAt: T('11-17T12:00') }
    expect(result(await unchanged(() => change(s, old, open)))).toBe('makeups.stillOpen')
    // That of another student does not matter
    const other = await newMakeup(s, s.students[1], DATES.startsAt, DATES.endsAt)
    expect(result(await change(s, other, open))).toBe('saved')
  })

  it('W29 after this student started this makeup exam, W30 and W32 as for a new one', async () => {
    const s = await ready()
    const [a, b] = [
      await newMakeup(s, s.students[0], DATES.startsAt, DATES.endsAt), await newMakeup(s, s.students[1], DATES.startsAt, DATES.endsAt),
    ]
    await starts(s.midterm, s.students[0], a)
    expect(result(await change(s, b))).toBe('saved')
    await confirm('W29 W32', (confirmed) => change(s, a, { endsAt: new Date('2027-02-01T09:00Z'), confirmed }))
  })
})

describe('withdrawMakeup (11.12)', () => {
  it('withdraws once, with W36 after the start', async () => {
    const s = await ready()
    const id = await newMakeup(s, s.students[0], DATES.startsAt, DATES.endsAt)
    await starts(s.midterm, s.students[0]) // The exam itself, not the makeup exam
    expect(result(await unchanged(async () => withdrawMakeup(teacher(s), { makeupId: id, confirmed: [] })))).toBe('auth.actionForbidden')
    await starts(s.midterm, s.students[0], id)
    const { entries } = await entriesOf(() => confirm('W36', (confirmed) => withdrawMakeup(admin(s), { makeupId: id, confirmed })))
    const details = { examId: s.midterm, offeringId: s.offeringId, makeupId: id, studentId: s.students[0], warnings: [{ code: 'W36', params: {} }] }
    expect(entries).toEqual([{ userId: s.admin, action: 'makeup_withdrawn', details }])
    expect(result(await unchanged(() => withdrawMakeup(admin(s), { makeupId: id, confirmed: [] })))).toBe('saved')
    expect(result(await unchanged(() => changeMakeup(admin(s), { makeupId: id, seen: DATES, ...LATER, confirmed: [] })))).toBe('academics.staleData')
  })
})

it('new dates of the exam do not move its makeup exams (11.13), and a cancelled exam takes no change (10.9)', async () => {
  const s = await ready()
  const id = await newMakeup(s, s.students[0], DATES.startsAt, DATES.endsAt)
  const seen = { ...NOVEMBER, name: null, shuffleQuestions: false, shuffleOptions: false }
  await saved(updateExam(admin(s), { examId: s.midterm, seen, wanted: { ...seen, endsAt: T('11-20T12:00') }, confirmed: [] }))
  expect(await makeupsOf(s.midterm)).toMatchObject([DATES])
  await db.exam.update({ where: { id: s.midterm }, data: { cancelledAt: NOW } })
  for (const run of [
    () => give(s, [s.students[1]]), () => withdrawMakeup(admin(s), { makeupId: id, confirmed: [] }),
    () => changeMakeup(admin(s), { makeupId: id, seen: DATES, ...LATER, confirmed: [] }),
  ]) expect(result(await unchanged<Awaited<ReturnType<typeof give>> | Awaited<ReturnType<typeof changeMakeup>>>(run))).toBe('academics.staleData')
})

const field = (day: string, time: string) => ({ day, time })
const period = { start: field('2098-01-10', '09:00'), end: field('2098-01-10', '12:00') }
const EMPTY = field('', '')

describe('giveMakeupsAction', () => {
  itIsAnExamAction(giveMakeupsAction, async (s) => {
    await published(s, 1)
    return { examId: s.midterm, studentIds: s.students, period, confirmed: [] }
  }, {
    target: 'examId', teacher: false,
    wrong: [{ studentIds: [] }, { studentIds: Array.from({ length: 101 }, () => randomUUID()) }, { studentIds: ['x'] }, { period: { start: 1 } }],
  })

  it('needs both dates, as times in Hebron', async () => {
    const s = await ready()
    await logIn(s.admin)
    const input = { examId: s.midterm, studentIds: [s.students[0]], confirmed: [] }
    for (const [name, wrong] of [['start', EMPTY], ['end', field('2098-01-10', '')]] as const) {
      const answer = await unchanged(() => giveMakeupsAction({ ...input, period: { ...period, [name]: wrong } }))
      expect(answer).toEqual({ success: false, error: 'lectures.timesRequired', field: name })
    }
    const first = await giveMakeupsAction({ ...input, period })
    expect(result(await giveMakeupsAction({ ...input, period, confirmed: fingerprints(first) }))).toBe('saved')
    expect(await makeupsOf(s.midterm)).toMatchObject([{ startsAt: new Date('2098-01-10T07:00Z'), endsAt: new Date('2098-01-10T10:00Z') }])
  })
})

const withMakeup = async (s: School) => {
  await published(s, 1)
  return newMakeup(s, s.students[0], new Date('2098-01-10T07:00Z'), new Date('2098-01-10T10:00Z'))
}
describe('changeMakeupAction', () => {
  const later = { start: field('2098-01-11', '09:00'), end: field('2098-01-11', '12:00') }
  itIsAnExamAction(changeMakeupAction, async (s) => ({ makeupId: await withMakeup(s), seen: period, period: later, confirmed: [] }), {
    target: 'makeupId', teacher: false, wrong: [{ seen: { start: EMPTY, end: EMPTY } }, { studentId: randomUUID() }],
  })
})
describe('withdrawMakeupAction', () => {
  itIsAnExamAction(withdrawMakeupAction, async (s) => ({ makeupId: await withMakeup(s), confirmed: [] }), { target: 'makeupId', teacher: false })
})

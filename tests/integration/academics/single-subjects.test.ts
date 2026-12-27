import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { enrollInSubjectAction } from '@/app/actions/student-record'
import { enrollInSubject, type SingleSubject } from '@/lib/academics'
import { db } from '@/lib/db'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, countingOf, enrollmentsOf, entriesOf, failsWithItsAuditEntry, klass, member, membershipsOf,
  saved, unchanged, user, year, type TestClass,
} from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const TODAY = '2030-10-01' // In semester 1
const FEBRUARY = '2031-02-10' // Semester 1 has ended

let admin: string
let thisYear: string
let nextYear: string
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
  nextYear = await year(2031)
})

type Options = Partial<SingleSubject> & { today?: string; confirmed?: string[] }

/** `key` is a subject of the class, for example 'فقه@1' */
const enroll = (studentId: string, c: TestClass, key: string, { today = TODAY, confirmed = [], ...input }: Options = {}) =>
  enrollInSubject(at(admin, today), { studentId, classId: c.id, offeringId: c.o[key], ...input, confirmed })

describe('enrollInSubject', () => {
  it('gives a student without a class a subject-only membership, with one action and one audit entry', async () => {
    const c = await klass(thisYear, 2, ['فقه@1', 'حديث@1'])
    const s = await user('STUDENT')
    const { data, entries } = await entriesOf(() => saved(enroll(s, c, 'فقه@1', { countedStudyYear: 3 })))
    expect(await membershipsOf(s)).toEqual([`${c.name} SUBJECT_ONLY ${TODAY}`])
    expect(await enrollmentsOf(s)).toEqual([`${c.name} فقه@1 y3:ADMIN counts`])
    const enrollment = await db.enrollment.findUniqueOrThrow({
      where: { id: data.enrollmentId }, include: { startAction: true, membership: true },
    })
    expect(enrollment.startAction).toMatchObject({ studentId: s, recordedById: admin })
    expect(enrollment.membership).toMatchObject({
      startActionId: enrollment.startActionId, openedAt: enrollment.startAction.createdAt,
    })
    const details = {
      actionId: enrollment.startActionId, studentId: s, classId: c.id, offeringId: c.o['فقه@1'],
      enrollmentId: data.enrollmentId, countedStudyYear: 3, date: TODAY, warnings: [],
    }
    expect(entries).toEqual([{ userId: admin, action: 'enrollment_created', details }])
  })

  it('uses the open membership in the class, the main one first', async () => {
    const c = await klass(thisYear, 2, ['فقه@1', 'حديث@1', 'تفسير@1'])
    const s = await user('STUDENT')
    await saved(enroll(s, c, 'فقه@1', { countedStudyYear: 1 }))
    await saved(enroll(s, c, 'حديث@1', { countedStudyYear: 1 }))
    expect(await membershipsOf(s)).toEqual([`${c.name} SUBJECT_ONLY ${TODAY}`])
    const main = await member(s, c, [], START)
    const { enrollmentId } = await saved(enroll(s, c, 'تفسير@1'))
    const row = await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } })
    // A subject of the main class takes its year from the class (10.4)
    expect(row).toMatchObject({ membershipId: main.id, countedStudyYear: 2, countedYearSource: 'CLASS' })
  })

  it('works in several classes of any study year, beside a main membership (8.1, 8.4)', async () => {
    const main = await klass(thisYear, 1, ['فقه@1'])
    const [third, fourth] = [await klass(thisYear, 3, ['نحو@1']), await klass(thisYear, 4, ['سيرة@2'])]
    const s = await user('STUDENT')
    await member(s, main, main.all, START)
    await saved(enroll(s, third, 'نحو@1', { countedStudyYear: 3 }))
    await saved(enroll(s, fourth, 'سيرة@2', { countedStudyYear: 4 }))
    expect(await membershipsOf(s)).toEqual([
      `${main.name} MAIN ${START}`, `${third.name} SUBJECT_ONLY ${TODAY}`, `${fourth.name} SUBJECT_ONLY ${TODAY}`,
    ])
  })

  it('opens a new membership when the student had left the class', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const s = await user('STUDENT')
    await member(s, c, c.all, START, { kind: 'SUBJECT_ONLY', leftOn: '2030-09-20' })
    await saved(enroll(s, c, 'فقه@1', { countedStudyYear: 1 }))
    expect(await membershipsOf(s)).toHaveLength(2)
    expect(await countingOf(s)).toHaveLength(1)
  })

  it('takes the year of the first time for a repeat, and of the class for a subject left out', async () => {
    const first = await klass(thisYear, 1, ['فقه@1', 'حديث@1'])
    const again = await klass(nextYear, 2, ['فقه@1', 'حديث@1'])
    const s = await user('STUDENT')
    await member(s, first, [first.o['فقه@1']], START)
    const today = '2031-09-10'
    await saved(enroll(s, again, 'فقه@1', { today }))
    await saved(enroll(s, again, 'حديث@1', { today }))
    expect(await countingOf(s)).toEqual(
      [
        `${first.name} فقه@1 y1:CLASS counts`, `${again.name} فقه@1 y1:REPEAT counts`,
        `${again.name} حديث@1 y1:LEFT_OUT counts`,
      ].sort()
    )
  })
})

describe('refuses, and saves nothing', () => {
  it('no class, and a class that the subject does not serve (8.2)', async () => {
    const [c, other] = [await klass(thisYear, 1, ['فقه@1', 'حديث@1']), await klass(thisYear, 1, ['نحو@1'])]
    const s = await user('STUDENT')
    await db.classSubject.updateMany({ where: { offeringId: c.o['حديث@1'] }, data: { removedAt: new Date() } })
    const required = { success: false, error: 'academics.classRequired', field: 'classId' }
    expect(await unchanged(() => enroll(s, c, 'فقه@1', { classId: null }))).toEqual(required)
    expect(await unchanged(() => enroll(s, c, 'فقه@1', { classId: other.id }))).toEqual(required)
    expect(await unchanged(() => enroll(s, c, 'حديث@1'))).toEqual(required)
    expect(await unchanged(() => enroll(s, c, 'فقه@1', { offeringId: NOBODY }))).toEqual(required)
  })

  it('no counted year without a rule (10.5)', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const s = await user('STUDENT')
    expect(await unchanged(() => enroll(s, c, 'فقه@1'))).toEqual({
      success: false, error: 'academics.studyYearRequired', field: 'countedStudyYear',
    })
  })

  it('an account that is no student, and IDs that do not exist', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const [s, teacher] = [await user('STUDENT'), await user('TEACHER')]
    const year = { countedStudyYear: 1 } as const
    expect(codes(await unchanged(() => enroll(teacher, c, 'فقه@1', year)))).toBe('academics.notStudent')
    expect(codes(await unchanged(() => enroll(NOBODY, c, 'فقه@1', year)))).toBe('academics.staleData')
    expect(codes(await unchanged(() => enroll(s, c, 'فقه@1', { ...year, classId: NOBODY })))).toBe(
      'academics.staleData'
    )
  })

  it('an offering that the student has, active or completed, in any class (8.5)', async () => {
    const a = await klass(thisYear, 1, ['فقه@1'])
    const b = await klass(thisYear, 1, ['فقه@1'], a.o)
    const s = await user('STUDENT')
    await member(s, a, a.all, START)
    for (const today of [TODAY, FEBRUARY]) {
      const run = () => enroll(s, b, 'فقه@1', { countedStudyYear: 1, today })
      expect(codes(await unchanged(run))).toBe('academics.alreadyInOffering')
    }
  })

  it('without its audit entry', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const input = { studentId: await user('STUDENT'), classId: c.id, offeringId: c.all[0], confirmed: [] }
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => enrollInSubject(ctx, { ...input, countedStudyYear: 1 }))
  })
})

describe('warnings', () => {
  it('W1, W4, W8, W9 and W18 together, saved with the entry', async () => {
    const main = await klass(thisYear, 1, ['فقه@1', 'حديث@1', 'نحو@1'])
    const other = await klass(thisYear, 2, ['فقه@1', 'سيرة@1'])
    const s = await user('STUDENT')
    await member(s, main, main.all, START)
    await db.user.update({ where: { id: s }, data: { deactivatedAt: new Date() } })
    const run = (confirmed: string[]) =>
      enroll(s, other, 'فقه@1', { today: FEBRUARY, countedStudyYear: 2, confirmed })
    const { entries } = await entriesOf(() => confirm('W1 W4 W8 W9', run))
    const subjects = ['حديث', 'فقه', 'فقه', 'نحو']
    const warnings = [
      { code: 'W1', params: { count: 4, semester: 'FIRST', subjects } }, { code: 'W8', params: { subject: 'فقه' } },
      { code: 'W4', params: { subject: 'فقه' } }, { code: 'W9', params: {} },
    ]
    expect(entries).toMatchObject([{ details: { warnings } }])
  })

  it('W18 when admin chooses another year than the rule', async () => {
    const first = await klass(thisYear, 1, ['فقه@1'])
    const again = await klass(nextYear, 2, ['فقه@1'])
    const s = await user('STUDENT')
    await member(s, first, first.all, START)
    const run = (confirmed: string[]) =>
      enroll(s, again, 'فقه@1', { today: '2031-09-10', countedStudyYear: 2, confirmed })
    const { entries } = await entriesOf(() => confirm('W18', run))
    expect(entries).toMatchObject([
      { details: { countedStudyYear: 2, warnings: [{ code: 'W18', params: { studyYear: 1 } }] } },
    ])
    expect(await countingOf(s)).toContain(`${again.name} فقه@1 y2:ADMIN counts`)
  })
})

describe('enrollInSubjectAction', () => {
  let c: TestClass
  let s: string
  beforeAll(async () => {
    c = await klass(await year(2026), 1, ['فقه@2'])
    s = await user('STUDENT')
  })
  const valid = () => ({ studentId: s, classId: c.id, offeringId: c.all[0], countedStudyYear: 1, confirmed: [] })
  itIsAnAdminAction(enrollInSubjectAction, valid, [
    { studentId: 'x' }, { classId: '' }, { offeringId: null }, { countedStudyYear: 5 }, { countedStudyYear: '1' },
    { countedYearSource: 'CLASS' },
  ])

  it('asks for the class and the year with their own messages, and saves', async () => {
    await logInAs('ADMIN')
    expect(codes(await enrollInSubjectAction({ ...valid(), classId: null }))).toBe('academics.classRequired')
    const { countedStudyYear: _, ...withoutYear } = valid()
    expect(codes(await enrollInSubjectAction(withoutYear))).toBe('academics.studyYearRequired')
    expect(refresh).not.toHaveBeenCalled()
    expect(codes(await enrollInSubjectAction(valid()))).toBe('saved')
    expect(refresh).toHaveBeenCalledOnce()
  })
})

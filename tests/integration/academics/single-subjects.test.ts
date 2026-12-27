import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { changeCountedYearAction, enrollInSubjectAction, replaceSubjectAction } from '@/app/actions/student-record'
import {
  changeCountedYear, enrollInSubject, replaceSubject, type SingleSubject, type StudyYear,
} from '@/lib/academics'
import { db } from '@/lib/db'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, countingOf, enrollmentsOf, entriesOf, failsWithItsAuditEntry, klass, member, membershipsOf,
  saved, tally, unchanged, user, year, type TestClass,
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

describe('replaceSubject (9.5)', () => {
  const setup = async () => {
    const main = await klass(thisYear, 1, ['فقه@1', 'حديث@1', 'نحو@1', 'سيرة@1'])
    const s = await user('STUDENT')
    const { enrollments } = await member(s, main, main.all.slice(0, 3), START)
    return { main, s, fiqh: enrollments[main.o['فقه@1']] }
  }
  const replace = (enrollmentId: string, c: TestClass, key: string, { today = TODAY, ...input }: Options & { reason?: string } = {}) =>
    replaceSubject(at(admin, today), {
      enrollmentId, reason: ' سبب ', classId: c.id, offeringId: c.o[key], confirmed: [], ...input,
    })

  it('saves both changes, without W1 for one of 3 subjects', async () => {
    const { main, s, fiqh } = await setup()
    const { data, entries } = await entriesOf(() => saved(replace(fiqh, main, 'سيرة@1')))
    expect(await enrollmentsOf(s)).toEqual(
      [
        `${main.name} فقه@1 y1:CLASS REMOVED ${TODAY}`, `${main.name} حديث@1 y1:CLASS counts`,
        `${main.name} نحو@1 y1:CLASS counts`, `${main.name} سيرة@1 y1:CLASS counts`,
      ].sort()
    )
    const details = (rest: object) => expect.objectContaining({ studentId: s, classId: main.id, date: TODAY, ...rest })
    expect(entries).toHaveLength(2)
    expect(entries).toContainEqual({
      userId: admin, action: 'enrollment_ended', details: details({ enrollmentId: fiqh, kind: 'REMOVED', reason: 'سبب' }),
    })
    expect(entries).toContainEqual({
      userId: admin, action: 'enrollment_created', details: details({ enrollmentId: data.enrollmentId, warnings: [] }),
    })
  })

  it('shows W1 only when the count of a semester rises', async () => {
    const { main, s, fiqh } = await setup()
    await member(s, await klass(thisYear, 2, []), [main.o['سيرة@1']], START, { kind: 'SUBJECT_ONLY' })
    const other = await klass(thisYear, 2, ['أصول@1', 'أصول@2'])
    // 4 subjects before and after
    const { enrollmentId } = await saved(replace(fiqh, other, 'أصول@1', { countedStudyYear: 2 }))
    // Semester 2 gets its first subject
    const second = await saved(replace(enrollmentId, other, 'أصول@2', { countedStudyYear: 2 }))
    await member(s, await klass(thisYear, 3, []), [other.o['أصول@1']], START, { leftOn: TODAY })
    const more = await klass(thisYear, 2, ['عقيدة@1'])
    expect(await countingOf(s)).toHaveLength(4)
    const run = (confirmed: string[]) =>
      replace(second.enrollmentId, more, 'عقيدة@1', { countedStudyYear: 2, confirmed })
    await confirm('W1', run)
  })

  it('shows W4 for each ended semester', async () => {
    const { main, fiqh } = await setup()
    const run = (confirmed: string[]) => replace(fiqh, main, 'سيرة@1', { today: FEBRUARY, confirmed })
    const { entries } = await entriesOf(() => confirm('W4 W4', run))
    expect(entries).toContainEqual(
      expect.objectContaining({
        action: 'enrollment_ended',
        details: expect.objectContaining({ warnings: [{ code: 'W4', params: { subject: 'فقه' } }] }),
      })
    )
  })

  it('keeps a subject-only membership with the same class, and ends an empty one', async () => {
    const [c, other] = [await klass(thisYear, 1, ['فقه@1', 'حديث@1']), await klass(thisYear, 1, ['نحو@1'])]
    const s = await user('STUDENT')
    const { enrollmentId } = await saved(enroll(s, c, 'فقه@1', { countedStudyYear: 1 }))
    const same = await saved(replace(enrollmentId, c, 'حديث@1', { countedStudyYear: 1 }))
    expect(await membershipsOf(s)).toEqual([`${c.name} SUBJECT_ONLY ${TODAY}`])
    await saved(replace(same.enrollmentId, other, 'نحو@1', { countedStudyYear: 1 }))
    expect(await membershipsOf(s)).toEqual([
      `${c.name} SUBJECT_ONLY ${TODAY} REMOVED ${TODAY}`, `${other.name} SUBJECT_ONLY ${TODAY}`,
    ])
  })

  it('saves nothing when one of the two is not possible', async () => {
    const { main, fiqh } = await setup()
    const other = await klass(thisYear, 1, ['أصول@1'])
    const answer = async (run: () => ReturnType<typeof replace>) => codes(await unchanged(run))
    expect(await answer(() => replace(fiqh, other, 'أصول@1'))).toBe('academics.studyYearRequired')
    expect(await answer(() => replace(fiqh, main, 'حديث@1'))).toBe('academics.alreadyInOffering')
    expect(await answer(() => replace(fiqh, main, 'فقه@1'))).toBe('academics.alreadyInOffering')
    expect(await answer(() => replace(fiqh, main, 'سيرة@1', { classId: null }))).toBe('academics.classRequired')
    expect(await answer(() => replace(fiqh, main, 'سيرة@1', { classId: other.id }))).toBe('academics.classRequired')
    expect(await answer(() => replace(fiqh, main, 'سيرة@1', { classId: NOBODY }))).toBe('academics.staleData')
    expect(await answer(() => replace(fiqh, main, 'سيرة@1', { reason: ' ' }))).toBe('academics.reasonRequired')
    expect(await answer(() => replace(NOBODY, main, 'سيرة@1'))).toBe('academics.staleData')
    const input = { enrollmentId: fiqh, reason: 'x', classId: main.id, offeringId: main.o['سيرة@1'], confirmed: [] }
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => replaceSubject(ctx, input))
  })

  it('happens once with parallel requests', async () => {
    const { main, s, fiqh } = await setup()
    const answers = await Promise.all([1, 2, 3].map(() => replace(fiqh, main, 'سيرة@1')))
    expect(tally(answers)).toEqual({ saved: 1, 'academics.staleData': 2 })
    expect(await countingOf(s)).toHaveLength(3)
  })
})

describe('changeCountedYear (10.6)', () => {
  const change = (enrollmentId: string, countedStudyYear: StudyYear, confirmed: string[] = [], today = TODAY) =>
    changeCountedYear(at(admin, today), { enrollmentId, countedStudyYear, confirmed })
  const rowOf = async (id: string) => {
    const row = await db.enrollment.findUniqueOrThrow({ where: { id } })
    return `y${row.countedStudyYear}:${row.countedYearSource}`
  }

  it('warns with W18, and the year of the class gets its source back', async () => {
    const c = await klass(thisYear, 2, ['فقه@1'])
    const s = await user('STUDENT')
    const id = (await member(s, c, c.all, START)).enrollments[c.o['فقه@1']]
    const { entries } = await entriesOf(() => confirm('W18', (confirmed) => change(id, 1, confirmed)))
    expect(await rowOf(id)).toBe('y1:ADMIN')
    const { id: actionId } = await db.studentAction.findFirstOrThrow({
      where: { studentId: s }, orderBy: { createdAt: 'desc' },
    })
    const details = {
      actionId, studentId: s, classId: c.id, offeringId: c.o['فقه@1'], enrollmentId: id, date: TODAY,
      old: { countedStudyYear: 2, countedYearSource: 'CLASS' }, new: { countedStudyYear: 1, countedYearSource: 'ADMIN' },
      warnings: [{ code: 'W18', params: { studyYear: 2 } }],
    }
    expect(entries).toEqual([{ userId: admin, action: 'enrollment_study_year_changed', details }])
    // The same request again changes nothing, and asks nothing
    expect(codes(await unchanged(() => change(id, 1)))).toBe('saved')
    expect(codes(await change(id, 2))).toBe('saved')
    expect(await rowOf(id)).toBe('y2:CLASS')
    expect(codes(await unchanged(() => change(id, 2)))).toBe('saved')
  })

  it('knows the rules for a repeat and for a subject left out, without the enrollment itself', async () => {
    const first = await klass(thisYear, 1, ['فقه@1', 'حديث@1'])
    const again = await klass(nextYear, 2, ['فقه@1', 'حديث@1'])
    const s = await user('STUDENT')
    await member(s, first, [first.o['فقه@1']], START)
    const single = { kind: 'SUBJECT_ONLY', source: 'ADMIN', studyYear: 3 } as const
    const { enrollments } = await member(s, again, again.all, '2031-09-01', single)
    const today = '2031-09-10'
    for (const [key, source] of [['فقه@1', 'REPEAT'], ['حديث@1', 'LEFT_OUT']]) {
      const id = enrollments[again.o[key]]
      expect(codes(await change(id, 2, [], today))).toBe('W18')
      await saved(change(id, 1, [], today))
      expect(await rowOf(id)).toBe(`y1:${source}`)
    }
  })

  it('gives no warning where admin had to choose the year', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const { enrollmentId } = await saved(enroll(await user('STUDENT'), c, 'فقه@1', { countedStudyYear: 1 }))
    expect(codes(await change(enrollmentId, 4))).toBe('saved')
    expect(await rowOf(enrollmentId)).toBe('y4:ADMIN')
  })

  it('works for an ended enrollment, but not for an unknown ID or without the audit entry', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const { enrollments } = await member(await user('STUDENT'), c, c.all, START, { leftOn: TODAY, source: 'ADMIN' })
    const [id] = Object.values(enrollments)
    await confirm('W18', (confirmed) => change(id, 2, confirmed))
    expect(codes(await unchanged(() => change(NOBODY, 2)))).toBe('academics.staleData')
    const input = { enrollmentId: id, countedStudyYear: 1 as const, confirmed: [] }
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => changeCountedYear(ctx, input))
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

describe('the actions for one enrollment', () => {
  let c: TestClass
  let enrollmentId: string
  beforeAll(async () => {
    c = await klass(await year(2027), 1, ['فقه@2', 'حديث@2'])
    const s = await user('STUDENT')
    enrollmentId = (await member(s, c, [c.o['فقه@2']], '2026-09-01')).enrollments[c.o['فقه@2']]
  })

  describe('changeCountedYearAction', () => {
    const valid = () => ({ enrollmentId, countedStudyYear: 1, confirmed: [] })
    itIsAnAdminAction(changeCountedYearAction, valid, [
      { enrollmentId: 'x' }, { countedStudyYear: 0 }, { countedStudyYear: null }, { source: 'CLASS' },
    ])
    it('saves', async () => {
      await logInAs('ADMIN')
      expect(codes(await changeCountedYearAction({ ...valid(), countedStudyYear: 2 }))).toBe('W18')
      expect(codes(await changeCountedYearAction(valid()))).toBe('saved')
      expect(refresh).toHaveBeenCalledOnce()
    })
  })

  describe('replaceSubjectAction', () => {
    const valid = () => ({ enrollmentId, reason: 'x', classId: c.id, offeringId: c.o['حديث@2'], confirmed: [] })
    itIsAnAdminAction(replaceSubjectAction, valid, [
      { enrollmentId: 'x' }, { reason: 'x'.repeat(501) }, { classId: 'x' }, { offeringId: '' }, { countedStudyYear: 5 },
      { endedOn: '2026-10-01' },
    ])
    it('saves', async () => {
      await logInAs('ADMIN')
      expect(codes(await replaceSubjectAction(valid()))).toBe('saved')
      expect(refresh).toHaveBeenCalledOnce()
    })
  })
})

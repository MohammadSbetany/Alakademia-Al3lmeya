import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { toColumn } from '@/lib/academics/calendar'
import { offeringAccess, subjectsByClass } from '@/lib/academics/access'
import { addStudents, transferStudent } from '@/lib/academics/main-membership'
import { endMembership, markAddedByMistake, recordYearResult, undoMembership } from '@/lib/academics/corrections'
import { enrollInSubject } from '@/lib/academics/single-subjects'
import { endEnrollment, undoEnrollment } from '@/lib/academics/single-endings'
import { earlierEnrollments, enrollmentStatus, leftOutSubjects } from '@/lib/academics/rules'
import { loadStudents } from '@/lib/academics/state'
import { at, codes, confirm, klass, main, rows, subject, user, year } from './world'

// Semester 1: September 1 to January 15. Semester 2: February 1 to June 30
const years: Record<number, string> = {}
const Y = async (y: number) => (years[y] ??= await year(y))
const load = async (id: string) => (await loadStudents(db, [id])).get(id)!
const statuses = async (id: string, today: string) => {
  const s = await load(id)
  return Object.fromEntries(s.enrollments.map((e) =>
    [`${s.memberships.find((m) => m.id === e.membershipId)!.class.name} ${e.offering.subject}`, `${enrollmentStatus(s, e, today)}${e.endedOn ? ` ${e.endedOn}` : ''}`]))
}
const counts = async (s: string) => (await rows(s)).filter((r) => / counts/.test(r))
type K = Awaited<ReturnType<typeof klass>>
async function student(admin: string, a: K, day = '2030-09-01') {
  const s = await user('STUDENT')
  await confirm('saved', (confirmed) => addStudents(at(admin, day), { classId: a.id, studentIds: [s], offeringIds: a.all, confirmed }))
  return s
}
const leave = (admin: string, today: string, membershipId: string, endedOn: string) =>
  endMembership(at(admin, today), { membershipId, kind: 'LEFT', reason: 'سفر', endedOn })
const link = (a: K, offeringId: string, data: object) => db.classSubject.updateMany({ where: { classId: a.id, offeringId }, data })

describe('P1: leaving', () => {
  it.each([
    ['2030-12-01', 'ENDED 2030-12-01', 'ENDED 2030-12-01'],
    ['2031-01-14', 'ENDED 2031-01-14', 'ENDED 2031-01-14'],
    ['2031-01-15', 'COMPLETED', 'ENDED 2031-01-15'],
    ['2031-01-20', 'COMPLETED', 'ENDED 2031-01-20'],
    ['2031-02-10', 'COMPLETED', 'ENDED 2031-02-10'],
  ])('left on %s, recorded on February 10, and the undo gives everything back', async (day, first, second) => {
    const admin = await user('ADMIN'), a = await klass(await Y(2030), 1, ['فقه@1', 'تفسير@2'])
    const s = await student(admin, a), before = await counts(s), { id } = await main(s, a.id)
    expect(codes(await leave(admin, '2031-02-10', id, day))).toBe('saved')
    expect(await statuses(s, '2031-02-10')).toEqual({ [`${a.name} فقه`]: first, [`${a.name} تفسير`]: second })
    expect(await statuses(s, '2031-08-01')).toEqual({ [`${a.name} فقه`]: first, [`${a.name} تفسير`]: second })
    await confirm('saved', (confirmed) => undoMembership(at(admin, '2031-02-11'), { membershipId: id, confirmed }))
    expect(await counts(s)).toEqual(before)
    expect(await statuses(s, '2031-02-11')).toEqual({ [`${a.name} فقه`]: 'COMPLETED', [`${a.name} تفسير`]: 'ACTIVE' })
  })

  it('left on the last day of the semester, recorded on that day: completed at once', async () => {
    const admin = await user('ADMIN'), a = await klass(await Y(2030), 1, ['فقه@1']), s = await student(admin, a)
    expect(await statuses(s, '2031-01-15')).toEqual({ [`${a.name} فقه`]: 'ACTIVE' })
    expect(codes(await leave(admin, '2031-01-15', (await main(s, a.id)).id, '2031-01-15'))).toBe('saved')
    expect(await statuses(s, '2031-01-15')).toEqual({ [`${a.name} فقه`]: 'COMPLETED' })
  })

  it('a later change of the semester dates changes nothing for a student who left', async () => {
    const y = await year(2050), admin = await user('ADMIN'), a = await klass(y, 1, ['فقه@1'])
    const [stays, late, early] = [await student(admin, a, '2050-09-01'), await student(admin, a, '2050-09-01'), await student(admin, a, '2050-09-01')]
    await leave(admin, '2051-01-20', (await main(late, a.id)).id, '2051-01-20')
    await leave(admin, '2051-01-20', (await main(early, a.id)).id, '2051-01-10')
    const move = (d: string) => db.academicYear.update({ where: { id: y }, data: { semester1End: toColumn(d) } })
    const all = async () => Promise.all([stays, late, early].map(async (s) => Object.values(await statuses(s, '2051-01-25'))[0]))
    expect(await all()).toEqual(['COMPLETED', 'COMPLETED', 'ENDED 2051-01-10'])
    await move('2051-01-31')
    expect(await all()).toEqual(['ACTIVE', 'COMPLETED', 'ENDED 2051-01-10'])
    await move('2051-01-05')
    expect(await all()).toEqual(['COMPLETED', 'COMPLETED', 'ENDED 2051-01-10'])
  })

  it('left late, then another class with a past start: no repeat, no false W1, and the undo shows the real number', async () => {
    const admin = await user('ADMIN'), a = await klass(await Y(2030), 1, ['فقه@1', 'تفسير@1', 'حديث@1'])
    const b = await klass(await Y(2030), 1, ['فقه@1', 'تفسير@1', 'حديث@1'])
    const next = await klass(await Y(2031), 1, ['فقه@1'])
    const s = await student(admin, a), { id } = await main(s, a.id)
    await leave(admin, '2031-02-10', id, '2030-12-01')
    expect(earlierEnrollments(await load(s), { ...(await load(s)).enrollments[0].offering, year: { id: 'x', startDate: '2031-09-01', semesterEnd: { FIRST: '', SECOND: '' } } }, '2031-10-01')).toEqual([])
    await confirm('W4 W4 W4', (confirmed) => addStudents(at(admin, '2031-02-10'), { classId: b.id, studentIds: [s], offeringIds: b.all, startedOn: '2030-12-05', confirmed }))
    expect(Object.values(await statuses(s, '2031-02-10')).sort()).toEqual(['COMPLETED', 'COMPLETED', 'COMPLETED', ...Array(3).fill('ENDED 2030-12-01')])
    const r = await undoMembership(at(admin, '2031-02-12'), { membershipId: id, confirmed: [] })
    expect(codes(r)).toBe('W1 W10 W8 W8 W8')
    expect(r).toMatchObject({ warnings: [{ warnings: expect.arrayContaining([expect.objectContaining({ code: 'W1', params: expect.objectContaining({ count: 6 }) })]) }] })
    void next
  })

  it('an enrollment that started after the chosen day ends on its own start day', async () => {
    const admin = await user('ADMIN'), a = await klass(await Y(2030), 1, ['فقه@1', 'سيرة@2']), s = await user('STUDENT')
    await confirm('saved', (confirmed) => addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [s], offeringIds: [a.o['فقه@1']], confirmed }))
    await confirm('saved', (confirmed) => enrollInSubject(at(admin, '2031-01-05'), { studentId: s, offeringId: a.o['سيرة@2'], classId: a.id, confirmed }))
    await leave(admin, '2031-02-10', (await main(s, a.id)).id, '2030-12-01')
    expect(await statuses(s, '2031-02-10')).toEqual({ [`${a.name} فقه`]: 'ENDED 2030-12-01', [`${a.name} سيرة`]: 'ENDED 2031-01-05' })
  })

  it('a subject removed from the class between the chosen day and the recording comes back as it was', async () => {
    const admin = await user('ADMIN'), a = await klass(await Y(2030), 1, ['فقه@1', 'تفسير@2']), s = await student(admin, a), { id } = await main(s, a.id)
    await link(a, a.o['فقه@1'], { removedAt: new Date('2031-02-01T09:00:00Z') }) // Completed by then, so 5.14 kept it
    await leave(admin, '2031-02-10', id, '2030-12-01')
    const { gone } = await confirm('saved', (confirmed) => undoMembership(at(admin, '2031-02-12'), { membershipId: id, confirmed }))
    expect(gone).toEqual([])
    expect(await statuses(s, '2031-02-12')).toEqual({ [`${a.name} فقه`]: 'COMPLETED', [`${a.name} تفسير`]: 'ACTIVE' })
  })

  it('a mark by mistake and a result on top of a late leaving keep what ended', async () => {
    const admin = await user('ADMIN'), a = await klass(await Y(2030), 1, ['فقه@1', 'تفسير@2']), s = await student(admin, a), { id } = await main(s, a.id)
    await leave(admin, '2031-02-10', id, '2031-01-20')
    const left = { [`${a.name} فقه`]: 'COMPLETED', [`${a.name} تفسير`]: 'ENDED 2031-01-20' }
    await confirm('saved', (confirmed) => markAddedByMistake(at(admin, '2031-02-11'), { membershipId: id, confirmed }))
    expect(await counts(s)).toEqual([])
    await confirm('saved', (confirmed) => undoMembership(at(admin, '2031-02-12'), { membershipId: id, confirmed }))
    expect(await statuses(s, '2031-02-12')).toEqual(left)
    await confirm('W13 W14', (confirmed) => recordYearResult(at(admin, '2031-02-13'), { membershipId: id, result: 'STAYED', confirmed }))
    expect(await statuses(s, '2031-02-13')).toEqual(left)
  })
})

describe('P1: transfer', () => {
  const classes = async () => {
    const y = await Y(2030)
    const a = await klass(y, 1, ['فقه@1', 'تفسير@1', 'حديث@1', 'عقيدة@2'])
    const b = await klass(y, 2, ['فقه@1', 'تفسير@1', 'نحو@1', 'عقيدة@2'], { 'فقه@1': a.o['فقه@1'], 'عقيدة@2': a.o['عقيدة@2'] })
    return { a, b }
  }

  it('on December 1, recorded on February 10: semester 1 belongs to the new class, without a false W1', async () => {
    const admin = await user('ADMIN'), { a, b } = await classes(), s = await student(admin, a), before = await counts(s), m = await main(s, a.id)
    await confirm('W4 W4', (confirmed) => transferStudent(at(admin, '2031-02-10'), { membershipId: m.id, classId: b.id, offeringIds: [b.o['نحو@1']], date: '2030-12-01', confirmed }))
    expect(await statuses(s, '2031-02-10')).toEqual({
      [`${b.name} فقه`]: 'COMPLETED', [`${a.name} تفسير`]: 'ENDED 2030-12-01', [`${b.name} تفسير`]: 'COMPLETED',
      [`${a.name} حديث`]: 'ENDED 2030-12-01', [`${b.name} نحو`]: 'COMPLETED', [`${b.name} عقيدة`]: 'ACTIVE',
    })
    expect((await db.enrollmentMove.findMany({ where: { fromMembershipId: m.id } })).map((x) => x.movedOn.toISOString().slice(0, 10))).toEqual(['2030-12-01', '2030-12-01'])
    expect(await offeringAccess(db, s, a.o['تفسير@1'])).toEqual({ status: 'LEFT', endedOn: '2030-12-01' })
    // The undo takes away what the transfer started, also the completed ones
    await confirm('W10', (confirmed) => undoMembership(at(admin, '2031-02-12'), { membershipId: m.id, confirmed }))
    expect(await counts(s)).toEqual(before)
  })

  it.each(['2031-01-15', '2031-02-10'])('on %s, recorded on February 10: semester 1 stays with the old class', async (date) => {
    const admin = await user('ADMIN'), { a, b } = await classes(), s = await student(admin, a), before = await counts(s), m = await main(s, a.id)
    await confirm('saved', (confirmed) => transferStudent(at(admin, '2031-02-10'), { membershipId: m.id, classId: b.id, offeringIds: [], date, confirmed }))
    expect(await statuses(s, '2031-02-10')).toEqual({
      [`${a.name} فقه`]: 'COMPLETED', [`${a.name} تفسير`]: 'COMPLETED', [`${a.name} حديث`]: 'COMPLETED', [`${b.name} عقيدة`]: 'ACTIVE',
    })
    await confirm('W10', (confirmed) => undoMembership(at(admin, '2031-02-12'), { membershipId: m.id, confirmed }))
    expect(await counts(s)).toEqual(before)
  })

  it('the same through W10 of adding, with the start date as the transfer date', async () => {
    const admin = await user('ADMIN'), { a, b } = await classes(), s = await student(admin, a)
    await confirm('W10', (confirmed) => addStudents(at(admin, '2031-02-10'), { classId: b.id, studentIds: [s], offeringIds: [], startedOn: '2031-01-20', confirmed }))
    expect((await statuses(s, '2031-02-10'))[`${a.name} تفسير`]).toBe('COMPLETED')
    const t = await student(admin, a)
    await confirm('W10', (confirmed) => addStudents(at(admin, '2031-02-10'), { classId: b.id, studentIds: [t], offeringIds: [], startedOn: '2031-01-14', confirmed }))
    expect((await statuses(t, '2031-02-10'))[`${a.name} تفسير`]).toBe('ENDED 2031-01-14')
  })

  it('the counted year follows the date too: what ended early is no repeat, what was completed is one', async () => {
    const admin = await user('ADMIN'), y = await Y(2030)
    const a = await klass(y, 1, ['فقه@1', 'تفسير@1'])
    const b = await klass(y, 2, ['فقه@1', 'فقه@2', 'تفسير@2'], { 'فقه@1': a.o['فقه@1'] })
    const source = async (today: string, date: string) => {
      const s = await student(admin, a)
      await confirm('saved', async (confirmed) => transferStudent(at(admin, today), { membershipId: (await main(s, a.id)).id, classId: b.id, offeringIds: [b.o['فقه@2'], b.o['تفسير@2']], date, confirmed }))
      return Object.fromEntries((await rows(s)).filter((r) => /2 y/.test(r)).map((r) => [r.split(' ')[2], r.split(' ')[3]]))
    }
    // تفسير of semester 1 ended early. فقه moved, and semester 1 is over: completed with the new class
    expect(await source('2031-02-10', '2030-12-01')).toEqual({ 'فقه2': 'y2:REPEAT', 'تفسير2': 'y2:CLASS' })
    expect(await source('2030-12-01', '2030-12-01')).toEqual({ 'فقه2': 'y2:CLASS', 'تفسير2': 'y2:CLASS' })
    expect(await source('2031-02-10', '2031-02-10')).toEqual({ 'فقه2': 'y1:REPEAT', 'تفسير2': 'y1:REPEAT' })
  })

  it('a subject that only the transfer started does not stay after the undo, also if the old class has it', async () => {
    const admin = await user('ADMIN'), { a, b } = await classes(), s = await user('STUDENT')
    await confirm('saved', (confirmed) => addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [s], offeringIds: [a.o['فقه@1']], confirmed }))
    const before = await counts(s), m = await main(s, a.id)
    await confirm('saved', (confirmed) => transferStudent(at(admin, '2030-11-01'), { membershipId: m.id, classId: b.id, offeringIds: [b.o['عقيدة@2']], confirmed }))
    await confirm('W10', (confirmed) => undoMembership(at(admin, '2030-11-02'), { membershipId: m.id, confirmed }))
    expect(await counts(s)).toEqual(before)
  })
})

describe('P1: single enrollments', () => {
  const end = (admin: string, today: string, enrollmentId: string, endedOn: string, confirmed: string[] = []) =>
    endEnrollment(at(admin, today), { enrollmentId, kind: 'REMOVED', reason: 'x', endedOn, confirmed })

  it('ends on the chosen day, also when it is completed today, and the undo gives it back', async () => {
    const admin = await user('ADMIN'), a = await klass(await Y(2030), 1, ['فقه@1', 'تفسير@2']), s = await student(admin, a), before = await counts(s)
    const e = (await load(s)).enrollments.find((x) => x.offering.subject === 'فقه')!
    await confirm('W4', (confirmed) => end(admin, '2031-02-10', e.id, '2030-12-01', confirmed))
    expect(await statuses(s, '2031-02-10')).toEqual({ [`${a.name} فقه`]: 'ENDED 2030-12-01', [`${a.name} تفسير`]: 'ACTIVE' })
    await confirm('saved', (confirmed) => undoEnrollment(at(admin, '2031-02-11'), { enrollmentId: e.id, confirmed }))
    expect(await counts(s)).toEqual(before)
    // Leaving later does not touch what had ended before, and the undo of the leaving does not open it
    await confirm('W4', (confirmed) => end(admin, '2031-02-12', e.id, '2030-12-01', confirmed))
    const { id } = await main(s, a.id)
    await leave(admin, '2031-02-13', id, '2031-02-13')
    expect(codes(await undoEnrollment(at(admin, '2031-02-14'), { enrollmentId: e.id, confirmed: [] }))).toBe('academics.staleData')
    await confirm('saved', (confirmed) => undoMembership(at(admin, '2031-02-14'), { membershipId: id, confirmed }))
    expect(await statuses(s, '2031-02-14')).toEqual({ [`${a.name} فقه`]: 'ENDED 2030-12-01', [`${a.name} تفسير`]: 'ACTIVE' })
  })

  it('8.10: the last one ends the subject-only membership, but not while a completed one is left', async () => {
    const admin = await user('ADMIN'), a = await klass(await Y(2030), 1, ['فقه@1', 'تفسير@2']), s = await user('STUDENT')
    for (const o of a.all) await confirm('saved', (confirmed) => enrollInSubject(at(admin, '2030-09-01'), { studentId: s, offeringId: o, classId: a.id, countedStudyYear: 1, confirmed }))
    const [first, second] = ['فقه', 'تفسير'].map((n) => n)
    const id = async (n: string) => (await load(s)).enrollments.find((x) => x.offering.subject === n)!.id
    await confirm('saved', async (confirmed) => end(admin, '2031-02-10', await id(second), '2031-01-20', confirmed))
    expect((await load(s)).memberships[0].endedOn).toBeNull() // فقه is completed
    await confirm('W4', async (confirmed) => end(admin, '2031-02-10', await id(first), '2030-12-01', confirmed))
    expect((await load(s)).memberships[0].endedOn).toBe('2030-12-01')
  })

  it('a moved enrollment cannot end before its membership in the new class started', async () => {
    const admin = await user('ADMIN'), a = await klass(await Y(2030), 1, ['فقه@1']), b = await klass(await Y(2030), 1, ['فقه@1'], { 'فقه@1': a.o['فقه@1'] })
    const s = await student(admin, a)
    await confirm('saved', async (confirmed) => transferStudent(at(admin, '2030-11-01'), { membershipId: (await main(s, a.id)).id, classId: b.id, offeringIds: [], confirmed }))
    const [e] = (await load(s)).enrollments
    expect(codes(await end(admin, '2030-11-10', e.id, '2030-10-31'))).toBe('academics.endDateInvalid')
    expect(codes(await end(admin, '2030-11-10', e.id, '2030-11-01'))).toBe('saved')
  })
})

describe('P3: a subject added after the year result', () => {
  it('is not left out, unless the result is withdrawn', async () => {
    const admin = await user('ADMIN'), a = await klass(await Y(2030), 1, ['فقه@1']), s = await student(admin, a), { id } = await main(s, a.id)
    await link(a, a.all[0], { createdAt: new Date('2030-08-01T00:00:00Z') })
    const add = async (name: string, createdAt: string) => {
      const subjectId = await subject(name)
      const o = await db.offering.create({ data: { subjectId, academicYearId: await Y(2030), semester: 'SECOND' } })
      await db.classSubject.create({ data: { classId: a.id, offeringId: o.id, subjectId, semester: 'SECOND', createdAt: new Date(createdAt) } })
    }
    const missing = async () => leftOutSubjects(await load(s)).map((l) => l.subject)
    await add('نحو', '2031-07-01T08:59:00Z')
    await confirm('saved', (confirmed) => recordYearResult(at(admin, '2031-07-01'), { membershipId: id, result: 'STAYED', confirmed })) // At 09:00
    await add('صرف', '2031-07-01T09:01:00Z') // On the same day, after the result
    expect(await missing()).toEqual(['نحو'])
    // A correction of the result does not move the moment
    await confirm('saved', (confirmed) => recordYearResult(at(admin, '2031-07-05'), { membershipId: id, result: 'PASSED', confirmed }))
    expect(await missing()).toEqual(['نحو'])
    const books = subjectsByClass(await load(s), []).length
    expect(books).toBe(2)
    await db.classMembership.update({ where: { id }, data: { result: null, resultAt: null, resultActionId: null } })
    expect((await missing()).sort()).toEqual(['صرف', 'نحو'].sort())
  })
})

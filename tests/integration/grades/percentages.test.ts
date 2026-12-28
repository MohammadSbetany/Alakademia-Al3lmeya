import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { ACTIVITIES, exactText, hundredths, subjectGrade } from '@/lib/grades'
import { changePassMark, changePercentages, type Shares } from '@/lib/grades/operations'
import { codes, confirm, entriesOf, failsWithItsAuditEntry, fingerprints, insist, klass, member, passed, saved, unchanged } from '../academics/world'
import { asAdmin, asTeacher, enter, factOf, fill, gradeExam, gradeSchool, release, type School } from './world'

const shares = (s: School, midterm: string, final: string, activities: string, others: Record<string, string> = {}): Shares => ({
  activities, exams: { [s.exams['a@1'].midterm]: midterm, [s.exams['a@1'].final]: final, ...others },
})
const usual = (s: School) => shares(s, '40', '40', '20')
const change = (s: School, seen: Shares, wanted: Shares, ctx = asAdmin(s.admin)) => (confirmed: string[]) =>
  changePercentages(ctx, { offeringId: s.c.o['a@1'], seen, wanted, confirmed })
/** The exact grade so far, and if it is final */
const grade = async (enrollmentId: string) => { const g = subjectGrade(await factOf(enrollmentId)); return [exactText(hundredths(g.value)), g.final] }
/** The entries of one change have no order */
const byAction = (entries: unknown[]) => (entries as { action: string }[]).toSorted((a, b) => (a.action < b.action ? -1 : 1))
async function finals(students = 1, keys = ['a@1'], start = 2026) {
  const s = await gradeSchool(students, keys, { start })
  for (const student of s.students) for (const key of keys) {
    await fill(s, student, key, 10, 20, '17')
    await release(s, student.e[key])
  }
  return s
}

describe('changePercentages', () => {
  it('accepts 0 to 100 with at most 2 decimals, and names the wrong field (2.3)', async () => {
    const s = await gradeSchool(0)
    const { midterm } = s.exams['a@1']
    for (const wrong of ['', ' ', '-1', '100.01', '101', '20.005', '1e1', 'abc', '4 0']) {
      expect(await unchanged(() => change(s, usual(s), shares(s, wrong, '40', '20'))([])), wrong).toMatchObject({ error: 'grades.percentageInvalid', field: midterm })
    }
    expect(await unchanged(() => change(s, usual(s), shares(s, '40', '40', '1.234'))([]))).toMatchObject({ error: 'grades.percentageInvalid', field: ACTIVITIES })
    await saved(change(s, usual(s), shares(s, '٣٣٫٣٣', '0', '100'))([]))
    expect(await db.exam.findUniqueOrThrow({ where: { id: midterm } }).then((x) => x.percentage.toString())).toBe('33.33')
  })

  it('is not for a demo or a cancelled exam, and works beside them', async () => {
    const s = await gradeSchool(0)
    const place = { admin: s.admin, offeringId: s.c.o['a@1'] }
    const demo = await gradeExam(place, 'DEMO', '0', '2026-10-10')
    const cancelled = await gradeExam(place, 'ADDITIONAL', '10', '2026-10-11')
    await db.exam.update({ where: { id: cancelled }, data: { cancelledAt: new Date('2026-10-12T09:00:00Z') } })
    for (const id of [demo, cancelled]) {
      const wrong = change(s, shares(s, '40', '40', '20', { [id]: '0' }), shares(s, '40', '30', '20', { [id]: '10' }))
      expect(await unchanged(() => wrong([]))).toMatchObject({ error: 'academics.staleData' })
    }
    await saved(change(s, usual(s), shares(s, '40', '30', '30'))([]))
  })

  it('saves a total that is not 100, without a dialog when no student sees a grade (2.4, 2.8)', async () => {
    const s = await gradeSchool(0)
    const { midterm } = s.exams['a@1']
    const { entries } = await entriesOf(() => saved(change(s, usual(s), shares(s, '30.5', '40', '20'))([])))
    expect(entries).toEqual([{ userId: s.admin, action: 'grade_percentages_changed', details: {
      offeringId: s.c.o['a@1'], old: { [midterm]: '40' }, new: { [midterm]: '30.5' }, total: '90.5', warnings: [],
    } }])
  })

  it('scales the grades, and 17 of 20 stays exact after several changes (2.7, 5.2)', async () => {
    const s = await gradeSchool()
    const id = s.students[0].e['a@1']
    await enter(s, id, ACTIVITIES, '17')
    let now = usual(s)
    for (const [share, expected] of [['30', '25.5'], ['33.33', '28.33'], ['0.01', '0'], ['0', '0'], ['7', '5.95'], ['20', '17']]) {
      const next = shares(s, '0', '0', share)
      await saved(insist(change(s, now, next))) // The student sees the 0 of the exams that nobody took
      now = next
      expect((await grade(id))[0], share).toBe(expected)
    }
    const { value } = subjectGrade(await factOf(id))
    expect(value).toEqual({ n: 17n, d: 1n })
  })

  it('counts for every class of the offering, with one entry for each final grade (2.9, 15.2)', async () => {
    const s = await finals()
    const other = await klass(s.yearId, 1, [`${s.tag}a@1`], { [`${s.tag}a@1`]: s.c.o['a@1'] })
    const second = await db.user.create({ data: { fullName: 'طالب من الصف الثاني', phoneNumber: '0599000001', idNumberHmac: `second-${s.tag}`, idNumberLast4: '0000', role: 'STUDENT' } })
    const { enrollments } = await member(second.id, other, [s.c.o['a@1']], '2026-09-01')
    const student = { id: second.id, membershipId: '', e: { 'a@1': enrollments[s.c.o['a@1']] } }
    await fill(s, student, 'a@1', 20, 20, '20')
    await release(s, student.e['a@1'])
    const first = s.students[0].e['a@1']
    expect([await grade(first), await grade(student.e['a@1'])]).toEqual([['77', true], ['100', true]])

    const { entries } = await entriesOf(() => confirm('W49', change(s, usual(s), shares(s, '20', '60', '20'))))
    expect([await grade(first), await grade(student.e['a@1'])]).toEqual([['87', true], ['100', true]])
    // The full grade stays the same, but its parts are others now, and the student sees them
    const w49 = [{ code: 'W49', params: { count: 2 } }]
    expect(entries).toHaveLength(2)
    expect(byAction(entries)).toMatchObject([
      { action: 'grade_percentages_changed', details: { total: '100', warnings: w49 } },
      { action: 'subject_grade_recalculated', details: { enrollmentId: first, classId: s.c.id, old: '77', new: '87', warnings: w49 } },
    ])
    expect(JSON.stringify(entries)).not.toContain('طالب')
  })

  it('0% leaves the part out and keeps its grade; back at 40% nothing is lost (2.6)', async () => {
    const s = await finals()
    const id = s.students[0].e['a@1']
    await confirm('W49 W50', change(s, usual(s), shares(s, '40', '0', '20')))
    expect(await grade(id)).toEqual(['37', true])
    await confirm('W49 W50', change(s, shares(s, '40', '0', '20'), usual(s)))
    expect(await grade(id)).toEqual(['77', true])
  })

  it('a part that counts now and has no grade makes the grade partial (W51, 7.3)', async () => {
    const s = await finals()
    const id = s.students[0].e['a@1']
    const extra = await gradeExam({ admin: s.admin, offeringId: s.c.o['a@1'] }, 'ADDITIONAL', '0', '2027-06-25')
    const with0 = shares(s, '40', '40', '20', { [extra]: '0' })
    const { entries } = await entriesOf(() => confirm('W49 W51', change(s, with0, shares(s, '40', '40', '10', { [extra]: '10' }))))
    expect(await grade(id)).toEqual(['68.5', false])
    expect(byAction(entries).map(({ action }) => action)).toEqual(['grade_percentages_changed', 'subject_grade_release_ended'])
  })

  it('refuses an old page, but not an equal value from it (2.7, AS 20.13)', async () => {
    const s = await gradeSchool(0)
    await saved(change(s, usual(s), shares(s, '30', '40', '30'))([]))
    const stale = { success: false, error: 'academics.staleData' }
    expect(await unchanged(() => change(s, usual(s), shares(s, '35', '40', '30'))([]))).toMatchObject(stale)
    // The same values: nothing to save and no entry (15.4), also as another text
    expect(await unchanged(() => change(s, usual(s), shares(s, '30.00', '٤٠', '30,0'))([]))).toEqual({ success: true, data: null })
    // Another exam than on the page, one of another offering, and a demo exam
    const now = shares(s, '30', '40', '30'), other = await gradeSchool()
    const demo = await gradeExam({ admin: s.admin, offeringId: s.c.o['a@1'] }, 'DEMO', '0', '2026-10-10')
    const without: Shares = { activities: '30', exams: { [s.exams['a@1'].final]: '40' } }
    for (const wanted of [without, shares(s, '30', '40', '30', { [other.exams['a@1'].final]: '5' }), shares(s, '30', '40', '30', { [demo]: '5' })]) {
      expect(await unchanged(() => change(s, now, wanted)([]))).toMatchObject(stale)
    }
    await db.exam.update({ where: { id: s.exams['a@1'].midterm }, data: { cancelledAt: new Date() } })
    expect(await unchanged(() => change(s, now, shares(s, '35', '40', '30'))([]))).toMatchObject(stale)
    expect(await unchanged(() => changePercentages(asAdmin(s.admin), { offeringId: s.yearId, seen: now, wanted: now, confirmed: [] }))).toMatchObject(stale)
  })

  it('two admins at the same time: the second one has an old page', async () => {
    const s = await gradeSchool(0)
    const answers = await Promise.all(['30', '35'].map((x) => change(s, usual(s), shares(s, x, '40', '20'))([])))
    expect(answers.map((x) => (x.success ? 'saved' : codes(x))).sort()).toEqual(['academics.staleData', 'saved'])
  })

  it('is only for admin, and saves nothing without its entry (2.2, 15.5)', async () => {
    const s = await finals()
    const run = (ctx = asAdmin(s.admin)) => change(s, usual(s), shares(s, '30', '40', '20'), ctx)
    // Also with an invalid value, so the answer tells a teacher nothing
    expect(await unchanged(() => run(asTeacher(s.teacher))([]))).toMatchObject({ error: 'auth.actionForbidden' })
    expect(await unchanged(() => change(s, usual(s), shares(s, 'x', '40', '20'), asTeacher(s.teacher))([]))).toMatchObject({ error: 'auth.actionForbidden' })
    const confirmed = fingerprints(await run()([]))
    await failsWithItsAuditEntry(asAdmin(s.admin), (ctx) => run(ctx)(confirmed))
  })
})

describe('changePassMark', () => {
  const mark = (s: School, seen: number, passMark: string, ctx = asAdmin(s.admin)) => (confirmed: string[]) =>
    changePassMark(ctx, { academicYearId: s.yearId, seen, passMark, confirmed })
  const saw = async (s: School) => (await db.academicYear.findUniqueOrThrow({ where: { id: s.yearId } })).passMark

  it('accepts a whole number from 1 to 100 (5.10)', async () => {
    const s = await gradeSchool(1, ['a@1'], { start: 2030 })
    for (const wrong of ['', '0', '00', '60.5', '101', '-5', 'x']) {
      expect(await unchanged(() => mark(s, 60, wrong)([])), wrong).toMatchObject({ error: 'grades.passMarkInvalid', field: 'passMark' })
    }
    await saved(mark(s, 60, '100')([]))
    await saved(mark(s, 100, '١')([]))
    expect(await saw(s)).toBe(1)
  })

  it('changes every subject of this year only, with the warnings of the grades that cross it (5.9, 7.8)', async () => {
    const s = await finals(1, ['a@1', 'b@2'], 2028)
    const later = await gradeSchool(1, ['a@1'], { start: 2029, tag: s.tag })
    const [student] = s.students
    await passed(student.id, student.membershipId)
    const { entries } = await entriesOf(() => confirm('W49 W50 W52', mark(s, 60, '78')))
    // One entry of the year. The grades themselves are the same
    expect(entries).toEqual([{ userId: s.admin, action: 'pass_mark_changed', details: {
      academicYearId: s.yearId, old: 60, new: 78, warnings: [
        { code: 'W49', params: { count: 1 } }, { code: 'W50', params: { count: 1 } }, { code: 'W52', params: { label: 'PASSED' }, studentId: student.id },
      ],
    } }])
    for (const key of ['a@1', 'b@2']) expect(subjectGrade(await factOf(student.e[key]))).toMatchObject({ final: true, passed: false })
    expect([await saw(s), await saw(later)]).toEqual([78, 60])
    expect(await unchanged(() => mark(s, 60, '78')([]))).toEqual({ success: true, data: null }) // 15.4
    expect(await unchanged(() => mark(s, 60, '70')([]))).toMatchObject({ error: 'academics.staleData' })
    // The exact grade counts: 77 is enough for 77
    await confirm('W49 W50 W52', mark(s, 78, '77'))
    expect(subjectGrade(await factOf(student.e['a@1'])).passed).toBe(true)
    await saved(mark(s, 77, '60')([]))
  })

  it('is only for admin, and two at the same time do not overwrite each other', async () => {
    const s = await gradeSchool(1, ['a@1'], { start: 2031 })
    expect(await unchanged(() => mark(s, 60, '1', asTeacher(s.teacher))([]))).toMatchObject({ error: 'auth.actionForbidden' })
    const answers = await Promise.all(['50', '55'].map((x) => mark(s, 60, x)([])))
    expect(answers.map((x) => (x.success ? 'saved' : codes(x))).sort()).toEqual(['academics.staleData', 'saved'])
    expect(await unchanged(() => changePassMark(asAdmin(s.admin), { academicYearId: s.c.id, seen: 60, passMark: '50', confirmed: [] }))).toMatchObject({ error: 'academics.staleData' })
  })
})

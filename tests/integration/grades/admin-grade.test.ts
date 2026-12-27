import { describe, expect, it } from 'vitest'
import { endMembership } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { gradesOfStudent } from '@/lib/db/queries/student-grades'
import { ACTIVITIES, exactText, hundredths, pendingResults, subjectGrade } from '@/lib/grades'
import { saveAdminGrade } from '@/lib/grades/operations'
import { adminRow, entryKey } from '@/lib/grades/staff-view'
import { at, codes, confirm, entriesOf, failsWithItsAuditEntry, fingerprints, insist, passed, saved, unchanged } from '../academics/world'
import {
  asAdmin, asTeacher, enter, factOf, fill, gradeExam, gradeSchool, newMakeup, NOW, parts, release, sit, transfer, type School,
} from './world'

/** The page is new, so it shows the percentage and the result of this moment. `seen`: the number of the entry. `shown`: a result from an old page */
const save = (s: School, enrollmentId: string, part: string, value: string, seen = '0', ctx = asAdmin(s.admin), shown?: string | null) =>
  async (confirmed: string[]) => {
    const e = await factOf(enrollmentId, ctx.clock())
    const seenResult = shown === undefined ? await resultOf(enrollmentId, part, ctx.clock()) : shown
    return saveAdminGrade(ctx, { enrollmentId, part, seen: e ? entryKey(e, part).replace(/^\d+/, seen) : seen, seenResult, value, confirmed })
  }
const resultOf = async (enrollmentId: string, part: string, now = NOW) => {
  const e = await factOf(enrollmentId, now)
  return (e && adminRow(e).parts.find(({ key }) => key === part)?.result) ?? null
}
const grade = async (enrollmentId: string) => { const g = subjectGrade(await factOf(enrollmentId)); return [exactText(hundredths(g.value)), g.final] }
const waiting = async (enrollmentId: string, now = NOW) =>
  pendingResults(await factOf(enrollmentId, now)).map(({ result }) => `${hundredths(result.points)}/${hundredths(result.total)}`)
const stale = { success: false, error: 'academics.staleData' }
async function one(final = true) {
  const s = await gradeSchool()
  const [student] = s.students
  const id = student.e['a@1']
  await fill(s, student, 'a@1', 10, 20, '15')
  if (final) await release(s, id)
  return { s, student, id, ...s.exams['a@1'] }
}

describe('saveAdminGrade', () => {
  it('for an exam that did not take place in the site: hidden from the student until the release (3.5, 12.3)', async () => {
    const s = await gradeSchool()
    const [student] = s.students
    const id = student.e['a@1']
    const extra = await gradeExam({ admin: s.admin, offeringId: s.c.o['a@1'] }, 'ADDITIONAL', '10', '2027-06-25')
    await db.exam.update({ where: { id: extra }, data: { publishedAt: null, startsAt: null, endsAt: null } })
    const seen = () => gradesOfStudent(db, student.id, NOW)
    const before = await seen()
    const { entries } = await entriesOf(() => saved(save(s, id, extra, '٧٫٥')([]))) // No dialog: nobody sees it
    expect(entries).toEqual([{ userId: s.admin, action: 'admin_grade_saved', details: {
      studentId: student.id, enrollmentId: id, offeringId: s.c.o['a@1'], classId: s.c.id,
      part: extra, old: null, oldOutOf: null, new: '7.5', outOf: '10', warnings: [],
    } }])
    expect(await parts(id)).toContain('ADMIN 7.5/10')
    expect(await seen()).toEqual(before)
  })

  it('accepts 0 to the percentage of the part, with at most 2 decimals (3.5, 4.4)', async () => {
    const { s, id, midterm } = await one(false)
    for (const wrong of ['40.01', '41', '-1', '1.234', 'x', '1e1']) {
      expect(await unchanged(() => save(s, id, midterm, wrong)([])), wrong).toMatchObject({ error: 'grades.valueInvalid', field: 'value', params: { max: '40' } })
    }
    expect(await unchanged(() => save(s, id, ACTIVITIES, '20.5', '1')([]))).toMatchObject({ error: 'grades.valueInvalid', params: { max: '20' } })
    await confirm('W49', save(s, id, midterm, '40'))
    await confirm('W49', save(s, id, midterm, '0', '1'))
    expect(await parts(id)).toBe('ADMIN 0/40, RESULT 20/20, ACTIVITIES 15/20')
  })

  it('refuses what is no part of the grade: 0%, demo, cancelled, another offering (3.5)', async () => {
    const { s, id, midterm, final } = await one(false)
    const exam = { admin: s.admin, offeringId: s.c.o['a@1'] }
    const other = await gradeSchool()
    const [demo, none] = [await gradeExam(exam, 'DEMO', '0', '2026-10-10'), await gradeExam(exam, 'ADDITIONAL', '0', '2026-10-11')]
    await db.exam.update({ where: { id: midterm }, data: { cancelledAt: NOW } })
    for (const part of [demo, none, midterm, other.exams['a@1'].final, 'x', '']) {
      expect(await unchanged(() => save(s, id, part, '0')([])), part).toMatchObject(stale)
    }
    expect(await unchanged(() => save(s, s.c.id, final, '1')([]))).toMatchObject(stale)
  })

  it('in a final grade: after the warnings, with one entry (7.1, 7.2)', async () => {
    const { s, student, id, midterm } = await one()
    await passed(student.id, student.membershipId)
    const { entries } = await entriesOf(() => confirm('W49 W50 W52', save(s, id, midterm, '1')))
    expect(await grade(id)).toEqual(['56', true])
    expect(entries).toMatchObject([{ action: 'admin_grade_saved', details: { old: null, new: '1', outOf: '40', warnings: [
      { code: 'W49', params: { count: 1 } }, { code: 'W50' }, { code: 'W52', params: { label: 'PASSED' } },
    ] } }])
  })

  it('the result that is there already is decided, a corrected one waits (3.7, 7.5)', async () => {
    const { s, id, midterm } = await one()
    await confirm('W49', save(s, id, midterm, '30'))
    expect(await waiting(id)).toEqual([])
    await db.examQuestion.updateMany({ where: { examId: midterm, position: 1 }, data: { points: 30 } })
    expect([await waiting(id), await parts(id)]).toEqual([['30/40'], 'ADMIN 30/40, RESULT 20/20, ACTIVITIES 15/20'])
    // Another admin grade is a decision about this one too
    await confirm('W49', save(s, id, midterm, '31', '1'))
    expect(await waiting(id)).toEqual([])
  })

  it('a result that came out, or was corrected, after the page was opened waits: admin did not see it (3.7, 7.5)', async () => {
    const { s, id, midterm, final } = await one()
    const before = new Date('2026-11-10T13:00:00Z')
    expect(await resultOf(id, midterm, before)).toBeNull()
    await confirm('W49', save(s, id, midterm, '30', '0', asAdmin(s.admin), await resultOf(id, midterm, before)))
    expect(await waiting(id)).toEqual(['10/20'])
    const shown = await resultOf(id, final)
    await db.examQuestion.updateMany({ where: { examId: final, position: 1 }, data: { points: 30 } })
    await confirm('W49', save(s, id, final, '39', '0', asAdmin(s.admin), shown))
    expect(await waiting(id)).toEqual(['10/20', '40/40'])
  })

  it('a result that comes after the admin grade waits, and changes no grade (3.7)', async () => {
    const { s, student, id, midterm } = await one()
    await db.exam.update({ where: { id: midterm }, data: { releasedAt: new Date('2026-11-12T09:00:00Z') } })
    const sat = new Date('2027-06-21T09:00:00Z'), after = new Date('2027-06-22T09:00:00Z')
    const makeup = await newMakeup(s, student.id, midterm, sat.toISOString(), '2027-06-21T12:00:00Z')
    await sit(student.id, midterm, 20, { id: makeup, at: sat })
    await confirm('W49', save(s, id, midterm, '33', '0', asAdmin(s.admin, new Date('2027-06-21T10:00:00Z'))))
    expect([await waiting(id, after), await parts(id, after)]).toEqual([['20/20'], 'ADMIN 33/40, RESULT 20/20, ACTIVITIES 15/20'])
  })

  it('removing uses the next source: the present result (3.6)', async () => {
    const { s, id, midterm } = await one()
    await confirm('W49', save(s, id, midterm, '29'))
    await db.examQuestion.updateMany({ where: { examId: midterm, position: 1 }, data: { points: 30 } })
    const { entries } = await entriesOf(() => confirm('W49', save(s, id, midterm, '', '1')))
    expect(entries).toMatchObject([{ action: 'admin_grade_removed', details: { part: midterm, old: '29', oldOutOf: '40', new: null } }])
    expect([await parts(id), await grade(id), await waiting(id)]).toEqual(['RESULT 30/40, RESULT 20/20, ACTIVITIES 15/20', ['85', true], []])
    // There is nothing to remove any more
    expect(await unchanged(() => save(s, id, midterm, ' ', '1')([]))).toEqual({ success: true, data: null })
  })

  it('nothing left ends the release, after W51 (7.3)', async () => {
    const { s, id } = await one()
    const { entries } = await entriesOf(() => confirm('W49 W51', save(s, id, ACTIVITIES, '', '1')))
    expect(await grade(id)).toEqual(['60', false])
    expect((entries as { action: string }[]).map(({ action }) => action).sort()).toEqual(['admin_grade_removed', 'subject_grade_release_ended'])
    expect(await db.gradeRelease.count({ where: { enrollmentId: id, endedAt: null } })).toBe(0)
    // Complete again, and still not final: admin releases it again
    await saved(save(s, id, ACTIVITIES, '15', '2')([]))
    expect(await grade(id)).toEqual(['75', false])
  })

  it('the same value saves nothing, also after another percentage (15.4); an old page is refused', async () => {
    const { s, id } = await one(false)
    await db.offering.update({ where: { id: s.c.o['a@1'] }, data: { activitiesPercentage: '40' } })
    // 15 of 20 is 30 of 40
    expect(await unchanged(() => save(s, id, ACTIVITIES, '30.0', '1')([]))).toEqual({ success: true, data: null })
    for (const seen of ['0', '2', '', 'x']) expect(await unchanged(() => save(s, id, ACTIVITIES, '31', seen)([]))).toMatchObject(stale)
    const answers = await Promise.all(['31', '32'].map((x) => save(s, id, ACTIVITIES, x, '1')([])))
    expect(answers.map((x) => (x.success ? 'saved' : codes(x))).sort()).toEqual(['academics.staleData', 'saved'])
  })

  it('also after an early end (8.9), and the class after a transfer follows (8.1); not for a mistake', async () => {
    const first = await gradeSchool(1)
    const second = await gradeSchool(0, ['a@1'], first)
    const [old] = first.students
    const { midterm } = first.exams['a@1']
    await fill(first, old, 'a@1', 10, 20, '15')
    const next = await transfer(first, old, second, '2027-01-12')
    await release(first, next.e['a@1'])
    await confirm('W49', save(first, old.e['a@1'], midterm, '30'))
    expect(await parts(next.e['a@1'])).toBe('MOVED 30/40, MOVED 20/20, MOVED 15/20')
    expect(await grade(next.e['a@1'])).toEqual(['85', true])

    const { s, student, id, final } = await one(false)
    await saved(endMembership(at(s.admin, '2027-01-12'), { membershipId: student.membershipId, kind: 'LEFT', reason: 'x', endedOn: '2027-01-12' }))
    expect((await factOf(id)).endedOn).toBe('2027-01-12')
    await confirm('W49', save(s, id, final, '1'))
    expect(await grade(id)).toEqual(['36', false]) // 8.9: partial for good

    const wrong = await gradeSchool()
    const [{ membershipId, e }] = wrong.students
    await saved(insist((confirmed) => markAddedByMistake(at(wrong.admin, '2026-10-01'), { membershipId, confirmed })))
    expect(await unchanged(() => save(wrong, e['a@1'], ACTIVITIES, '1')([]))).toMatchObject(stale)
  })

  it('is only for admin, and saves nothing without its entry (7.1, 15.5)', async () => {
    const { s, id, midterm } = await one()
    // Also with a wrong value or ID, so the answer tells a teacher nothing
    for (const [enrollment, part, value] of [[id, midterm, '1'], [id, midterm, '99'], [s.c.id, 'x', '1']]) {
      expect(await unchanged(() => save(s, enrollment, part, value, '0', asTeacher(s.teacher))([]))).toEqual({ success: false, error: 'auth.actionForbidden', field: undefined })
    }
    const confirmed = fingerprints(await save(s, id, midterm, '1')([]))
    await failsWithItsAuditEntry(asAdmin(s.admin), (ctx) => save(s, id, midterm, '1', '0', ctx)(confirmed))
  })
})

import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { newAttempt } from '../exam-taking/world'
import { published, school, T, type School } from '../exams/world'
import { ownerDb } from '../setup/owner-db'

const TABLES = ['entered_grades', 'exam_result_decisions', 'grade_releases', 'required_hizb', 'semester_recitations', 'semester_recitation_changes']
const NOW = T('12-01T10:00')

let s: School
let other: School
/** The enrollment of the first student, its class, and an attempt */
let e: { id: string; offeringId: string }
let place: { classId: string; academicYearId: string }
let attemptId: string
let released: string
let recitation: string

const enter = (data: Partial<Prisma.EnteredGradeUncheckedCreateInput> = {}) => db.enteredGrade.create({
  data: { enrollmentId: e.id, offeringId: e.offeringId, number: 1, value: '17', outOf: '20', savedById: s.admin, savedAt: NOW, ...data },
})
const decide = (data: Partial<Prisma.ExamResultDecisionUncheckedCreateInput> = {}) => db.examResultDecision.create({
  data: {
    enrollmentId: e.id, offeringId: e.offeringId, examId: s.midterm, number: 1, kind: 'USED', points: '0', total: '20', decidedById: s.admin, decidedAt: NOW, ...data,
  },
})
const release = () => db.gradeRelease.create({ data: { enrollmentId: e.id, releasedAt: NOW, releasedById: s.admin } })
const change = (id: string, data: Prisma.GradeReleaseUncheckedUpdateInput) => db.gradeRelease.update({ where: { id }, data })
const recite = (data: Partial<Prisma.SemesterRecitationUncheckedCreateInput> = {}) => db.semesterRecitation.create({
  data: {
    studentId: s.students[0], ...place, semester: 'FIRST', studyYear: 1, hizbNumbers: [1, 60], result: 'PASSED', recitedOn: NOW, recordedById: s.admin,
    createdAt: NOW, ...data,
  },
})
const newHizb = (numbers: number[], studyYear = 1) =>
  db.requiredHizb.create({ data: { studyYear, semester: 'FIRST', numbers, updatedById: s.admin, updatedAt: NOW } })
const setRecitation = (data: Prisma.SemesterRecitationUncheckedUpdateInput) => db.semesterRecitation.update({ where: { id: recitation }, data })

beforeAll(async () => {
  s = await school(2)
  other = await school(1)
  await published(s)
  const row = await db.enrollment.findFirstOrThrow({ where: { studentId: s.students[0] }, include: { membership: { include: { class: true } } } })
  e = { id: row.id, offeringId: row.offeringId }
  place = { classId: row.membership.classId, academicYearId: row.membership.class.academicYearId }
  attemptId = await newAttempt(s.midterm, s.students[0])
  await enter()
  await enter({ examId: s.midterm, value: '30', outOf: '40' })
  await decide()
  released = (await release()).id
  recitation = (await recite()).id
  await db.semesterRecitationChange.create({
    data: { recitationId: recitation, oldResult: 'NOT_PASSED', oldRecitedOn: NOW, cancelled: false, changedById: s.admin, createdAt: NOW },
  })
  await newHizb([60])
})

it('the catalog has exactly the designed checks, triggers and partial indexes', async () => {
  const checks = await db.$queryRaw<{ line: string }[]>`
    SELECT conname::text AS "line" FROM pg_constraint
    WHERE contype IN ('c', 'x') AND (conrelid::regclass::text = ANY(${TABLES}) OR conname IN ('academic_years_pass_mark', 'offerings_activities_percentage'))`
  expect(checks.map(({ line }) => line).sort()).toEqual([
    'academic_years_pass_mark', 'entered_grades_values', 'exam_result_decisions_values', 'grade_releases_end', 'offerings_activities_percentage',
    'required_hizb_values', 'semester_recitations_values',
  ])
  const triggers = await db.$queryRaw<{ line: string }[]>`
    SELECT format('%s %s', tgrelid::regclass, tgname) AS "line" FROM pg_trigger
    WHERE NOT tgisinternal AND tgenabled = 'O' AND tgrelid::regclass::text = ANY(${TABLES})`
  expect(triggers.map(({ line }) => line).sort()).toEqual([
    ...TABLES.flatMap((table) => [`${table} refuse_delete`, `${table} refuse_truncate`]),
    'entered_grades refuse_update', 'exam_result_decisions refuse_update', 'semester_recitation_changes refuse_update',
    'grade_releases refuse_change', 'semester_recitations refuse_change',
  ].sort())
  const partial = await db.$queryRaw<{ line: string }[]>`
    SELECT indexrelid::regclass::text AS "line" FROM pg_index WHERE indpred IS NOT NULL AND indisunique AND indrelid::regclass::text = ANY(${TABLES}) ORDER BY 1`
  expect(partial.map(({ line }) => line)).toEqual(['entered_grades_activities', 'grade_releases_one_open', 'semester_recitations_one'])
})

describe('the database refuses', () => {
  const HISTORY = 'History cannot be deleted or rewritten'
  const DUPLICATE = 'Unique constraint'

  it.each<[string, string, () => Promise<unknown>]>([
    ['the same number of an activities grade twice', DUPLICATE, () => enter()],
    ['the same number of an admin grade twice', DUPLICATE, () => enter({ examId: s.midterm })],
    ['an exam of another offering', 'entered_grades_exam_id_offering_id_fkey', () => enter({ examId: other.midterm })],
    ['an enrollment of another offering', 'entered_grades_enrollment_id_offering_id_fkey', () => enter({ number: 2, offeringId: other.offeringId })],
    ['a grade above the percentage', 'entered_grades_values', () => enter({ number: 2, value: '20.01' })],
    ['a grade below 0', 'entered_grades_values', () => enter({ number: 2, value: '-0.01' })],
    ['a grade out of 0', 'entered_grades_values', () => enter({ number: 2, value: '0', outOf: '0' })],
    ['a grade out of more than 100', 'entered_grades_values', () => enter({ number: 2, outOf: '100.01' })],
    ['number 0', 'entered_grades_values', () => enter({ number: 0 })],
    ['another value in a saved grade', HISTORY, () => ownerDb.enteredGrade.updateMany({ data: { value: '1' } })],
    ['the same number of a decision twice', DUPLICATE, () => decide()],
    ['points without an attempt', 'exam_result_decisions_values', () => decide({ number: 2, points: '1' })],
    ['an attempt and an old enrollment together', 'exam_result_decisions_values', () => decide({ number: 2, attemptId, movedFromId: e.id })],
    ['more points than the total', 'exam_result_decisions_values', () => decide({ number: 2, attemptId, points: '20.01' })],
    ['a total of 0', 'exam_result_decisions_values', () => decide({ number: 2, total: '0' })],
    ['an attempt of another exam', 'exam_result_decisions_attempt_id_exam_id_fkey', () => decide({ number: 2, examId: s.final, attemptId })],
    ['a decision about an exam of another offering', 'exam_result_decisions_exam_id_offering_id_fkey', () => decide({ examId: other.midterm })],
    ['other points in a decision', HISTORY, () => ownerDb.examResultDecision.updateMany({ data: { total: '10' } })],
    ['a second open release', DUPLICATE, () => release()],
    ['the end of a release without a person', 'grade_releases_end', () => change(released, { endedAt: NOW })],
    ['another moment of a release', HISTORY, () => change(released, { releasedAt: T('12-02T10:00') })],
    ['a second recitation in the semester', DUPLICATE, () => recite({ hizbNumbers: [2] })],
    ['a recitation without a hizb', 'semester_recitations_values', () => recite({ semester: 'SECOND', hizbNumbers: [] })],
    ['hizb 61 of a recitation', 'semester_recitations_values', () => recite({ semester: 'SECOND', hizbNumbers: [61] })],
    ['another hizb in a recitation', HISTORY, () => setRecitation({ hizbNumbers: [2] })],
    ['another semester of a recitation', HISTORY, () => setRecitation({ semester: 'SECOND' })],
    ['another student of a recitation', HISTORY, () => setRecitation({ studentId: s.students[1] })],
    ['another old value of a recitation', HISTORY, () => ownerDb.semesterRecitationChange.updateMany({ data: { cancelled: true } })],
    ['a required hizb 0', 'required_hizb_values', () => newHizb([0], 2)],
    ['a required hizb 61', 'required_hizb_values', () => newHizb([61], 2)],
    ['no required hizb', 'required_hizb_values', () => newHizb([], 2)],
    ['study year 5', 'required_hizb_values', () => newHizb([1], 5)],
    ['a hizb without a number', 'required_hizb_values', () => db.$executeRaw`UPDATE required_hizb SET numbers = ARRAY[1, NULL]::smallint[]`],
    ['NULL in place of the list', 'not-null', () => db.$executeRaw`UPDATE required_hizb SET numbers = NULL`],
    ['a pass mark of 0', 'academic_years_pass_mark', () => db.academicYear.updateMany({ data: { passMark: 0 } })],
    ['a pass mark of 101', 'academic_years_pass_mark', () => db.academicYear.updateMany({ data: { passMark: 101 } })],
    ['activities of 100.01%', 'offerings_activities_percentage', () => db.offering.updateMany({ data: { activitiesPercentage: '100.01' } })],
    ['activities below 0%', 'offerings_activities_percentage', () => db.offering.updateMany({ data: { activitiesPercentage: '-1' } })],
  ])('%s', async (_case, message, run) => {
    await expect(run()).rejects.toThrow(message)
  })

  it.each<[string, () => Promise<unknown>, () => Promise<unknown>]>([
    ['entered_grades', () => ownerDb.enteredGrade.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE entered_grades`],
    ['exam_result_decisions', () => ownerDb.examResultDecision.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE exam_result_decisions`],
    ['grade_releases', () => ownerDb.gradeRelease.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE grade_releases`],
    ['required_hizb', () => ownerDb.requiredHizb.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE required_hizb`],
    ['semester_recitations', () => ownerDb.semesterRecitation.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE semester_recitations CASCADE`],
    ['semester_recitation_changes', () => ownerDb.semesterRecitationChange.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE semester_recitation_changes`],
  ])('deleting or emptying %s (15.7)', async (_table, remove, empty) => {
    await expect(remove()).rejects.toThrow(HISTORY)
    await expect(empty()).rejects.toThrow(HISTORY)
  })
})

it('allows what the operations do', async () => {
  await enter({ number: 2, value: null })
  await enter({ number: 3, value: '20' })
  await decide({ number: 2, attemptId, points: '20' })
  await decide({ number: 3, kind: 'KEPT', movedFromId: e.id, points: '5' })
  await change(released, { endedAt: NOW, endedById: s.admin })
  await expect(change(released, { endedAt: null, endedById: null })).rejects.toThrow('History') // An ended release stays ended
  await release() // A new one
  await setRecitation({ result: 'NOT_PASSED', recitedOn: T('12-02T10:00') })
  await setRecitation({ cancelledAt: NOW })
  await expect(setRecitation({ cancelledAt: null })).rejects.toThrow('History')
  await recite()
  await db.requiredHizb.updateMany({ data: { numbers: [1, 2] } })
})

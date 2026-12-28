import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { ownerDb } from '../setup/owner-db'
import { testDatabase } from '../setup/test-db'
import { klass, subject, user, year, type TestClass } from './world'

const TABLES = [
  'academic_years',
  'class_memberships',
  'class_subjects',
  'classes',
  'enrollment_moves',
  'enrollments',
  'offerings',
  'student_actions',
  'subjects',
  'teacher_assignments',
  'year3_recitation_changes',
  'year3_recitations',
]
// Tested in tests/integration/exams/constraints.test.ts
const EXAM_TABLES = [
  'answer_keys', 'exam_makeups', 'exam_questions', 'exams', 'makeup_requests', 'question_imports', 'question_versions', 'questions',
]
const EXAM_UNCHANGEABLE = ['answer_keys', 'question_imports', 'question_versions']
// Tested in tests/integration/lectures/constraints.test.ts
const LECTURE_TABLES = ['attendance', 'attendance_values', 'lectures']
// Migrations rows_keep_their_place and rows_belong_together, tested in tests/integration/operations/data-rules.test.ts
const SAME_PLACE = [
  'attendance', 'class_memberships', 'class_subjects', 'enrollments', 'exam_makeups', 'exam_questions', 'exams', 'lectures',
  'makeup_requests', 'offerings', 'questions', 'teacher_assignments', 'year3_recitations',
]
const RIGHT_PLACE = ['attendance', 'class_memberships', 'enrollments', 'exam_questions', 'makeup_requests', 'teacher_assignments']
const UNCHANGEABLE = ['enrollment_moves', 'student_actions', 'year3_recitation_changes']

const DAY = new Date('2030-09-10')
const now = new Date()

let yearId: string
let student: string
let teacher: string
let a: TestClass
let action: string
let main: string
let single: string
let enrollment: string
let recitation: string

const newMembership = (kind: 'MAIN' | 'SUBJECT_ONLY', studentId = student, startActionId = action) =>
  db.classMembership.create({
    data: { studentId, classId: a.id, kind, startedOn: DAY, openedAt: now, startActionId },
  })
const newEnrollment = (offeringId: string, data: { id?: string; transferredFromId?: string; studentId?: string; membershipId?: string } = {}) =>
  db.enrollment.create({
    data: {
      studentId: student,
      membershipId: main,
      offeringId,
      countedStudyYear: 1,
      countedYearSource: 'CLASS',
      startedOn: DAY,
      startActionId: action,
      ...data,
    },
  })
const newAssignment = (teacherId = teacher) =>
  db.teacherAssignment.create({
    data: { offeringId: a.o['فقه@1'], teacherId, startedById: teacher, startedOn: DAY },
  })
const newAction = async (studentId: string) =>
  (await db.studentAction.create({ data: { studentId, createdAt: now } })).id

async function newClassSubject(name: string, classId = a.id) {
  const subjectId = await subject(name)
  return db.classSubject.create({
    data: { classId, offeringId: a.o['فقه@1'], subjectId, semester: 'FIRST' },
  })
}

/** Each day is YYYY-MM-DD: the year, semester 1, semester 2 */
const newYear = (...days: string[]) => {
  const [startDate, endDate, semester1Start, semester1End, semester2Start, semester2End] = days.map(
    (day) => new Date(day)
  )
  return db.academicYear.create({
    data: { startDate, endDate, semester1Start, semester1End, semester2Start, semester2End },
  })
}

// One row in each of the 12 tables
beforeAll(async () => {
  yearId = await year(2030)
  student = await user('STUDENT')
  teacher = await user('TEACHER')
  a = await klass(yearId, 1, ['فقه@1', 'نحو@2'])
  action = await newAction(student)
  main = (await newMembership('MAIN')).id
  single = (await newMembership('SUBJECT_ONLY')).id
  enrollment = (await newEnrollment(a.o['فقه@1'])).id
  await newAssignment()
  await db.enrollmentMove.create({
    data: {
      enrollmentId: enrollment,
      fromMembershipId: single,
      toMembershipId: main,
      movedOn: DAY,
      actionId: action,
    },
  })
  recitation = randomUUID()
  await db.year3Recitation.create({
    data: {
      id: recitation,
      studentId: student,
      result: 'PASSED',
      recitedOn: DAY,
      recordedById: teacher,
      createdAt: now,
    },
  })
  await db.year3RecitationChange.create({
    data: {
      recitationId: recitation,
      oldResult: 'NOT_PASSED',
      oldRecitedOn: DAY,
      cancelled: false,
      changedById: teacher,
      createdAt: now,
    },
  })
})

describe('the rules in the PostgreSQL catalog', () => {
  const read = async (query: Promise<{ line: string }[]>) => (await query).map((row) => row.line).sort()

  it('has exactly the designed partial unique indexes', async () => {
    const open = 'ended_on IS NULL) AND (result IS NULL) AND (mistake_action_id IS NULL'
    expect(
      await read(db.$queryRaw`
        SELECT format('%s: %s WHERE %s', i.indexrelid::regclass,
                      substring(pg_get_indexdef(i.indexrelid) FROM '\\([^)]*\\)'),
                      pg_get_expr(i.indpred, i.indrelid)) AS "line"
        FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
        WHERE c.relname = ANY(${[...TABLES, ...EXAM_TABLES, ...LECTURE_TABLES, 'exam_intro_questions']}) AND i.indpred IS NOT NULL AND i.indisunique`)
    ).toEqual([
      `class_memberships_one_open_main: (student_id) WHERE ((kind = 'MAIN'::"MembershipKind") AND (${open}))`,
      `class_memberships_one_open_subject_only: (student_id, class_id) WHERE ((kind = 'SUBJECT_ONLY'::"MembershipKind") AND (${open}))`,
      'class_subjects_one_open: (class_id, subject_id, semester) WHERE (removed_at IS NULL)',
      'enrollments_one_per_offering: (student_id, offering_id) WHERE (ended_on IS NULL)',
      'exam_intro_questions_one_current: (series_id) WHERE (retired_at IS NULL)',
      'exams_name: (offering_id, name) WHERE ((cancelled_at IS NULL) AND (name IS NOT NULL))',
      `exams_one_midterm_and_final: (offering_id, type) WHERE (type = ANY (ARRAY['MIDTERM'::"ExamType", 'FINAL'::"ExamType"]))`,
      `lectures_one_per_start: (offering_id, day, start_time) WHERE (status = 'SCHEDULED'::"LectureStatus")`,
      'teacher_assignments_one_open: (offering_id, teacher_id) WHERE (ended_on IS NULL)',
    ])
  })

  it('has exactly the designed check and exclusion constraints', async () => {
    expect(
      await read(db.$queryRaw`
        SELECT conname::text AS "line" FROM pg_constraint
        WHERE contype IN ('c', 'x') AND conrelid::regclass::text = ANY(${TABLES})`)
    ).toEqual([
      'academic_years_dates',
      'academic_years_no_overlap',
      'academic_years_pass_mark',
      'academic_years_semesters_in_order',
      'academic_years_semesters_inside',
      'class_memberships_end',
      'class_memberships_result',
      'classes_name',
      'classes_next_is_another',
      'classes_study_year',
      'enrollment_moves_two_classes',
      'enrollments_end',
      'enrollments_not_from_itself',
      'enrollments_study_year',
      'offerings_activities_percentage',
      'subjects_name',
      'teacher_assignments_end',
    ])
  })

  it('protects all 12 tables with triggers, those of the exams and those of the lectures', async () => {
    const expected = [...TABLES, ...EXAM_TABLES, ...LECTURE_TABLES].flatMap((table) => [`${table} refuse_delete`, `${table} refuse_truncate`])
    expect(
      await read(db.$queryRaw`
        SELECT format('%s %s', tgrelid::regclass, tgname) AS "line" FROM pg_trigger
        WHERE tgname LIKE 'refuse_%' AND tgenabled = 'O'
          AND tgrelid::regclass::text = ANY(${[...TABLES, ...EXAM_TABLES, ...LECTURE_TABLES, 'exam_intro_questions']})`)
    ).toEqual([
      ...expected, ...[...UNCHANGEABLE, ...EXAM_UNCHANGEABLE, 'attendance_values'].map((table) => `${table} refuse_update`),
      ...SAME_PLACE.map((table) => `${table} refuse_new_place`), ...RIGHT_PLACE.map((table) => `${table} refuse_wrong_place`),
      'exam_intro_questions refuse_new_content', 'exam_makeups refuse_change_after_withdrawal', 'year3_recitations refuse_change_after_cancel',
    ].sort())
  })

  it('agrees with schema.prisma, so a later migration does not remove the rules', () => {
    const output = execFileSync(
      process.execPath,
      [
        'node_modules/prisma/build/index.js',
        ...['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma'],
        '--exit-code', // Fails when there is a difference
      ],
      {
        cwd: fileURLToPath(new URL('../../..', import.meta.url)),
        env: { ...process.env, DATABASE_URL: testDatabase().url, CHECKPOINT_DISABLE: '1' },
        encoding: 'utf8',
        stdio: 'pipe',
      }
    )
    expect(output).toContain('No difference detected')
  })
})

describe('the dates of an academic year', () => {
  it.each([
    ['ends on its first day', 'academic_years_dates', '2041-09-01', '2041-09-01', '2041-09-01', '2041-09-01', '2041-09-01', '2041-09-01'],
    ['has a semester 1 that ends before it starts', 'academic_years_dates', '2041-09-01', '2042-06-30', '2041-10-01', '2041-09-15', '2042-02-01', '2042-06-30'],
    ['has a semester 2 that ends on its first day', 'academic_years_dates', '2041-09-01', '2042-06-30', '2041-09-01', '2042-01-15', '2042-02-01', '2042-02-01'],
    ['has a semester 1 that starts too early', 'academic_years_semesters_inside', '2041-09-01', '2042-06-30', '2041-08-31', '2042-01-15', '2042-02-01', '2042-06-30'],
    ['has a semester 2 that ends too late', 'academic_years_semesters_inside', '2041-09-01', '2042-06-30', '2041-09-01', '2042-01-15', '2042-02-01', '2042-07-01'],
    ['has two semesters that share a day', 'academic_years_semesters_in_order', '2041-09-01', '2042-06-30', '2041-09-01', '2042-02-01', '2042-02-01', '2042-06-30'],
    ['shares its first day with another year', 'academic_years_no_overlap', '2031-06-30', '2032-06-30', '2031-09-01', '2032-01-15', '2032-02-01', '2032-06-30'],
    ['is inside another year', 'academic_years_no_overlap', '2030-10-01', '2031-05-30', '2030-10-01', '2031-01-15', '2031-02-01', '2031-05-30'],
  ])('refuses a year that %s', async (_case, constraint, ...days) => {
    await expect(newYear(...days)).rejects.toThrow(constraint)
  })

  it('accepts a year that starts on the day after another one', async () => {
    await newYear('2031-07-01', '2032-06-30', '2031-09-01', '2032-01-15', '2032-02-01', '2032-06-30')
  })
})

describe('duplicates', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['a second open main membership', () => newMembership('MAIN')],
    ['a second open subject-only membership in the class', () => newMembership('SUBJECT_ONLY')],
    ['a second enrollment in the offering', () => newEnrollment(a.o['فقه@1'])],
    ['a second open assignment', () => newAssignment()],
    ['the same subject twice in a semester of a class', () => newClassSubject('فقه')],
    ['a subject with the same name', () => db.subject.create({ data: { name: 'فقه' } })],
    ['a class with the same name in the same year', () => db.class.create({ data: { name: a.name, academicYearId: yearId, studyYear: 1 } })],
  ])('refuses %s', async (_case, create) => {
    await expect(create()).rejects.toMatchObject({ code: 'P2002' })
  })

  it('saves only one row when parallel inserts forget the lock', async () => {
    const students = [await user('STUDENT'), await user('STUDENT'), await user('STUDENT')]
    const actions = await Promise.all(students.map(newAction))
    const third = await newMembership('MAIN', students[2], actions[2])
    const otherTeacher = await user('TEACHER')
    const b = await klass(yearId, 1, [])

    const inserts: (() => Promise<unknown>)[] = [
      () => newMembership('MAIN', students[0], actions[0]),
      () => newMembership('SUBJECT_ONLY', students[1], actions[1]),
      () => newEnrollment(a.o['نحو@2'], { studentId: students[2], membershipId: third.id }),
      () => newAssignment(otherTeacher),
      () => newClassSubject('فقه', b.id),
    ]
    for (const insert of inserts) {
      const results = await Promise.allSettled([insert(), insert(), insert(), insert()])
      const refused = results.filter((result) => result.status === 'rejected')
      expect(refused.map(({ reason }) => reason.code)).toEqual(['P2002', 'P2002', 'P2002'])
    }
  })
})

describe('values', () => {
  const early = new Date('2030-09-09')
  const changeClass = (data: Prisma.ClassUncheckedUpdateInput) => db.class.update({ where: { id: a.id }, data })
  const membership = (data: Prisma.ClassMembershipUncheckedUpdateInput) =>
    db.classMembership.update({ where: { id: main }, data })
  const enrolled = (data: Prisma.EnrollmentUncheckedUpdateInput) =>
    db.enrollment.update({ where: { id: enrollment }, data })
  const assigned = (data: Prisma.TeacherAssignmentUncheckedUpdateManyInput) =>
    db.teacherAssignment.updateMany({ where: { teacherId: teacher }, data })

  // Functions, because the rows exist only when the tests run
  it.each<[string, string, () => Promise<unknown>]>([
    ['a subject without a name', 'subjects_name', () => db.subject.create({ data: { name: '' } })],
    ['a subject name with a space at the start', 'subjects_name', () => db.subject.create({ data: { name: ' سيرة' } })],
    ['a class without a name', 'classes_name', () => changeClass({ name: '' })],
    ['a class name with a space at the end', 'classes_name', () => changeClass({ name: `${a.name} ` })],
    ['study year 0', 'classes_study_year', () => changeClass({ studyYear: 0 })],
    ['study year 5', 'classes_study_year', () => changeClass({ studyYear: 5 })],
    ['a class that follows itself', 'classes_next_is_another', () => changeClass({ nextClassId: a.id })],
    ['an assignment that ended without a person', 'teacher_assignments_end', () => assigned({ endedOn: DAY })],
    ['an open assignment that somebody ended', 'teacher_assignments_end', () => assigned({ endedById: teacher })],
    ['an assignment that ends before it starts', 'teacher_assignments_end', () => assigned({ endedOn: early, endedById: teacher })],
    ['an ended membership without kind and action', 'class_memberships_end', () => membership({ endedOn: DAY })],
    ['an open membership with an end action', 'class_memberships_end', () => membership({ endKind: 'LEFT', endActionId: action })],
    ['a membership that ends before it starts', 'class_memberships_end', () => membership({ endedOn: early, endKind: 'LEFT', endActionId: action })],
    ['a membership that ends as a mistake', 'class_memberships_end', () => membership({ endedOn: DAY, endKind: 'MISTAKE', endActionId: action })],
    ['a result without date and action', 'class_memberships_result', () => membership({ result: 'PASSED' })],
    ['a date and action without a result', 'class_memberships_result', () => membership({ resultAt: now, resultActionId: action })],
    ['counted study year 0', 'enrollments_study_year', () => enrolled({ countedStudyYear: 0 })],
    ['counted study year 5', 'enrollments_study_year', () => enrolled({ countedStudyYear: 5 })],
    ['an ended enrollment without kind and action', 'enrollments_end', () => enrolled({ endedOn: DAY })],
    ['an enrollment that ends before it starts', 'enrollments_end', () => enrolled({ endedOn: early, endKind: 'LEFT', endActionId: action })],
    ['an enrollment that continues itself', 'enrollments_not_from_itself', () => {
      const id = randomUUID() // `transferredFromId` never changes, so this is a new row
      return newEnrollment(a.o['نحو@2'], { id, transferredFromId: id })
    }],
  ])('refuses %s', async (_case, constraint, run) => {
    await expect(run()).rejects.toThrow(constraint)
  })

  it('refuses a move from a class to the same class', async () => {
    await expect(
      db.enrollmentMove.create({
        data: { enrollmentId: enrollment, fromMembershipId: main, toMembershipId: main, movedOn: DAY, actionId: action },
      })
    ).rejects.toThrow('enrollment_moves_two_classes')
  })

  it('refuses a class subject whose offering has another subject', async () => {
    await expect(newClassSubject('تفسير')).rejects.toMatchObject({ code: 'P2003' })
  })

  it('refuses an enrollment through the membership of another student', async () => {
    const studentId = await user('STUDENT')
    await expect(newEnrollment(a.o['نحو@2'], { studentId })).rejects.toMatchObject({ code: 'P2003' })
  })
})

describe('history', () => {
  const REFUSED = 'History cannot be deleted or rewritten'
  const createdAt = now

  // Written out, because raw SQL may never contain a variable name
  const cases = [
    {
      table: 'academic_years',
      count: () => db.academicYear.count(),
      remove: () => ownerDb.academicYear.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE academic_years CASCADE`,
    },
    {
      table: 'class_memberships',
      count: () => db.classMembership.count(),
      remove: () => ownerDb.classMembership.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE class_memberships CASCADE`,
    },
    {
      table: 'class_subjects',
      count: () => db.classSubject.count(),
      remove: () => ownerDb.classSubject.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE class_subjects CASCADE`,
    },
    {
      table: 'classes',
      count: () => db.class.count(),
      remove: () => ownerDb.class.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE classes CASCADE`,
    },
    {
      table: 'enrollment_moves',
      count: () => db.enrollmentMove.count(),
      remove: () => ownerDb.enrollmentMove.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE enrollment_moves CASCADE`,
    },
    {
      table: 'enrollments',
      count: () => db.enrollment.count(),
      remove: () => ownerDb.enrollment.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE enrollments CASCADE`,
    },
    {
      table: 'offerings',
      count: () => db.offering.count(),
      remove: () => ownerDb.offering.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE offerings CASCADE`,
    },
    {
      table: 'student_actions',
      count: () => db.studentAction.count(),
      remove: () => ownerDb.studentAction.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE student_actions CASCADE`,
    },
    {
      table: 'subjects',
      count: () => db.subject.count(),
      remove: () => ownerDb.subject.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE subjects CASCADE`,
    },
    {
      table: 'teacher_assignments',
      count: () => db.teacherAssignment.count(),
      remove: () => ownerDb.teacherAssignment.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE teacher_assignments CASCADE`,
    },
    {
      table: 'year3_recitation_changes',
      count: () => db.year3RecitationChange.count(),
      remove: () => ownerDb.year3RecitationChange.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE year3_recitation_changes CASCADE`,
    },
    {
      table: 'year3_recitations',
      count: () => db.year3Recitation.count(),
      remove: () => ownerDb.year3Recitation.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE year3_recitations CASCADE`,
    },
  ]

  it('is tested on all 12 tables', () => {
    expect(cases.map(({ table }) => table)).toEqual(TABLES)
  })

  it.each(cases)('refuses DELETE and TRUNCATE on $table', async ({ count, remove, truncate }) => {
    const before = await count()
    expect(before).toBeGreaterThan(0)
    await expect(remove()).rejects.toThrow(`${REFUSED}: DELETE on`)
    await expect(truncate()).rejects.toThrow(`${REFUSED}: TRUNCATE on`)
    expect(await count()).toBe(before)
  })

  it.each<[string, () => Promise<unknown>]>([
    ['enrollment_moves', () => ownerDb.enrollmentMove.updateMany({ data: { createdAt } })],
    ['student_actions', () => ownerDb.studentAction.updateMany({ data: { createdAt } })],
    ['year3_recitation_changes', () => ownerDb.year3RecitationChange.updateMany({ data: { createdAt } })],
  ])('refuses UPDATE on %s', async (table, update) => {
    await expect(update()).rejects.toThrow(`${REFUSED}: UPDATE on ${table}`)
  })

  it('refuses to delete a user with academic history', async () => {
    for (const id of [student, teacher]) {
      await expect(ownerDb.user.delete({ where: { id } })).rejects.toThrow(`${REFUSED}: DELETE on users`)
    }
  })
})

describe('Arabic sorting', () => {
  const NAMES = ['يوسف', 'أحمد', 'إبراهيم', 'خالد', 'آدم', 'بلال']
  const SORTED = ['آدم', 'إبراهيم', 'أحمد', 'بلال', 'خالد', 'يوسف']

  it('sorts people, subjects and classes in alphabetical order', async () => {
    const academicYearId = await year(2035)
    for (const [i, name] of NAMES.entries()) {
      await db.subject.create({ data: { name } })
      await db.class.create({ data: { name, academicYearId, studyYear: 1 } })
      await db.user.create({
        data: { fullName: name, phoneNumber: '0599000001', idNumberHmac: `sort-${i}`, idNumberLast4: '0000', role: 'STUDENT' },
      })
    }
    const people = await db.user.findMany({ where: { phoneNumber: '0599000001' }, orderBy: { fullName: 'asc' } })
    const subjects = await db.subject.findMany({ where: { name: { in: NAMES } }, orderBy: { name: 'asc' } })
    const classes = await db.class.findMany({ where: { academicYearId }, orderBy: { name: 'asc' } })
    expect(people.map((row) => row.fullName)).toEqual(SORTED)
    expect(subjects.map((row) => row.name)).toEqual(SORTED)
    expect(classes.map((row) => row.name)).toEqual(SORTED)
  })

  it('still treats two spellings as two names', async () => {
    await db.subject.create({ data: { name: 'احمد' } })
    expect(await db.subject.count({ where: { name: 'أحمد' } })).toBe(1)
  })
})

import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { klass, user, year, subject } from './world'

const q = (sql: string) => db.$executeRawUnsafe(sql)
const refuses = async (sql: string, text: string) => { await expect(q(sql)).rejects.toThrow(text) }
const yearSql = (a: string[]) => `INSERT INTO academic_years (id, start_date, end_date, semester1_start, semester1_end, semester2_start, semester2_end, updated_at) VALUES (gen_random_uuid(), ${a.map((x) => `'${x}'`).join(', ')}, now())`

describe('constraints', () => {
  let s = '', act = '', m = '', a: Awaited<ReturnType<typeof klass>>, t = ''
  beforeAll(async () => {
    const y = await year(2030)
    s = await user('STUDENT'); t = await user('TEACHER'); a = await klass(y, 1, ['فقه@1', 'نحو@2'])
    act = (await db.studentAction.create({ data: { studentId: s, createdAt: new Date() } })).id
    m = (await db.classMembership.create({ data: { studentId: s, classId: a.id, kind: 'MAIN', startedOn: new Date('2030-09-10'), openedAt: new Date(), startActionId: act } })).id
    await db.enrollment.create({ data: { studentId: s, membershipId: m, offeringId: a.all[0], countedStudyYear: 1, countedYearSource: 'CLASS', startedOn: new Date('2030-09-10'), startActionId: act } })
    await db.teacherAssignment.create({ data: { offeringId: a.all[0], teacherId: t, startedById: t, startedOn: new Date('2030-09-10') } })
    const m2 = (await db.classMembership.create({ data: { studentId: s, classId: a.id, kind: 'SUBJECT_ONLY', startedOn: new Date('2030-09-10'), openedAt: new Date(), startActionId: act } })).id
    const e = await db.enrollment.findFirstOrThrow()
    await db.enrollmentMove.create({ data: { enrollmentId: e.id, fromMembershipId: m2, toMembershipId: m, movedOn: new Date(), actionId: act } })
    const r = await db.year3Recitation.create({ data: { id: crypto.randomUUID(), studentId: s, result: 'PASSED', recitedOn: new Date(), recordedById: t, createdAt: new Date() } })
    await db.year3RecitationChange.create({ data: { recitationId: r.id, oldResult: 'PASSED', oldRecitedOn: new Date(), cancelled: false, changedById: t, createdAt: new Date() } })
  })
  it('dates of a year', async () => {
    await refuses(yearSql(['2031-06-30', '2032-06-30', '2031-09-01', '2032-01-15', '2032-02-01', '2032-06-30']), 'academic_years_no_overlap') // shares June 30
    await refuses(yearSql(['2041-09-01', '2041-09-01', '2041-09-01', '2041-09-01', '2041-09-01', '2041-09-01']), 'academic_years_dates')
    await refuses(yearSql(['2041-09-01', '2042-06-30', '2041-08-31', '2042-01-15', '2042-02-01', '2042-06-30']), 'academic_years_semesters_inside')
    await refuses(yearSql(['2041-09-01', '2042-06-30', '2041-09-01', '2042-02-01', '2042-02-01', '2042-06-30']), 'academic_years_semesters_in_order')
    await q(yearSql(['2031-07-01', '2032-06-30', '2031-09-01', '2032-01-15', '2032-02-01', '2032-06-30'])) // the next day is fine
  })
  it('duplicates', async () => {
    await refuses(`INSERT INTO class_memberships (id, student_id, class_id, kind, started_on, start_action_id, opened_at, updated_at) VALUES (gen_random_uuid(), '${s}', '${a.id}', 'MAIN', now(), '${act}', now(), now())`, 'class_memberships_one_open_main')
    await refuses(`INSERT INTO class_memberships (id, student_id, class_id, kind, started_on, start_action_id, opened_at, updated_at) VALUES (gen_random_uuid(), '${s}', '${a.id}', 'SUBJECT_ONLY', now(), '${act}', now(), now())`, 'one_open_subject_only')
    await refuses(`INSERT INTO enrollments (id, student_id, membership_id, offering_id, counted_study_year, counted_year_source, started_on, start_action_id, updated_at) VALUES (gen_random_uuid(), '${s}', '${m}', '${a.all[0]}', 1, 'CLASS', now(), '${act}', now())`, 'enrollments_one_per_offering')
    await refuses(`INSERT INTO teacher_assignments (id, offering_id, teacher_id, started_by_id, started_on, updated_at) VALUES (gen_random_uuid(), '${a.all[0]}', '${t}', '${t}', now(), now())`, 'teacher_assignments_one_open')
    await refuses(`INSERT INTO class_subjects (id, class_id, offering_id, subject_id, semester) VALUES (gen_random_uuid(), '${a.id}', '${a.all[0]}', '${await subject('فقه')}', 'FIRST')`, 'class_subjects_one_open')
    await refuses(`INSERT INTO class_subjects (id, class_id, offering_id, subject_id, semester) VALUES (gen_random_uuid(), '${a.id}', '${a.all[0]}', '${await subject('نحو')}', 'FIRST')`, 'class_subjects_offering_id_subject_id_semester_fkey')
  })
  it('values', async () => {
    await refuses(`INSERT INTO subjects (id, name, updated_at) VALUES (gen_random_uuid(), ' فقه', now())`, 'subjects_name')
    await refuses(`UPDATE classes SET study_year = 5`, 'classes_study_year')
    await refuses(`UPDATE class_memberships SET ended_on = '2030-09-10'`, 'class_memberships_end')
    await refuses(`UPDATE class_memberships SET ended_on = '2030-09-09', end_kind = 'LEFT', end_action_id = '${act}'`, 'class_memberships_end')
    await refuses(`UPDATE class_memberships SET ended_on = '2030-09-10', end_kind = 'MISTAKE', end_action_id = '${act}'`, 'class_memberships_end')
    await refuses(`UPDATE class_memberships SET result = 'PASSED'`, 'class_memberships_result')
    await refuses(`UPDATE enrollments SET ended_on = '2030-09-09', end_kind = 'LEFT', end_action_id = '${act}'`, 'enrollments_end')
    const other = await user('STUDENT')
    await refuses(`UPDATE enrollments SET student_id = '${other}'`, 'enrollments_membership_id_student_id_fkey')
  })
  it('history', async () => {
    const tables = ['academic_years', 'subjects', 'classes', 'offerings', 'class_subjects', 'teacher_assignments', 'student_actions', 'class_memberships', 'enrollments', 'enrollment_moves', 'year3_recitations', 'year3_recitation_changes']
    for (const x of tables) {
      await refuses(`DELETE FROM ${x}`, 'History cannot be deleted')
      await refuses(`TRUNCATE ${x} CASCADE`, 'History cannot be deleted')
    }
    for (const x of ['student_actions', 'enrollment_moves', 'year3_recitation_changes']) await refuses(`UPDATE ${x} SET created_at = now()`, 'History cannot be deleted')
    await expect(db.user.delete({ where: { id: s } })).rejects.toMatchObject({ code: 'P2003' })
    await refuses('TRUNCATE users CASCADE', 'Audit logs cannot be modified or deleted') // the existing foundation test
  })
})

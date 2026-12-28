import { beforeAll, expect, it } from 'vitest'
import { Prisma } from '@/generated/prisma/client'
import { hebronNow } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { loadRecordable } from '@/lib/db/queries/attendance'
import { existingLectures, withAttendanceList, withOpenLists } from '@/lib/db/queries/attendance-list'
import {
  allOf, countMissing, countsByEnrollment, countsByStudent, endedLectures, lecturePage, lecturesWith, MISSING, SECTIONS,
  studentLectures, taughtBy,
} from '@/lib/db/queries/lecture-pages'
import { user, year } from '../academics/world'
import { ownerDb } from '../setup/owner-db'

// The amounts of §4.4: 5 years, 500 students in 20 classes, 120 offerings in each year with 28 lectures each.
// The limits are at least ten times what a quiet computer needs. They find a missing index, not a slow day.

const now = hebronNow(new Date('2030-06-15T09:00:00Z'))
let teacher: string

beforeAll(async () => {
  const teachers: string[] = []
  for (let i = 0; i < 20; i++) teachers.push(await user('TEACHER'))
  teacher = teachers[0]
  await db.$executeRaw`
    INSERT INTO users (id, full_name, phone_number, id_number_hmac, id_number_last4, role, updated_at)
    SELECT gen_random_uuid(), 'student ' || g, '0599000000', 'big' || g, '0000', 'STUDENT', now() FROM generate_series(1, 500) g`
  await db.$executeRaw`
    INSERT INTO subjects (id, name, updated_at) SELECT gen_random_uuid(), 'subject ' || g, now() FROM generate_series(1, 60) g`
  for (let start = 2025; start < 2030; start++) {
    const yearId = await year(start)
    await db.$executeRaw`
      INSERT INTO classes (id, name, academic_year_id, study_year, updated_at)
      SELECT gen_random_uuid(), 'class ' || g, ${yearId}::uuid, 1 + g % 4, now() FROM generate_series(1, 20) g`
    // Each class has its own 3 subjects in each semester
    await db.$executeRaw`
      WITH c AS (SELECT id, row_number() OVER (ORDER BY id) - 1 AS n FROM classes WHERE academic_year_id = ${yearId}::uuid),
      s AS (SELECT id, row_number() OVER (ORDER BY id) - 1 AS n FROM subjects),
      o AS (
        INSERT INTO offerings (id, subject_id, academic_year_id, semester, updated_at)
        SELECT gen_random_uuid(), s.id, ${yearId}::uuid, x.semester::"Semester", now()
        FROM s CROSS JOIN (VALUES ('FIRST'), ('SECOND')) x(semester) RETURNING id, subject_id, semester
      )
      INSERT INTO class_subjects (id, class_id, offering_id, subject_id, semester)
      SELECT gen_random_uuid(), c.id, o.id, o.subject_id, o.semester FROM o JOIN s ON s.id = o.subject_id JOIN c ON c.n = s.n / 3`
    await db.$executeRaw`
      WITH c AS (SELECT id, row_number() OVER (ORDER BY id) - 1 AS n FROM classes WHERE academic_year_id = ${yearId}::uuid),
      s AS (SELECT id, row_number() OVER (ORDER BY id) - 1 AS n FROM users WHERE id_number_hmac LIKE 'big%'),
      a AS (
        INSERT INTO student_actions (id, student_id, created_at) SELECT gen_random_uuid(), id, now() FROM s RETURNING id, student_id
      ),
      m AS (
        INSERT INTO class_memberships
          (id, student_id, class_id, kind, started_on, start_action_id, opened_at, updated_at, result, result_at, result_action_id)
        SELECT gen_random_uuid(), s.id, c.id, 'MAIN', ${`${start}-09-01`}::date, a.id, now(), now(), 'PASSED', now(), a.id
        FROM s JOIN c ON c.n = s.n % 20 JOIN a ON a.student_id = s.id RETURNING id, student_id, class_id, start_action_id
      )
      INSERT INTO enrollments (id, student_id, membership_id, offering_id, counted_study_year, counted_year_source,
        started_on, start_action_id, updated_at)
      SELECT gen_random_uuid(), m.student_id, m.id, cs.offering_id, 1, 'CLASS', ${`${start}-09-01`}::date, m.start_action_id, now()
      FROM m JOIN class_subjects cs ON cs.class_id = m.class_id`
  }
  // Two lectures in a week for 14 weeks
  await db.$executeRaw`
    INSERT INTO lectures (id, offering_id, day, start_time, end_time, created_at, updated_at)
    SELECT gen_random_uuid(), o.id, (CASE o.semester WHEN 'FIRST' THEN y.semester1_start ELSE y.semester2_start END) + g * 7 / 2,
      time '08:00' + (o.n % 5) * interval '90 minutes', time '09:20' + (o.n % 5) * interval '90 minutes', now(), now()
    FROM (SELECT *, row_number() OVER (ORDER BY id) AS n FROM offerings) o
    JOIN academic_years y ON y.id = o.academic_year_id CROSS JOIN generate_series(0, 27) g`
  // One year at a time: all five in one query can need longer than a query of the site may take
  for (let start = 2025; start < 2030; start++) {
    await db.$executeRaw`
      INSERT INTO attendance (lecture_id, student_id, enrollment_id, membership_id, status, created_at, updated_at)
      SELECT l.id, e.student_id, e.id, e.membership_id, (CASE WHEN random() < 0.9 THEN 'PRESENT' ELSE 'ABSENT' END)::"AttendanceStatus",
        now(), now()
      FROM lectures l JOIN enrollments e ON e.offering_id = l.offering_id
      WHERE hashtext(l.id::text) % 50 <> 0 AND e.started_on = ${`${start}-09-01`}::date`
  }
  await db.$executeRaw`
    INSERT INTO teacher_assignments (id, offering_id, teacher_id, started_on, started_by_id, updated_at)
    SELECT gen_random_uuid(), o.id, (${teachers}::uuid[])[1 + o.n % 20], '2025-09-01', ${teacher}::uuid, now()
    FROM (SELECT id, row_number() OVER (ORDER BY id) AS n FROM offerings) o`
  await ownerDb.$executeRaw`ANALYZE`
}, 300_000)

/** The median of 5 runs in milliseconds */
async function median(run: () => Promise<unknown>): Promise<number> {
  const times: number[] = []
  for (let i = 0; i < 5; i++) {
    const from = performance.now()
    await run()
    times.push(performance.now() - from)
  }
  return times.sort((a, b) => a - b)[2]
}

const page = (input: Partial<Parameters<typeof lecturePage>[1]>) =>
  lecturePage(db, { where: lecturesWith({}), order: 'DESC', page: 1, ...input }, now)

it('has the amounts of the design', async () => {
  expect(await db.lecture.count()).toBe(16_800)
  expect(await db.enrollment.count()).toBe(15_000)
  expect(await db.attendance.count()).toBeGreaterThan(400_000)
})

const oneLecture = async () => (await db.lecture.findFirstOrThrow({ where: { day: new Date('2030-03-15') } })).id
const oneStudent = async () => (await db.user.findFirstOrThrow({ where: { idNumberHmac: 'big7' } })).id

it.each<[string, number, () => Promise<unknown>]>([
  ['the list of one lecture', 100, async () => loadRecordable(db, await oneLecture(), true)],
  ['the lectures of one day', 200, () => page({ where: lecturesWith({ from: '2030-02-15', to: '2030-02-15' }) })],
  ['the newest of all lectures', 500, () => page({})],
  ['a page in the middle of all lectures', 500, () => page({ page: 400 })],
  ['the past lectures of a teacher', 500, () => page({ where: allOf([taughtBy(teacher), SECTIONS.PAST(now.day)]) })],
  ['the lectures of one semester with a state', 3000, () =>
    page({ where: lecturesWith({ from: '2030-02-01', to: '2030-06-30' }), states: ['PARTLY'] })],
  ['the recorded lectures of all years', 6000, () => page({ states: ['RECORDED'], order: 'ASC' })],
  ['a late page of them', 6000, () => page({ states: ['RECORDED'], order: 'ASC', page: 500 })],
  ['the missing attendance of all years', 6000, () => page({ where: endedLectures(now), states: MISSING })],
  ['the number of missing attendance', 6000, () => countMissing(db, now)],
  ['all years of one student', 300, async () =>
    studentLectures(db, await oneStudent(), { part: 'ENDED', page: 1 }, now)],
  ['the totals of one student', 300, async () => countsByEnrollment(db, await oneStudent(), now)],
  ['the numbers beside the students of an offering', 200, async () => {
    const { offeringId, studentId } = await db.enrollment.findFirstOrThrow()
    return countsByStudent(db, { offeringId, studentIds: [studentId], teacherId: null }, now)
  }],
])('is fast: %s, below %i ms', async (what, limit, run) => {
  const time = await median(run)
  console.log(`${what}: ${time.toFixed(1)} ms`)
  expect(time).toBeLessThan(limit)
}, 60_000)

// The lists that PostgreSQL builds, not the time: the same on a busy computer
it('builds only the lists of lectures that can miss attendance, and finds the same ones', async () => {
  const [{ built, settled }] = await db.$queryRaw<{ built: number; settled: number }[]>`
    ${withOpenLists(endedLectures(now))}
    SELECT (SELECT count(*) FROM wanted)::int AS built, (SELECT count(*) FROM settled)::int AS settled`
  const [{ missing, recorded }] = await db.$queryRaw<{ missing: number; recorded: number }[]>`
    ${withAttendanceList(existingLectures(endedLectures(now)))}
    SELECT count(*) FILTER (WHERE recorded < listed)::int AS missing, count(*) FILTER (WHERE recorded = listed)::int AS recorded
    FROM (SELECT count(status) AS recorded, count(*) AS listed FROM attendance_list GROUP BY lecture_id) x`
  expect(missing).toBeGreaterThan(100)
  expect(await countMissing(db, now)).toBe(missing)
  expect((await page({ where: endedLectures(now), states: MISSING })).total).toBe(missing)
  expect((await page({ where: endedLectures(now), states: ['RECORDED'] })).total).toBe(recorded)
  expect(recorded).toBeGreaterThan(16_000)
  expect([built, settled]).toEqual([missing, recorded])
}, 60_000)

it.each([1, 500])('reads the statuses once, and the names only for the lectures that it shows: page %i of the recorded ones', async (number) => {
  type Plan = { 'Shared Hit Blocks': number; 'Shared Read Blocks': number; 'Temp Read Blocks': number }
  let plan: Plan | undefined
  const explain = async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const [row] = await db.$queryRaw<{ 'QUERY PLAN': { Plan: Plan }[] }[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${Prisma.sql(parts, ...values)}`
    plan = row['QUERY PLAN'][0].Plan
    return []
  }
  await ownerDb.$executeRaw`VACUUM ANALYZE attendance`
  const input = { where: lecturesWith({}), states: ['RECORDED' as const], order: 'ASC' as const, page: number }
  await lecturePage({ $queryRaw: explain } as never, input, now)
  // 3,400 now. With all 16,800 lists it was 7,200 and 10,000 of temporary files, on a late page 105,000
  expect(plan!['Shared Hit Blocks'] + plan!['Shared Read Blocks']).toBeLessThan(6000)
  expect(plan!['Temp Read Blocks']).toBeLessThan(1000)
}, 60_000)

import { randomUUID } from 'node:crypto'
import { beforeAll, expect, it } from 'vitest'
import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { runChange } from '@/lib/academics/change'
import { addStudents } from '@/lib/academics/main-membership'
import { withAttendanceList, existingLectures } from '@/lib/db/queries/attendance-list'
import { createLectures, previewWeekly, updateLectures } from '@/lib/lectures/lectures'
import { weeklySlots } from '@/lib/lectures/time'
import { at, codes, confirm, klass, user, uuid, year } from './world'
import { lecture, mark, save, teach, who } from './lecture-world'

const ms = async <T>(f: () => Promise<T>): Promise<[number, T]> => { const t = performance.now(); const r = await f(); return [Math.round(performance.now() - t), r] }
const median = async (n: number, f: () => Promise<unknown>) => { const all = []; for (let i = 0; i < n; i++) all.push((await ms(f))[0]); return all.sort((a, b) => a - b)[Math.floor(n / 2)] }
let admin: string
const teachers: string[] = []

// 5 years, 10 semesters, 60 offerings each with 25 students and 28 lectures: 16,800 lectures, 420,000 statuses
beforeAll(async () => {
  admin = await user('ADMIN')
  for (let i = 0; i < 20; i++) teachers.push(await user('TEACHER'))
  await db.$executeRawUnsafe(`
    INSERT INTO users (id, full_name, phone_number, id_number_hmac, id_number_last4, role, updated_at)
    SELECT gen_random_uuid(), 'طالب ' || g, '0599000000', 'big' || g, '0000', 'STUDENT', now() FROM generate_series(1, 500) g`)
  await db.$executeRawUnsafe(`INSERT INTO subjects (id, name, updated_at) SELECT gen_random_uuid(), 'مادة ' || g, now() FROM generate_series(1, 24) g`)
  for (let y = 2025; y < 2030; y++) {
    const yearId = await year(y)
    await db.$executeRawUnsafe(`
      WITH c AS (INSERT INTO classes (id, name, academic_year_id, study_year, updated_at)
        SELECT gen_random_uuid(), 'صف ' || g, '${yearId}', 1 + g % 4, now() FROM generate_series(1, 20) g RETURNING id, name),
      s AS (SELECT id, row_number() OVER (ORDER BY id) - 1 AS n FROM users WHERE id_number_hmac LIKE 'big%'),
      cn AS (SELECT id, row_number() OVER (ORDER BY id) - 1 AS n FROM c),
      sub AS (SELECT id, row_number() OVER (ORDER BY id) - 1 AS n FROM subjects WHERE name LIKE 'مادة%'),
      o AS (INSERT INTO offerings (id, subject_id, academic_year_id, semester, updated_at)
        SELECT gen_random_uuid(), sub.id, '${yearId}', x.sem::"Semester", now() FROM cn CROSS JOIN (VALUES ('FIRST'), ('SECOND')) x(sem) CROSS JOIN generate_series(0, 2) k JOIN sub ON sub.n = (cn.n * 3 + k) % 24
        RETURNING id, subject_id, semester),
      a AS (INSERT INTO student_actions (id, student_id, created_at) SELECT gen_random_uuid(), s.id, now() FROM s RETURNING id, student_id),
      m AS (INSERT INTO class_memberships (id, student_id, class_id, kind, started_on, start_action_id, opened_at, updated_at, result, result_at, result_action_id)
        SELECT gen_random_uuid(), s.id, cn.id, 'MAIN', '${y}-09-01', a.id, now(), now(), 'PASSED', now(), a.id
        FROM s JOIN cn ON cn.n = s.n % 20 JOIN a ON a.student_id = s.id RETURNING id, student_id, class_id, start_action_id),
      num AS (SELECT o.*, row_number() OVER (PARTITION BY semester, subject_id ORDER BY id) AS r FROM o),
      want AS (SELECT cn.id, sub.id AS subject_id, row_number() OVER (PARTITION BY sub.id ORDER BY cn.n) AS r FROM cn CROSS JOIN generate_series(0, 2) k JOIN sub ON sub.n = (cn.n * 3 + k) % 24),
      l AS (INSERT INTO class_subjects (id, class_id, offering_id, subject_id, semester)
        SELECT gen_random_uuid(), want.id, num.id, num.subject_id, num.semester FROM num JOIN want USING (subject_id, r) RETURNING class_id, offering_id)
      INSERT INTO enrollments (id, student_id, membership_id, offering_id, counted_study_year, counted_year_source, started_on, start_action_id, updated_at)
      SELECT gen_random_uuid(), m.student_id, m.id, l.offering_id, 1, 'CLASS', '${y}-09-01', m.start_action_id, now() FROM m JOIN l ON l.class_id = m.class_id`)
  }
  await db.$executeRawUnsafe(`
    INSERT INTO lectures (id, offering_id, day, start_time, end_time, created_at, updated_at)
    SELECT gen_random_uuid(), o.id, (CASE o.semester WHEN 'FIRST' THEN y.semester1_start ELSE y.semester2_start END) + g * 7 / 2 + (hashtext(o.id::text) & 1),
      time '08:00' + (abs(hashtext(o.id::text || 'x')) % 5) * interval '90 minutes', time '09:20' + (abs(hashtext(o.id::text || 'x')) % 5) * interval '90 minutes', now(), now()
    FROM offerings o JOIN academic_years y ON y.id = o.academic_year_id CROSS JOIN generate_series(0, 27) g`)
  await db.$executeRawUnsafe(`
    INSERT INTO attendance (lecture_id, student_id, enrollment_id, membership_id, status, created_at, updated_at)
    SELECT l.id, e.student_id, e.id, e.membership_id, (CASE WHEN random() < 0.9 THEN 'PRESENT' ELSE 'ABSENT' END)::"AttendanceStatus", now(), now()
    FROM lectures l JOIN enrollments e ON e.offering_id = l.offering_id WHERE hashtext(l.id::text) % 50 <> 0`)
  await db.$executeRawUnsafe(`INSERT INTO teacher_assignments (id, offering_id, teacher_id, started_on, started_by_id, updated_at)
    SELECT gen_random_uuid(), o.id, (ARRAY[${teachers.map((t) => `'${t}'`)}]::uuid[])[1 + abs(hashtext(o.id::text)) % 20], '2025-09-01', '${admin}', now() FROM offerings o`)
  await db.$executeRawUnsafe('ANALYZE')
}, 300000)

it('data', () => {})

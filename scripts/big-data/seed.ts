import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { createSession } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { largeAcademy } from './academy.ts'

const t0 = performance.now()
const step = async (name: string, run: () => Promise<unknown>) => { const t = performance.now(); const n = await run(); console.log(name, n, `${Math.round(performance.now() - t)} ms`) }
const a = await largeAcademy(600)
console.log(a.rows, `${Math.round(performance.now() - t0)} ms`)
await db.$executeRaw`SELECT setseed(0.5)`

await step('lecture states', () => db.$executeRaw`UPDATE lectures SET status = (CASE WHEN random() < 0.8 THEN 'CANCELLED' ELSE 'MISTAKE' END)::"LectureStatus" WHERE random() < 0.025`)
await step('attendance', () => db.$executeRaw`
  INSERT INTO attendance (lecture_id, student_id, enrollment_id, membership_id, status, created_at, updated_at)
  SELECT DISTINCT ON (l.id, e.student_id) l.id, e.student_id, e.id, e.membership_id, (CASE WHEN random() < 0.88 THEN 'PRESENT' ELSE 'ABSENT' END)::"AttendanceStatus", l.day + interval '15 hours', l.day + interval '15 hours'
  FROM (SELECT *, random() AS r FROM lectures WHERE status = 'SCHEDULED' AND day < '2026-12-28') l
  JOIN enrollments e ON e.offering_id = l.offering_id AND e.started_on <= l.day AND (e.ended_on IS NULL OR e.ended_on > l.day)
  WHERE l.r > 0.015`)
await step('attendance values', () => db.$executeRaw`
  INSERT INTO attendance_values (id, lecture_id, student_id, status, saved_by_id, saved_at)
  SELECT gen_random_uuid(), a.lecture_id, a.student_id, a.status, t.teacher_id, a.created_at FROM attendance a JOIN lectures l ON l.id = a.lecture_id
  JOIN LATERAL (SELECT teacher_id FROM teacher_assignments WHERE offering_id = l.offering_id ORDER BY created_at, id LIMIT 1) t ON true ORDER BY a.created_at`)

const students = await db.$queryRaw<{ id: string; since: Date }[]>`SELECT u.id, min(m.opened_at) AS since FROM users u JOIN class_memberships m ON m.student_id = u.id GROUP BY u.id`
await step('practice', () => db.$executeRaw`
  INSERT INTO practice_exams (id, student_id, subject_id, day, day_number, question_count, created_at, submitted_at, score)
  SELECT gen_random_uuid(), student_id, subject_id, day, row_number() OVER (PARTITION BY student_id, day), n, day + interval '10 hours', day + interval '10 hours 20 minutes', floor(random() * n)::int
  FROM (
    SELECT s.student_id, s.subject_id, (s.since + random() * (LEAST(s.since + interval '4 years', '2026-12-27'::timestamptz) - s.since))::date AS day, 5 + floor(random() * 25)::int AS n
    FROM (SELECT e.student_id, o.subject_id, min(e.started_on)::timestamptz AS since FROM enrollments e JOIN offerings o ON o.id = e.offering_id WHERE e.started_on < '2026-12-20' GROUP BY 1, 2) s,
      generate_series(1, 5 + (abs(hashtext(s.student_id::text)) % 10)) g
  ) x`)
await step('practice questions', () => db.$executeRaw`
  INSERT INTO practice_questions (practice_exam_id, place, question_id, version, option_key)
  SELECT p.id, g, q.id, 1, 1 + floor(random() * 4)::int
  FROM (SELECT *, floor(random() * 800)::int AS off FROM practice_exams) p CROSS JOIN LATERAL generate_series(1, p.question_count) g
  JOIN (SELECT id, subject_id, row_number() OVER (PARTITION BY subject_id ORDER BY id) - 1 AS nr FROM questions) q ON q.subject_id = p.subject_id AND q.nr = (p.off + g * 7) % 800`)
await step('unfinished practice', () => db.$executeRaw`
  INSERT INTO practice_exams (id, student_id, subject_id, day, day_number, question_count, created_at, replaced_at)
  SELECT gen_random_uuid(), student_id, (array_agg(subject_id))[1], '2026-12-01', 40, 10, '2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z' FROM practice_exams GROUP BY student_id`)
await step('reports', () => db.$executeRaw`
  INSERT INTO question_reports (id, student_id, question_id, version, day, text, created_at, closed_at, closed_by_id)
  SELECT gen_random_uuid(), p.student_id, q.question_id, 1, p.day, 'الخيار الثاني صحيح أيضا حسب ما ورد في الكتاب، أرجو المراجعة', p.submitted_at,
    CASE WHEN p.r < 0.85 THEN p.submitted_at + interval '2 days' END, CASE WHEN p.r < 0.85 THEN ${a.admin}::uuid END
  FROM (SELECT *, random() AS r FROM practice_exams WHERE submitted_at IS NOT NULL ORDER BY random() LIMIT 1500) p JOIN practice_questions q ON q.practice_exam_id = p.id AND q.place = 2 ON CONFLICT DO NOTHING`)

await step('imports', () => db.$executeRaw`
  INSERT INTO question_imports (id, subject_id, file_name, file_hash, count, created_by_id, created_at)
  SELECT gen_random_uuid(), s.id, 'أسئلة ' || g || '.docx', md5(s.id::text || g), 50, ${a.admin}::uuid, '2022-08-01'::timestamptz + g * interval '60 days' FROM subjects s, generate_series(1, 16) g`)
await step('questions of imports', () => db.$executeRaw`
  UPDATE questions q SET import_id = i.id, import_number = x.nr % 50 + 1, created_at = i.created_at
  FROM (SELECT id, subject_id, row_number() OVER (PARTITION BY subject_id ORDER BY id) - 1 AS nr FROM questions) x
  JOIN (SELECT id, subject_id, created_at, row_number() OVER (PARTITION BY subject_id ORDER BY created_at) - 1 AS nr FROM question_imports) i ON i.subject_id = x.subject_id AND i.nr = x.nr / 50
  WHERE q.id = x.id`)

await step('makeup requests', () => db.$executeRaw`
  INSERT INTO makeup_requests (id, exam_id, student_id, reason, decision, decided_at, decided_by_id, makeup_id, created_at, updated_at)
  SELECT gen_random_uuid(), m.exam_id, m.student_id, 'كنت مريضا يوم الامتحان ولم أستطع الحضور', 'ACCEPTED', m.created_at, m.created_by_id, m.id, m.created_at - interval '1 day', m.created_at
  FROM (SELECT DISTINCT ON (exam_id, student_id) * FROM exam_makeups) m`)
await step('rejected and open requests', () => db.$executeRaw`
  INSERT INTO makeup_requests (id, exam_id, student_id, reason, decision, decided_at, decided_by_id, created_at, updated_at)
  SELECT gen_random_uuid(), exam_id, student_id, 'انقطع الإنترنت في بيتي أثناء الامتحان', CASE WHEN old THEN 'REJECTED'::"MakeupDecision" END, CASE WHEN old THEN started_at + interval '1 day' END, CASE WHEN old THEN ${a.admin}::uuid END, started_at, started_at
  FROM (SELECT DISTINCT ON (a.exam_id, a.student_id) a.exam_id, a.student_id, a.started_at, a.started_at < '2026-11-01' AS old, random() AS r FROM exam_attempts a) x WHERE r < CASE WHEN old THEN 0.004 ELSE 0.03 END ON CONFLICT DO NOTHING`)

await step('intro questions', () => db.$executeRaw`
  INSERT INTO exam_intro_questions (id, series_id, exam_id, position, type, text, boxes, required, created_at)
  SELECT gen_random_uuid(), gen_random_uuid(), e.id, g, (CASE WHEN g = 3 THEN 'OPEN' ELSE 'CHECKBOXES' END)::"IntroType", CASE WHEN g = 3 THEN 'هل لديك ملاحظة قبل الامتحان؟' ELSE 'أتعهد بالاعتماد على نفسي' END, CASE WHEN g = 3 THEN '{}'::text[] ELSE ARRAY['أوافق'] END, g < 3, e.created_at
  FROM exams e, generate_series(1, 3) g WHERE e.type = 'FINAL' AND e.starts_at IS NOT NULL`)
await step('intro answers', () => db.$executeRaw`
  INSERT INTO exam_intro_answers (attempt_id, intro_question_id, text, boxes)
  SELECT a.id, q.id, CASE WHEN q.type = 'OPEN' THEN 'لا توجد ملاحظات، بارك الله فيكم' END, CASE WHEN q.type = 'OPEN' THEN '{}'::int[] ELSE ARRAY[0] END FROM exam_attempts a JOIN exam_intro_questions q ON q.exam_id = a.exam_id`)

await step('books', async () => {
  const year = a.years.get(2024)!
  for (const s of a.subjects) for (const startYearId of [null, year]) await db.$transaction(async (tx) => {
    const editionId = randomUUID(), files = [randomUUID(), randomUUID()]
    await tx.$executeRaw`INSERT INTO book_editions (id, subject_id, start_year_id, current_file_id, updated_at) VALUES (${editionId}::uuid, ${s.id}::uuid, ${startYearId}::uuid, ${files[1]}::uuid, now())`
    for (const f of files) await tx.bookFile.create({ data: { id: f, editionId, originalName: 'كتاب المادة.pdf', sizeBytes: 90_000_000, pageCount: 320, contentHash: randomUUID(), uploadedById: a.admin, uploadedAt: new Date('2022-08-10') } })
  })
  return 96
})
await step('positions', () => db.$executeRaw`
  INSERT INTO reading_positions (user_id, edition_id, page, updated_at)
  SELECT DISTINCT e.student_id, b.id, 1 + floor(random() * 300)::int, now() FROM enrollments e JOIN offerings o ON o.id = e.offering_id JOIN book_editions b ON b.subject_id = o.subject_id ON CONFLICT DO NOTHING`)

// The audit log that all this writes
const audit = (name: string, sql: Promise<number>) => step(`audit ${name}`, () => sql)
await audit('attendance', db.$executeRaw`INSERT INTO audit_logs (id, user_id, action, details, ip_address, created_at)
  SELECT gen_random_uuid(), saved_by_id, 'attendance_recorded', jsonb_build_object('lectureId', lecture_id, 'studentId', student_id, 'old', null, 'new', status), '10.1.2.3', saved_at FROM attendance_values`)
await audit('attempts', db.$executeRaw`INSERT INTO audit_logs (id, user_id, action, details, ip_address, created_at)
  SELECT gen_random_uuid(), student_id, k.action, jsonb_build_object('examId', exam_id, 'attemptId', id), '10.1.2.3', CASE WHEN k.nr = 1 THEN started_at ELSE ends_at END FROM exam_attempts, (VALUES (1, 'exam_attempt_started'), (2, 'exam_attempt_submitted')) k (nr, action)`)
await audit('grades', db.$executeRaw`INSERT INTO audit_logs (id, user_id, action, details, ip_address, created_at)
  SELECT gen_random_uuid(), saved_by_id, 'activities_grade_recorded', jsonb_build_object('enrollmentId', enrollment_id, 'offeringId', offering_id, 'new', value::text, 'outOf', out_of::text), '10.1.2.3', saved_at FROM entered_grades`)
await audit('releases', db.$executeRaw`INSERT INTO audit_logs (id, user_id, action, details, ip_address, created_at)
  SELECT gen_random_uuid(), released_by_id, 'subject_grade_released', jsonb_build_object('enrollmentId', enrollment_id, 'grade', '80', 'passed', true, 'warnings', '[]'::jsonb), '10.1.2.3', released_at FROM grade_releases`)
await audit('enrollments', db.$executeRaw`INSERT INTO audit_logs (id, user_id, action, details, ip_address, created_at)
  SELECT gen_random_uuid(), ${a.admin}::uuid, 'enrollment_created', jsonb_build_object('actionId', start_action_id, 'studentId', student_id, 'offeringId', offering_id, 'enrollmentId', id, 'countedStudyYear', counted_study_year, 'warnings', '[]'::jsonb), '10.1.2.3', created_at FROM enrollments`)
await audit('lectures', db.$executeRaw`INSERT INTO audit_logs (id, user_id, action, details, ip_address, created_at)
  SELECT gen_random_uuid(), ${a.admin}::uuid, 'lecture_created', jsonb_build_object('lectureId', id, 'offeringId', offering_id, 'old', null, 'new', jsonb_build_object('day', day, 'start', '16:00', 'end', '17:30'), 'warnings', '[]'::jsonb), '10.1.2.3', created_at FROM lectures`)

await step('login attempts', () => db.$executeRaw`
  INSERT INTO login_attempts (id, phone_number, id_number_hmac, ip_address, attempted_at, successful)
  SELECT gen_random_uuid(), u.phone_number, u.id_number_hmac, '10.' || (g % 200) || '.' || (abs(hashtext(u.id::text)) % 250) || '.1', '2026-12-28'::timestamptz - random() * interval '364 days', true
  FROM users u, generate_series(1, 130) g WHERE u.deactivated_at IS NULL`)
await step('failures', () => db.$executeRaw`
  INSERT INTO login_attempts (id, phone_number, id_number_hmac, ip_address, attempted_at, successful)
  SELECT gen_random_uuid(), u.phone_number, md5(random()::text), '10.1.1.1', '2026-12-28'::timestamptz - random() * interval '30 days', false FROM users u, generate_series(1, 5) g`)
await audit('failures', db.$executeRaw`INSERT INTO audit_logs (id, user_id, action, details, ip_address, created_at)
  SELECT gen_random_uuid(), null, 'login_failed', '{}'::jsonb, '10.1.1.1', '2026-12-28'::timestamptz - random() * interval '4 years' FROM generate_series(1, 30000)`)

const sizes = await db.$queryRaw<{ t: string; n: number; mb: number }[]>`SELECT relname::text AS t, n_live_tup::int AS n, (pg_total_relation_size(relid) / 1e6)::float AS mb FROM pg_stat_user_tables ORDER BY 3 DESC`
await db.$executeRaw`VACUUM ANALYZE`
console.table(sizes.slice(0, 25))

// Who opens the pages. The third student of the oldest intake that is still here has four years
const veteran = await db.$queryRaw<{ id: string }[]>`SELECT student_id AS id FROM enrollments e JOIN users u ON u.id = e.student_id WHERE u.deactivated_at IS NULL GROUP BY 1 HAVING count(DISTINCT started_on) >= 5 ORDER BY count(*) DESC, 1 LIMIT 1`
const session = async (userId: string) => (await db.$transaction((tx) => createSession(tx, userId, null, true))).token
writeFileSync(new URL('./who.json', import.meta.url), JSON.stringify({
  admin: { id: a.admin, token: await session(a.admin) }, teacher: { id: a.teachers[0], token: await session(a.teachers[0]) },
  normalTeacher: { id: a.teachers[3], token: await session(a.teachers[3]) }, student: { id: veteran[0].id, token: await session(veteran[0].id) },
}, null, 1))
console.log(`${Math.round((performance.now() - t0) / 1000)} s`)
await db.$disconnect()

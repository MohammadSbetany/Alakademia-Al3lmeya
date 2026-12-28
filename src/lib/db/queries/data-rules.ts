import { Prisma, type Role } from '@/generated/prisma/client'
import { DATABASE_RULES } from './database-rules'

type Tx = Prisma.TransactionClient

// What must always be true in the data, and what no constraint of the database can hold, or not for rows that a restore brings
// back (a trigger looks only at new rows). Each query finds the rows that are wrong, as `id`. An ID may have the name of its table
// in front, but never a name, a phone number or a value of an ID number: the operator copies the output into a report

export type DataRule = { name: string; broken: Prisma.Sql }

/** The latest row of each part, of entered_grades or exam_result_decisions */
const latest = (table: Prisma.Sql) => Prisma.sql`
  SELECT DISTINCT ON (enrollment_id, exam_id) * FROM ${table} ORDER BY enrollment_id, exam_id, number DESC`

/** `rows`: IDs, and in `user_id` the account that must have this role */
const onlyOfRole = (role: Role, rows: Prisma.Sql) => Prisma.sql`
  SELECT x.id FROM (${rows}) x JOIN users u ON u.id = x.user_id WHERE u.role <> ${role}::"Role"`

export const DATA_RULES: DataRule[] = [
  // ---- Accounts ----
  {
    name: 'At least one active admin exists',
    broken: Prisma.sql`SELECT 'users' AS id WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'ADMIN' AND deactivated_at IS NULL)`,
  },
  {
    name: 'Every account has a readable value of its ID number',
    broken: Prisma.sql`SELECT id FROM users WHERE id_number_hmac !~ '^[0-9a-f]{64}$'`,
  },
  {
    name: 'Every account was made by the site and has the role that it got then',
    broken: Prisma.sql`
      SELECT u.id FROM users u LEFT JOIN audit_logs a ON a.details->>'accountId' = u.id::text
        AND a.action IN ('account_created', 'admin_created', 'system_initialized')
      WHERE a.details->>'role' IS DISTINCT FROM u.role::text`,
  },
  {
    name: 'No deactivated account is logged in',
    broken: Prisma.sql`SELECT s.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.deactivated_at IS NOT NULL`,
  },
  {
    name: 'Only students are in classes, take exams and recite',
    broken: onlyOfRole('STUDENT', Prisma.sql`
      SELECT 'student_actions ' || id AS id, student_id AS user_id FROM student_actions
      UNION ALL SELECT 'class_memberships ' || id, student_id FROM class_memberships
      UNION ALL SELECT 'exam_attempts ' || id, student_id FROM exam_attempts
      UNION ALL SELECT 'exam_makeups ' || id, student_id FROM exam_makeups
      UNION ALL SELECT 'makeup_requests ' || id, student_id FROM makeup_requests
      UNION ALL SELECT 'practice_exams ' || id, student_id FROM practice_exams
      UNION ALL SELECT 'question_reports ' || id, student_id FROM question_reports
      UNION ALL SELECT 'semester_recitations ' || id, student_id FROM semester_recitations
      UNION ALL SELECT 'year3_recitations ' || id, student_id FROM year3_recitations`),
  },
  {
    name: 'Only teachers teach',
    broken: onlyOfRole('TEACHER', Prisma.sql`SELECT id, teacher_id AS user_id FROM teacher_assignments`),
  },
  {
    name: 'Only admins changed classes and released grades',
    broken: onlyOfRole('ADMIN', Prisma.sql`
      SELECT 'student_actions ' || id AS id, recorded_by_id AS user_id FROM student_actions
      UNION ALL SELECT 'teacher_assignments ' || id, unnest(ARRAY[started_by_id, ended_by_id]) FROM teacher_assignments
      UNION ALL SELECT 'grade_releases ' || id, unnest(ARRAY[released_by_id, ended_by_id]) FROM grade_releases
      UNION ALL SELECT 'exam_result_decisions ' || id, decided_by_id FROM exam_result_decisions`),
  },
  {
    name: 'No student saved questions, exams, grades, attendance or recitations',
    broken: Prisma.sql`
      SELECT x.id FROM (
        SELECT 'question_versions of ' || question_id AS id, saved_by_id AS by_id FROM question_versions
        UNION ALL SELECT 'questions ' || id, added_by_id FROM questions
        UNION ALL SELECT 'question_imports ' || id, created_by_id FROM question_imports
        UNION ALL SELECT 'exams ' || id, created_by_id FROM exams
        UNION ALL SELECT 'exam_makeups ' || id, created_by_id FROM exam_makeups
        UNION ALL SELECT 'makeup_requests ' || id, decided_by_id FROM makeup_requests
        UNION ALL SELECT 'entered_grades ' || id, saved_by_id FROM entered_grades
        UNION ALL SELECT 'attendance_values ' || id, saved_by_id FROM attendance_values
        UNION ALL SELECT 'semester_recitations ' || id, recorded_by_id FROM semester_recitations
        UNION ALL SELECT 'semester_recitation_changes ' || id, changed_by_id FROM semester_recitation_changes
        UNION ALL SELECT 'year3_recitations ' || id, recorded_by_id FROM year3_recitations
        UNION ALL SELECT 'year3_recitation_changes ' || id, changed_by_id FROM year3_recitation_changes
        UNION ALL SELECT 'book_files ' || id, uploaded_by_id FROM book_files
      ) x JOIN users u ON u.id = x.by_id WHERE u.role = 'STUDENT'`,
  },

  // ---- Classes and students ----
  {
    name: 'A class and its subjects are in the same academic year',
    broken: Prisma.sql`
      SELECT cs.id FROM class_subjects cs JOIN classes c ON c.id = cs.class_id JOIN offerings o ON o.id = cs.offering_id
      WHERE cs.removed_at IS NULL AND c.academic_year_id <> o.academic_year_id`,
  },
  {
    name: 'Every subject of a semester has a class, a midterm and a final',
    broken: Prisma.sql`
      SELECT o.id FROM offerings o
      WHERE NOT EXISTS (SELECT 1 FROM class_subjects cs WHERE cs.offering_id = o.id)
        OR (SELECT count(*) FROM exams e WHERE e.offering_id = o.id AND e.type IN ('MIDTERM', 'FINAL')) <> 2`,
  },
  {
    name: 'A student is only in subjects of the own class',
    broken: Prisma.sql`
      SELECT e.id FROM enrollments e JOIN class_memberships m ON m.id = e.membership_id
      WHERE NOT EXISTS (SELECT 1 FROM class_subjects cs WHERE cs.class_id = m.class_id AND cs.offering_id = e.offering_id)`,
  },
  {
    name: 'Nobody is in a subject of a class that was added by mistake',
    broken: Prisma.sql`
      SELECT e.id FROM enrollments e JOIN class_memberships m ON m.id = e.membership_id
      WHERE e.ended_on IS NULL AND m.mistake_action_id IS NOT NULL`,
  },
  {
    name: 'Nobody is in a class for single subjects without a subject',
    broken: Prisma.sql`
      SELECT m.id FROM class_memberships m
      WHERE m.kind = 'SUBJECT_ONLY' AND m.ended_on IS NULL AND m.result IS NULL AND m.mistake_action_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.membership_id = m.id AND e.ended_on IS NULL)`,
  },
  {
    name: 'The class of every subject is the one of its last move',
    broken: Prisma.sql`
      SELECT e.id FROM enrollments e
      JOIN LATERAL (
        SELECT max(v.created_at) AS at FROM enrollment_moves v WHERE v.enrollment_id = e.id HAVING count(*) > 0
      ) last ON true
      WHERE NOT EXISTS (
        SELECT 1 FROM enrollment_moves v
        WHERE v.enrollment_id = e.id AND v.created_at = last.at AND v.to_membership_id = e.membership_id)`,
  },
  {
    name: 'A move is between two classes of the same student',
    broken: Prisma.sql`
      SELECT v.id FROM enrollment_moves v JOIN enrollments e ON e.id = v.enrollment_id
      JOIN class_memberships a ON a.id = v.from_membership_id JOIN class_memberships b ON b.id = v.to_membership_id
      WHERE a.student_id <> e.student_id OR b.student_id <> e.student_id`,
  },
  {
    name: 'A transfer continues the same subject in the same semester',
    broken: Prisma.sql`
      SELECT n.id FROM enrollments n JOIN enrollments old ON old.id = n.transferred_from_id
      JOIN offerings a ON a.id = old.offering_id JOIN offerings b ON b.id = n.offering_id
      WHERE old.student_id <> n.student_id OR a.subject_id <> b.subject_id OR a.semester <> b.semester`,
  },
  {
    name: 'A subject counts for the study year of its class, unless something else was saved',
    broken: Prisma.sql`
      SELECT e.id FROM enrollments e JOIN class_memberships m ON m.id = e.membership_id JOIN classes c ON c.id = m.class_id
      WHERE e.counted_year_source = 'CLASS' AND e.counted_study_year <> c.study_year`,
  },
  {
    name: 'Every step of a student is a step of this student',
    broken: Prisma.sql`
      SELECT x.id FROM (
        SELECT 'class_memberships ' || id AS id, student_id, unnest(ARRAY[start_action_id, end_action_id, result_action_id, mistake_action_id]) AS action_id
        FROM class_memberships
        UNION ALL SELECT 'enrollments ' || id, student_id, unnest(ARRAY[start_action_id, end_action_id]) FROM enrollments
        UNION ALL SELECT 'enrollment_moves ' || v.id, e.student_id, v.action_id FROM enrollment_moves v JOIN enrollments e ON e.id = v.enrollment_id
      ) x JOIN student_actions a ON a.id = x.action_id WHERE a.student_id <> x.student_id`,
  },
  {
    name: 'A recitation is cancelled exactly when its history says so',
    broken: Prisma.sql`
      SELECT 'semester_recitations ' || r.id AS id FROM semester_recitations r
      WHERE (r.cancelled_at IS NOT NULL) <> EXISTS (SELECT 1 FROM semester_recitation_changes h WHERE h.recitation_id = r.id AND h.cancelled)
      UNION ALL
      SELECT 'year3_recitations ' || r.id FROM year3_recitations r
      WHERE (r.cancelled_at IS NOT NULL) <> EXISTS (SELECT 1 FROM year3_recitation_changes h WHERE h.recitation_id = r.id AND h.cancelled)`,
  },

  // ---- Attendance ----
  {
    name: 'Attendance is of a student of the lecture, with the class of that day',
    broken: Prisma.sql`
      SELECT 'lecture ' || a.lecture_id || ' student ' || a.student_id AS id FROM attendance a
      JOIN enrollments e ON e.id = a.enrollment_id JOIN lectures l ON l.id = a.lecture_id JOIN class_memberships m ON m.id = a.membership_id
      WHERE e.student_id <> a.student_id OR e.offering_id <> l.offering_id
        OR NOT EXISTS (SELECT 1 FROM class_subjects cs WHERE cs.class_id = m.class_id AND cs.offering_id = l.offering_id)`,
  },
  {
    name: 'Attendance is what its history says',
    broken: Prisma.sql`
      SELECT 'lecture ' || a.lecture_id || ' student ' || a.student_id AS id FROM attendance a
      WHERE NOT EXISTS (
        SELECT 1 FROM attendance_values v
        WHERE v.lecture_id = a.lecture_id AND v.student_id = a.student_id AND v.status IS NOT DISTINCT FROM a.status
          AND v.saved_at = (SELECT max(x.saved_at) FROM attendance_values x WHERE x.lecture_id = a.lecture_id AND x.student_id = a.student_id))`,
  },
  {
    name: 'Every saved attendance is in the audit log',
    broken: Prisma.sql`
      SELECT 'lecture ' || v.lecture_id || ' student ' || v.student_id AS id
      FROM (SELECT lecture_id::text, student_id::text, count(*) FROM attendance_values GROUP BY 1, 2) v
      LEFT JOIN (
        SELECT details->>'lectureId' AS lecture_id, details->>'studentId' AS student_id, count(*) FROM audit_logs
        WHERE action IN ('attendance_recorded', 'attendance_changed', 'attendance_cleared') GROUP BY 1, 2
      ) a USING (lecture_id, student_id)
      WHERE v.count > coalesce(a.count, 0)`,
  },

  // ---- Questions and exams ----
  {
    name: 'Every version of a question has its right answer',
    broken: Prisma.sql`
      SELECT v.question_id || ' version ' || v.number AS id FROM question_versions v
      LEFT JOIN answer_keys k ON k.question_id = v.question_id AND k.number = v.number WHERE k.question_id IS NULL`,
  },
  {
    name: 'The question bank shows a version of its own, never one that is only for an exam',
    broken: Prisma.sql`
      SELECT q.id FROM questions q JOIN question_versions v ON v.question_id = q.id AND v.number = q.version
      WHERE v.only_for_exam_id IS NOT NULL OR (v.exact_key, v.similar_key) IS DISTINCT FROM (q.exact_key, q.similar_key)`,
  },
  {
    name: 'A version for one exam is in no other exam and in no practice exam',
    broken: Prisma.sql`
      SELECT 'exam_questions ' || x.id AS id FROM exam_questions x JOIN question_versions v ON v.question_id = x.question_id AND v.number = x.version
      WHERE v.only_for_exam_id <> x.exam_id
      UNION ALL
      SELECT 'practice_exams ' || x.practice_exam_id FROM practice_questions x
      JOIN question_versions v ON v.question_id = x.question_id AND v.number = x.version WHERE v.only_for_exam_id IS NOT NULL`,
  },
  {
    name: 'Every import has all its questions, in its subject',
    broken: Prisma.sql`
      SELECT i.id FROM question_imports i LEFT JOIN questions q ON q.import_id = i.id AND q.subject_id = i.subject_id
      GROUP BY i.id HAVING count(q.id) <> i.count
      UNION ALL SELECT i.id FROM question_imports i JOIN questions q ON q.import_id = i.id WHERE q.subject_id <> i.subject_id`,
  },
  {
    name: 'The questions of an exam are of its subject',
    broken: Prisma.sql`
      SELECT x.id FROM exam_questions x JOIN exams e ON e.id = x.exam_id JOIN offerings o ON o.id = e.offering_id
      JOIN questions q ON q.id = x.question_id WHERE q.subject_id <> o.subject_id`,
  },
  {
    name: 'A published exam has questions, and a draft has no students and no results',
    broken: Prisma.sql`
      SELECT e.id FROM exams e WHERE CASE WHEN e.published_at IS NULL
        THEN e.released_at IS NOT NULL OR EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = e.id)
        ELSE e.cancelled_at IS NULL AND NOT EXISTS (SELECT 1 FROM exam_questions x WHERE x.exam_id = e.id AND x.state = 'IN') END`,
  },

  // ---- Taking exams ----
  {
    name: 'An attempt is of a student who takes the subject of the exam',
    broken: Prisma.sql`
      SELECT a.id FROM exam_attempts a JOIN enrollments n ON n.id = a.enrollment_id JOIN exams e ON e.id = a.exam_id
      WHERE n.student_id <> a.student_id OR n.offering_id <> e.offering_id`,
  },
  {
    name: 'No student has two attempts in one exam at the same time',
    broken: Prisma.sql`
      SELECT b.id FROM exam_attempts a JOIN exam_attempts b ON b.exam_id = a.exam_id AND b.student_id = a.student_id AND b.id <> a.id
      WHERE (b.started_at, b.id) > (a.started_at, a.id) AND b.started_at < a.ends_at`,
  },
  {
    name: 'Every attempt is in the audit log',
    broken: Prisma.sql`
      SELECT a.id FROM exam_attempts a WHERE NOT EXISTS (
        SELECT 1 FROM audit_logs l WHERE l.action = 'exam_attempt_started' AND l.details->>'attemptId' = a.id::text)`,
  },
  {
    name: 'The questions of an attempt are of its exam',
    broken: Prisma.sql`
      SELECT DISTINCT a.id FROM exam_attempts a CROSS JOIN unnest(a.question_order) AS o (id)
      LEFT JOIN exam_questions x ON x.id = o.id AND x.exam_id = a.exam_id WHERE x.id IS NULL`,
  },
  {
    name: 'No answer was saved outside of the time of the attempt',
    broken: Prisma.sql`
      SELECT DISTINCT a.id FROM exam_answers x JOIN exam_attempts a ON a.id = x.attempt_id
      WHERE x.saved_at > a.ends_at OR x.saved_at < a.started_at`,
  },
  {
    name: 'No answer is to a question that left the exam before its start',
    broken: Prisma.sql`
      SELECT DISTINCT a.attempt_id AS id FROM exam_answers a JOIN exam_questions x ON x.id = a.exam_question_id WHERE x.state = 'DROPPED'`,
  },
  {
    name: 'An answer before the exam is to a question of this exam, and fits it',
    broken: Prisma.sql`
      SELECT DISTINCT a.id FROM exam_intro_answers x JOIN exam_attempts a ON a.id = x.attempt_id
      JOIN exam_intro_questions q ON q.id = x.intro_question_id
      WHERE q.exam_id <> a.exam_id OR (q.type = 'OPEN') <> (x.text IS NOT NULL)
        OR EXISTS (SELECT 1 FROM unnest(x.boxes) b WHERE b >= cardinality(q.boxes))`,
  },
  {
    name: 'An accepted request has a makeup exam of the same student and exam',
    broken: Prisma.sql`
      SELECT r.id FROM makeup_requests r JOIN exam_makeups m ON m.id = r.makeup_id
      WHERE m.student_id <> r.student_id OR m.exam_id <> r.exam_id`,
  },
  {
    name: 'Nobody goes on in a makeup exam that was withdrawn',
    broken: Prisma.sql`
      SELECT a.id FROM exam_attempts a JOIN exam_makeups m ON m.id = a.makeup_id
      WHERE m.withdrawn_at IS NOT NULL AND a.ends_at > m.withdrawn_at`,
  },

  // ---- Practice exams ----
  {
    name: 'A practice exam has all its questions, from its subject',
    broken: Prisma.sql`
      SELECT p.id FROM practice_exams p LEFT JOIN practice_questions x ON x.practice_exam_id = p.id
      LEFT JOIN questions q ON q.id = x.question_id AND q.subject_id = p.subject_id
      GROUP BY p.id HAVING count(q.id) <> p.question_count OR count(*) <> p.question_count OR max(x.place) <> p.question_count`,
  },
  {
    name: 'The score of a practice exam is the number of right answers',
    broken: Prisma.sql`
      SELECT p.id FROM practice_exams p JOIN practice_questions x ON x.practice_exam_id = p.id
      LEFT JOIN answer_keys k ON k.question_id = x.question_id AND k.number = x.version AND k.correct_key = x.option_key
      WHERE p.submitted_at IS NOT NULL GROUP BY p.id HAVING count(k.question_id) <> p.score`,
  },
  {
    name: 'A report from an exam is about a question of this exam, by a student who took it',
    broken: Prisma.sql`
      SELECT r.id FROM question_reports r WHERE r.exam_id IS NOT NULL AND (
        NOT EXISTS (SELECT 1 FROM exam_questions q WHERE q.exam_id = r.exam_id AND q.question_id = r.question_id)
        OR NOT EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = r.exam_id AND a.student_id = r.student_id))`,
  },

  // ---- Grades ----
  {
    name: 'The history of every grade has no gap',
    broken: Prisma.sql`
      SELECT 'entered_grades of ' || enrollment_id AS id FROM entered_grades GROUP BY enrollment_id, exam_id HAVING max(number) <> count(*)
      UNION ALL
      SELECT 'exam_result_decisions of ' || enrollment_id FROM exam_result_decisions GROUP BY enrollment_id, exam_id HAVING max(number) <> count(*)`,
  },
  {
    name: 'A practice exam of a teacher (0%) has no grades',
    broken: Prisma.sql`
      SELECT 'entered_grades ' || g.id AS id FROM entered_grades g JOIN exams e ON e.id = g.exam_id WHERE e.type = 'DEMO'
      UNION ALL SELECT 'exam_result_decisions ' || d.id FROM exam_result_decisions d JOIN exams e ON e.id = d.exam_id WHERE e.type = 'DEMO'`,
  },
  {
    name: 'A grade is of the same student as its exam or its old class',
    broken: Prisma.sql`
      SELECT d.id FROM exam_result_decisions d JOIN enrollments e ON e.id = d.enrollment_id
      LEFT JOIN exam_attempts a ON a.id = d.attempt_id LEFT JOIN enrollments old ON old.id = d.moved_from_id
      WHERE a.student_id <> e.student_id OR old.student_id <> e.student_id`,
  },
  {
    name: 'A final grade has all its parts',
    broken: Prisma.sql`
      WITH RECURSIVE entered AS (${latest(Prisma.sql`entered_grades`)}),
      released AS (
        SELECT e.id, e.offering_id, o.activities_percentage FROM grade_releases r JOIN enrollments e ON e.id = r.enrollment_id
        JOIN offerings o ON o.id = e.offering_id WHERE r.ended_at IS NULL
      ),
      -- The activities can come from the class before a transfer
      sources (id, source_id) AS (
        SELECT id, id FROM released
        UNION SELECT s.id, e.transferred_from_id FROM sources s JOIN enrollments e ON e.id = s.source_id WHERE e.transferred_from_id IS NOT NULL
      )
      SELECT r.id FROM released r WHERE r.activities_percentage > 0 AND NOT EXISTS (
        SELECT 1 FROM sources s JOIN entered g ON g.enrollment_id = s.source_id AND g.exam_id IS NULL AND g.value IS NOT NULL WHERE s.id = r.id)
      UNION
      SELECT r.id FROM released r JOIN exams x ON x.offering_id = r.offering_id AND x.percentage > 0 AND x.cancelled_at IS NULL
      WHERE NOT EXISTS (SELECT 1 FROM entered g WHERE g.enrollment_id = r.id AND g.exam_id = x.id AND g.value IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM exam_result_decisions d WHERE d.enrollment_id = r.id AND d.exam_id = x.id AND d.kind = 'USED')`,
  },
  {
    name: 'Every release of a grade, and its end, is in the audit log',
    broken: Prisma.sql`
      SELECT r.id AS id FROM (
        SELECT enrollment_id::text AS id, count(*) AS released, count(ended_at) AS ended FROM grade_releases GROUP BY 1
      ) r LEFT JOIN (
        SELECT details->>'enrollmentId' AS id, count(*) FILTER (WHERE action = 'subject_grade_released') AS released,
          count(*) FILTER (WHERE action = 'subject_grade_release_ended') AS ended
        FROM audit_logs WHERE action IN ('subject_grade_released', 'subject_grade_release_ended') GROUP BY 1
      ) a USING (id)
      WHERE r.released <> coalesce(a.released, 0) OR r.ended <> coalesce(a.ended, 0)`,
  },
  {
    name: 'Every grade that somebody entered is in the audit log',
    broken: Prisma.sql`
      SELECT g.id AS id FROM (SELECT enrollment_id::text AS id, count(*) FROM entered_grades GROUP BY 1) g
      LEFT JOIN (
        SELECT details->>'enrollmentId' AS id, count(*) FROM audit_logs
        WHERE action IN ('activities_grade_recorded', 'activities_grade_changed', 'activities_grade_cleared', 'admin_grade_saved',
          'admin_grade_removed', 'exam_result_accepted') GROUP BY 1
      ) a USING (id)
      WHERE g.count > coalesce(a.count, 0)`,
  },

  // ---- Books ----
  {
    name: 'A file of a book is not also an unfinished upload',
    broken: Prisma.sql`SELECT f.id FROM book_files f JOIN book_uploads u ON u.id = f.id`,
  },
]

/** Of the rows that are wrong, so many are named */
const EXAMPLES = 5

export type BrokenRows = { count: number; ids: string[] }

/** How many rows break this rule, and the first few of them */
export async function findBroken(tx: Tx, rule: DataRule): Promise<BrokenRows> {
  const [row] = await tx.$queryRaw<[BrokenRows]>`
    WITH broken AS MATERIALIZED (${rule.broken})
    SELECT count(*)::int AS count, coalesce((array_agg(id::text ORDER BY id::text))[1:${EXAMPLES}::int], '{}') AS ids FROM broken`
  return row
}

/**
 * The rules of the database itself that are missing or switched off, for example after a repair by hand. `ids`: their names.
 * `internal`: the triggers of PostgreSQL that hold the foreign keys
 */
export async function findMissingRules(tx: Tx): Promise<BrokenRows> {
  const [row] = await tx.$queryRaw<[BrokenRows]>`
    WITH on_now AS (
      SELECT tgrelid::regclass || '.' || tgname AS name FROM pg_trigger WHERE NOT tgisinternal AND tgenabled IN ('O', 'A')
      UNION SELECT conrelid::regclass || '.' || conname FROM pg_constraint
        WHERE connamespace = 'public'::regnamespace AND contype <> 'n' AND convalidated
      UNION SELECT indrelid::regclass || '.' || indexrelid::regclass FROM pg_index WHERE indisunique AND indisvalid
    ), missing AS (
      SELECT name FROM unnest(${DATABASE_RULES}::text[]) AS name EXCEPT SELECT name FROM on_now
      UNION SELECT tgrelid::regclass || ' (foreign keys)' FROM pg_trigger WHERE tgisinternal AND tgenabled NOT IN ('O', 'A')
    )
    SELECT count(*)::int AS count, coalesce((array_agg(name ORDER BY name))[1:${EXAMPLES}::int], '{}') AS ids FROM missing`
  return row
}

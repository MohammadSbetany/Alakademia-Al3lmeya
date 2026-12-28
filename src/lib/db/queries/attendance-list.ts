import { Prisma } from '@/generated/prisma/client'

/**
 * Who belongs to which lecture (Requirement 5). The only definition: pages, saving, warnings and later specs use it.
 * It gives the start of a WITH query. After it, `attendance_list` has one row per lecture and student:
 *   lecture_id, student_id, enrollment_id, membership_id, status, listed (false: only kept because of 5.4), until
 *
 * `lectures` selects lecture_id, offering_id and day. A lecture that is not saved yet has its new ID already, so it
 * works too.
 */
export const withAttendanceList = (lectures: Prisma.Sql, studentId?: string) => Prisma.sql`
  WITH wanted AS MATERIALIZED (${lectures}),
  taken AS (
    -- 5.2: a transfer date belongs only to the new class. 5.3: a completed enrollment has no end, but its class may have
    SELECT e.id, e.student_id, e.offering_id, e.membership_id, e.started_on, e.created_at, COALESCE(LEAST(
      e.ended_on - (e.end_kind = 'TRANSFERRED')::int,
      CASE WHEN cm.mistake_action_id IS NULL THEN cm.ended_on - (cm.end_kind = 'TRANSFERRED')::int END
    ), 'infinity') AS last_day
    FROM enrollments e JOIN class_memberships cm ON cm.id = e.membership_id
    WHERE e.offering_id IN (SELECT offering_id FROM wanted)
      ${studentId ? Prisma.sql`AND e.student_id = ${studentId}::uuid` : Prisma.empty}
  ),
  steps AS (
    -- With which class: the first one, then one step for each move, in the order in which admin saved them
    SELECT t.id, '-infinity'::timestamptz AS saved_at, t.started_on AS from_day, COALESCE((
      SELECT m.from_membership_id FROM enrollment_moves m WHERE m.enrollment_id = t.id ORDER BY m.created_at LIMIT 1
    ), t.membership_id) AS membership_id
    FROM taken t
    UNION ALL
    SELECT m.enrollment_id, m.created_at, m.moved_on, m.to_membership_id
    FROM enrollment_moves m JOIN taken t ON t.id = m.enrollment_id
  ),
  periods AS (
    -- Until the next class. A class marked as a mistake between two valid ones is no gap: the enrollment continued (5.9)
    SELECT s.id, s.membership_id, s.from_day, cm.mistake_action_id IS NULL AS valid, COALESCE(
      min(s.from_day) FILTER (WHERE cm.mistake_action_id IS NULL) OVER later, min(s.from_day) OVER later, 'infinity'
    ) - 1 AS to_day
    FROM steps s JOIN class_memberships cm ON cm.id = s.membership_id
    WINDOW later AS (PARTITION BY s.id ORDER BY s.saved_at ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING)
  ),
  attended AS (
    SELECT t.student_id, t.offering_id, t.id AS enrollment_id, p.membership_id, p.from_day, t.created_at,
      LEAST(p.to_day, t.last_day) AS to_day,
      max(LEAST(p.to_day, t.last_day)) OVER (PARTITION BY t.id) AS until
    FROM periods p JOIN taken t ON t.id = p.id
    WHERE p.valid AND p.from_day <= LEAST(p.to_day, t.last_day)
  ),
  listed AS (
    -- 5.5: once, also if one enrollment ended and another one started on this day
    SELECT DISTINCT ON (w.lecture_id, a.student_id) w.lecture_id, a.student_id, a.enrollment_id, a.membership_id, a.until
    FROM wanted w
    JOIN attended a ON a.offering_id = w.offering_id AND w.day BETWEEN a.from_day AND a.to_day
    JOIN users u ON u.id = a.student_id
    WHERE u.deactivated_at IS NULL OR w.day <= (u.deactivated_at AT TIME ZONE 'Asia/Hebron')::date -- 5.8, 5.9
    ORDER BY w.lecture_id, a.student_id, a.from_day DESC, a.created_at DESC
  ),
  recorded AS (
    SELECT w.lecture_id, r.student_id, r.enrollment_id, r.membership_id, r.status, m.mistake_action_id IS NOT NULL AS mistake
    FROM wanted w
    JOIN attendance r ON r.lecture_id = w.lecture_id AND r.status IS NOT NULL
      ${studentId ? Prisma.sql`AND r.student_id = ${studentId}::uuid` : Prisma.empty}
    JOIN class_memberships m ON m.id = r.membership_id
  ),
  attendance_list AS (
    SELECT lecture_id, student_id, COALESCE(l.enrollment_id, r.enrollment_id) AS enrollment_id,
      COALESCE(l.membership_id, r.membership_id) AS membership_id, r.status, l.lecture_id IS NOT NULL AS listed, l.until
    FROM listed l FULL JOIN recorded r USING (lecture_id, student_id)
    WHERE l.lecture_id IS NOT NULL OR NOT r.mistake -- 5.4 and 5.7
  )`

/** Lectures that exist, for example Prisma.sql`l.id = ...` */
export const existingLectures = (where: Prisma.Sql) =>
  Prisma.sql`SELECT l.id AS lecture_id, l.offering_id, l.day FROM lectures l WHERE ${where}`

/**
 * The lectures of `where` that can have a listed student without a status. Never leaves one out, but it can have a few too many:
 * withAttendanceList() decides. After some years this is a hundred lectures in place of thousands.
 * It counts, for each lecture, the students of the offering without those who were not registered on its day. That is at least
 * the list, and only they are looked up one by one. Everybody with a status is or was a student of the offering (5.10)
 */
export const maybeIncomplete = (where: Prisma.Sql) => Prisma.sql`l.id IN (
  WITH asked AS MATERIALIZED (SELECT l.id, l.offering_id, l.day FROM lectures l WHERE ${where}),
  -- The days of "taken" above, or a day more. A move can have an earlier date than the enrollment
  registered AS MATERIALIZED (
    SELECT e.offering_id, e.student_id,
      COALESCE(LEAST(e.ended_on, CASE WHEN cm.mistake_action_id IS NULL THEN cm.ended_on END), 'infinity') AS last_day,
      CASE WHEN EXISTS (SELECT 1 FROM enrollment_moves m WHERE m.enrollment_id = e.id) THEN '-infinity' ELSE e.started_on END AS first_day
    FROM enrollments e JOIN class_memberships cm ON cm.id = e.membership_id WHERE e.offering_id IN (SELECT offering_id FROM asked)
  ),
  people AS MATERIALIZED (
    SELECT r.offering_id, r.student_id, bool_or(r.first_day <= d.first_day AND r.last_day >= d.last_day) AS always
    FROM registered r JOIN (SELECT offering_id, min(day) AS first_day, max(day) AS last_day FROM asked GROUP BY offering_id) d USING (offering_id)
    GROUP BY r.offering_id, r.student_id
  ),
  outside AS (
    SELECT q.id, count(*) AS students, count(a.status) AS recorded
    FROM people p JOIN asked q USING (offering_id)
    -- LIMIT: one look into the index for each of these few, never the whole table
    LEFT JOIN LATERAL (SELECT status FROM attendance WHERE lecture_id = q.id AND student_id = p.student_id LIMIT 1) a ON true
    WHERE NOT p.always AND NOT EXISTS (
      SELECT 1 FROM registered r
      WHERE r.offering_id = p.offering_id AND r.student_id = p.student_id AND q.day BETWEEN r.first_day AND r.last_day
    )
    GROUP BY q.id
  )
  SELECT q.id FROM asked q
  JOIN (SELECT offering_id, count(*) AS students FROM people GROUP BY offering_id) t USING (offering_id)
  LEFT JOIN outside o ON o.id = q.id
  LEFT JOIN (SELECT lecture_id, count(*) AS recorded FROM attendance WHERE status IS NOT NULL GROUP BY lecture_id) s ON s.lecture_id = q.id
  WHERE t.students - COALESCE(o.students, 0) > COALESCE(s.recorded, 0) - COALESCE(o.recorded, 0)
)`

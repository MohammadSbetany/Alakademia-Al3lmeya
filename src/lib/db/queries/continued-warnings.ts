import { Prisma } from '@/generated/prisma/client'
import { range, toPage, type Page } from './pages'

/*
 * The only query that reads the audit log (academic-structure 1.13 to 1.16). Admin sees in which cases somebody went
 * on after a warning, and nothing else of the log: only entries with warnings, of an admin, and only these fields.
 * Never the IP address, a reason, old and new values, or another entry.
 */

export const PER_PAGE = 25

/** One confirmation. An action on many students writes an entry for each of them */
export type ContinuedRow = {
  at: Date
  name: string
  action: string
  /** As they stand in the entries: a list for each entry. Checked before they are shown */
  warnings: unknown
  /** How many students the warnings are about, 0 when the entries name none */
  students: number
  /** Null: the entries have none, or not all have the same one */
  examId: string | null
  lectureId: string | null
  studentId: string | null
  offeringId: string | null
  classId: string | null
  academicYearId: string | null
  accountId: string | null
}
type Filter = { from: string | null; to: string | null; code: string | null }

const HAS_ONE = (id: Prisma.Sql) => Prisma.sql`CASE WHEN count(DISTINCT ${id}) = 1 AND count(${id}) = count(*) THEN min(${id}) END`
const id = (name: string) => HAS_ONE(Prisma.sql`details->>${name}::text`)

/** Newest first. The days are those of Hebron, both included */
export async function continuedPage(
  tx: Prisma.TransactionClient, { from, to, code }: Filter, page: number
): Promise<Page<ContinuedRow>> {
  const rows = await tx.$queryRaw<(ContinuedRow & { total: number })[]>`
    WITH entries AS (
      SELECT l.created_at, l.user_id, u.full_name, l.action, l.details, w.warnings
      FROM audit_logs l
      JOIN users u ON u.id = l.user_id AND u.role = 'ADMIN'
      -- A class that moves to another year has the warnings of its students in the same entry
      CROSS JOIN LATERAL (SELECT jsonb_path_query_array(l.details, '$.warnings[*]')
        || jsonb_path_query_array(l.details, '$.students[*].warnings[*]') AS warnings) w
      WHERE w.warnings <> '[]' AND l.details->'automatic' IS NULL
        AND (${from}::date IS NULL OR l.created_at >= ${from}::date::timestamp AT TIME ZONE 'Asia/Hebron')
        AND (${to}::date IS NULL OR l.created_at < (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Hebron')
    ), times AS (
      SELECT created_at AS at, full_name AS name, action, jsonb_agg(warnings) AS warnings, user_id, details->>'offeringId' AS offering,
        count(DISTINCT details->>'studentId')::int AS students,
        ${id('examId')} AS "examId", ${id('lectureId')} AS "lectureId", ${id('studentId')} AS "studentId",
        ${id('offeringId')} AS "offeringId", ${id('classId')} AS "classId", ${id('academicYearId')} AS "academicYearId",
        ${id('accountId')} AS "accountId"
      FROM entries
      GROUP BY created_at, user_id, full_name, action, details->>'offeringId'
      HAVING ${code}::text IS NULL OR bool_or(warnings @> jsonb_build_array(jsonb_build_object('code', ${code}::text)))
    )
    SELECT at, name, action, warnings, students, "examId", "lectureId", "studentId", "offeringId", "classId", "academicYearId", "accountId",
      (count(*) OVER ())::int AS total
    FROM times ORDER BY at DESC, user_id, action, offering
    ${range(page, Prisma.sql`SELECT count(*) FROM times`, PER_PAGE)}`
  return toPage(rows, page, PER_PAGE)
}

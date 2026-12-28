import { Prisma, type Semester } from '@/generated/prisma/client'
import { fromColumn, type Day, type Time } from '@/lib/academics/calendar'
import { yearName } from '@/lib/academics/rules'
import { existingLectures, withAttendanceList } from './attendance-list'
import { allOf, lecturesWith, taughtBy } from './lecture-pages'

// The sheets to print for one offering (8.10, 9.9). `teacherId` is null for admin. For a teacher every query has the
// permission in its conditions: an open assignment to this offering

type Tx = Prisma.TransactionClient
type Of = { offeringId: string; teacherId: string | null }

export type SheetOffering = { subject: string; semester: Semester; year: string }

export async function findSheetOffering(tx: Tx, { offeringId, teacherId }: Of): Promise<SheetOffering | null> {
  const found = await tx.offering.findFirst({
    where: { id: offeringId, ...(teacherId !== null && { assignments: { some: { teacherId, endedOn: null } } }) },
    select: { semester: true, subject: { select: { name: true } }, academicYear: { select: { startDate: true, endDate: true } } },
  })
  if (!found) return null
  const { semester, subject, academicYear: { startDate, endDate } } = found
  return { subject: subject.name, semester, year: yearName({ startDate: fromColumn(startDate), endDate: fromColumn(endDate) }) }
}

/** The lectures that take place */
const planned = ({ offeringId, teacherId }: Of, month?: string) => allOf([
  lecturesWith({ offeringId }), Prisma.sql`l.status = 'SCHEDULED'`,
  ...(teacherId === null ? [] : [taughtBy(teacherId)]),
  ...(month ? [Prisma.sql`to_char(l.day, 'YYYY-MM') = ${month}`] : []),
])

export type SheetLecture = { id: string; day: Day; start: Time }

export const sheetLectures = (tx: Tx, of: Of, month: string) => tx.$queryRaw<SheetLecture[]>`
  SELECT l.id::text AS id, l.day::text AS day, to_char(l.start_time, 'HH24:MI') AS start
  FROM lectures l WHERE ${planned(of, month)} ORDER BY l.day, l.start_time, l.id`

/** The months with a lecture, written YYYY-MM, the first one first */
export const sheetMonths = async (tx: Tx, of: Of): Promise<string[]> =>
  (await tx.$queryRaw<{ month: string }[]>`
    SELECT DISTINCT to_char(l.day, 'YYYY-MM') AS month FROM lectures l WHERE ${planned(of)} ORDER BY month`).map(({ month }) => month)

export type SheetStudent = { studentId: string; name: string; classId: string; className: string; lectures: string[] }

/** Who is on the attendance lists of a month (Requirement 5), once for each class, with the lectures of these lists */
export const sheetAttendance = (tx: Tx, of: Of, month: string) => tx.$queryRaw<SheetStudent[]>`
  ${withAttendanceList(existingLectures(planned(of, month)))}
  SELECT a.student_id::text AS "studentId", u.full_name AS name, c.id::text AS "classId", c.name AS "className",
    array_agg(a.lecture_id::text) AS lectures
  FROM attendance_list a
  JOIN users u ON u.id = a.student_id
  JOIN class_memberships m ON m.id = a.membership_id
  JOIN classes c ON c.id = m.class_id
  GROUP BY a.student_id, u.full_name, c.id, c.name`

/** Who takes the offering now (AS 19.3), without deactivated accounts, because nobody signs with one */
export async function sheetStudents(tx: Tx, { offeringId, teacherId }: Of): Promise<SheetStudent[]> {
  const found = await tx.enrollment.findMany({
    where: {
      offeringId, endedOn: null,
      membership: { mistakeActionId: null, student: { deactivatedAt: null } },
      ...(teacherId !== null && { offering: { assignments: { some: { teacherId, endedOn: null } } } }),
    },
    select: { studentId: true, membership: { select: { student: { select: { fullName: true } }, class: { select: { id: true, name: true } } } } },
  })
  return found.map(({ studentId, membership: { student, class: c } }) =>
    ({ studentId, name: student.fullName, classId: c.id, className: c.name, lectures: [] }))
}

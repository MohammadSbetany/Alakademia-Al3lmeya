import { randomUUID } from 'node:crypto'
import { Prisma, type AttendanceStatus, type EndKind, type LectureStatus } from '@/generated/prisma/client'
import type { Slot } from '@/lib/academics/calendar'
import type { ChangeContext } from '@/lib/academics'
import type { Choice } from '@/lib/bulk-save'
import { db } from '@/lib/db'
import { existingLectures, withAttendanceList } from '@/lib/db/queries/attendance-list'
import { saveAttendance, type Status } from '@/lib/lectures'

// Creates rows directly, like academics/world.ts, for what no operation can do yet.

const date = (day: string) => new Date(`${day}T00:00:00Z`)
const time = (text: string) => new Date(`1970-01-01T${text}:00Z`)

/** 'YYYY-MM-DD HH:MM-HH:MM' */
export function slot(text: string): Slot {
  const [day, times] = text.split(' ')
  const [start, end] = times.split('-')
  return { day, start, end }
}

/** With everything that a page shows, so it can be sent back to an operation */
export type TestLecture = Slot & { id: string; offeringId: string; status: LectureStatus }

export async function lecture(
  offeringId: string,
  text: string,
  { status = 'SCHEDULED' as LectureStatus, created = '2030-09-01' } = {}
): Promise<TestLecture> {
  const { day, start, end } = slot(text)
  const { id } = await db.lecture.create({
    data: {
      offeringId, status, day: date(day), startTime: time(start), endTime: time(end),
      createdAt: new Date(`${created}T08:00:00Z`),
    },
  })
  return { id, offeringId, day, start, end, status }
}

/** One lecture on each day, from 10:00 to 11:00 */
export const onDays = (offeringId: string, ...days: string[]) =>
  Promise.all(days.map((day) => lecture(offeringId, `${day} 10:00-11:00`)))

export const teach = (offeringId: string, teacherId: string) =>
  db.teacherAssignment.create({ data: { offeringId, teacherId, startedById: teacherId, startedOn: date('2030-09-01') } })

export const newAction = async (studentId: string) =>
  (await db.studentAction.create({ data: { studentId, createdAt: new Date() } })).id

export async function endEnrollment(id: string, endKind: EndKind, day: string): Promise<void> {
  const { studentId } = await db.enrollment.findUniqueOrThrow({ where: { id } })
  const end = { endedOn: date(day), endKind, endActionId: await newAction(studentId) }
  await db.enrollment.update({ where: { id }, data: end })
}

export async function reopenEnrollment(id: string): Promise<void> {
  await db.enrollment.update({ where: { id }, data: { endedOn: null, endKind: null, endActionId: null } })
}

let moves = 0

/** The enrollment goes on with another class of the same offering. Each move is saved after the one before */
export async function moveEnrollment(id: string, toMembershipId: string, movedOn: string): Promise<void> {
  const { studentId, membershipId } = await db.enrollment.findUniqueOrThrow({ where: { id } })
  await db.enrollmentMove.create({
    data: {
      enrollmentId: id, fromMembershipId: membershipId, toMembershipId, movedOn: date(movedOn),
      actionId: await newAction(studentId), createdAt: new Date(Date.now() + ++moves),
    },
  })
  await db.enrollment.update({ where: { id }, data: { membershipId: toMembershipId } })
}

export async function markAsMistake(membershipId: string): Promise<void> {
  const { studentId } = await db.classMembership.findUniqueOrThrow({ where: { id: membershipId } })
  await db.classMembership.update({ where: { id: membershipId }, data: { mistakeActionId: await newAction(studentId) } })
}

/** Attendance that somebody recorded through this membership and enrollment */
export async function record(
  { id: lectureId }: TestLecture,
  studentId: string,
  through: { membershipId: string; enrollmentId: string },
  status: AttendanceStatus | null,
  savedById = studentId
): Promise<void> {
  const now = new Date()
  const { membershipId, enrollmentId } = through
  await db.attendance.upsert({
    where: { lectureId_studentId: { lectureId, studentId } },
    create: { lectureId, studentId, membershipId, enrollmentId, status, createdAt: now, updatedAt: now },
    update: { status, updatedAt: now },
  })
  await db.attendanceValue.create({ data: { lectureId, studentId, status, savedById, savedAt: now } })
}

export type ListRow = {
  lectureId: string
  studentId: string
  classId: string
  enrollmentId: string
  status: AttendanceStatus | null
  listed: boolean
}

const readList = (lectures: Prisma.Sql, studentId?: string) => db.$queryRaw<ListRow[]>`
  ${withAttendanceList(lectures, studentId)}
  SELECT a.lecture_id::text AS "lectureId", a.student_id::text AS "studentId", m.class_id::text AS "classId",
    a.enrollment_id::text AS "enrollmentId", a.status::text AS status, a.listed
  FROM attendance_list a JOIN class_memberships m ON m.id = a.membership_id ORDER BY 1, 2`

/** The whole list of one lecture */
export const list = (lectureId: string, studentId?: string) =>
  readList(existingLectures(Prisma.sql`l.id = ${lectureId}::uuid`), studentId)

/** The list of a lecture that nobody has saved */
export const plannedList = (offeringId: string, day: string) =>
  readList(Prisma.sql`SELECT ${randomUUID()}::uuid AS lecture_id, ${offeringId}::uuid AS offering_id, ${day}::date AS day`)

/** For each lecture the class with which the student is on its list, or null */
export async function classesOf(lectures: { id: string }[], studentId: string): Promise<(string | null)[]> {
  const rows = await Promise.all(lectures.map(({ id }) => list(id)))
  return rows.map((all) => all.find((row) => row.studentId === studentId)?.classId ?? null)
}

/** One choice of the page. Without `seen`, the page showed "not recorded" */
export const mark = (id: string, value: Status, ...seen: Status[]): Choice<Status> =>
  ({ id, value, seen: seen.length > 0 ? seen : [null] })

export type Recorder = { id: string; role: 'ADMIN' | 'TEACHER' }

/** Saves like the recording page. Without `when`, at 12:00 UTC of the lecture day, which is the afternoon in Hebron */
export function save(
  shown: Slot & { id: string }, actor: Recorder, choices: Choice<Status>[],
  { when = `${shown.day}T12:00:00Z`, confirmed = [] as string[] } = {}
) {
  const { id, day, start, end } = shown
  let time = Date.parse(when)
  const ctx: ChangeContext = { actor, ipAddress: null, clock: () => new Date(time++) }
  return saveAttendance(ctx, new Date(when), { lecture: { id, day, start, end }, choices, confirmed })
}

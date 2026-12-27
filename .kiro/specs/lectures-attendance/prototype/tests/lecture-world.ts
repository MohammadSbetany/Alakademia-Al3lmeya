import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { Prisma } from '@/generated/prisma/client'
import { hebronNow, toColumn } from '@/lib/academics/calendar'
import type { ChangeContext } from '@/lib/academics/change'
import { existingLectures, withAttendanceList } from '@/lib/db/queries/attendance-list'
import { insertLectures } from '@/lib/db/queries/lectures'
import { saveAttendance, type Status } from '@/lib/lectures/attendance'
import type { Choice as Of } from '@/lib/bulk-save'
import { at } from './world'

/** 'YYYY-MM-DD HH:MM-HH:MM' */
export async function lecture(offeringId: string, slot: string, created = '2030-09-01') {
  const [day, times] = slot.split(' '), [start, end] = times.split('-')
  const l = { id: randomUUID(), offeringId, day, start, end }
  await insertLectures(db, [l], new Date(`${created}T08:00:00Z`))
  return l
}
type Choice = Of<Status>
export const teach = (offeringId: string, teacherId: string, by: string) =>
  db.teacherAssignment.create({ data: { offeringId, teacherId, startedById: by, startedOn: toColumn('2030-09-01') } })

export const list = async (lectureId: string) => (await db.$queryRaw<{ student_id: string; status: Status; class_id: string; listed: boolean }[]>`
  ${withAttendanceList(existingLectures(Prisma.sql`l.id = ${lectureId}::uuid`))}
  SELECT a.student_id, a.status::text, class_id, listed FROM attendance_list a JOIN class_memberships m ON m.id = membership_id ORDER BY 1`)
/** Is the student on the list, and with which class */
export const onList = async (lectureId: string, student: string) => (await list(lectureId)).find((r) => r.student_id === student)?.class_id ?? null

export const who = (id: string, role: 'ADMIN' | 'TEACHER', instant: Date): ChangeContext & { actor: { id: string; role: 'ADMIN' | 'TEACHER' } } =>
  ({ actor: { id, role }, ipAddress: null, clock: () => instant })
type L = Awaited<ReturnType<typeof lecture>>
/** During the lecture unless told otherwise */
export const save = (l: L, by: string, role: 'ADMIN' | 'TEACHER', choices: Choice[], { when = `${l.day}T12:00:00Z`, confirmed = [] as string[] } = {}) =>
  saveAttendance(who(by, role, new Date(when)), new Date(when), { lecture: l, choices, confirmed })
export const mark = (studentId: string, status: Status, ...seen: Status[]): Choice => ({ id: studentId, value: status, seen: seen.length ? seen : [null] })
export { at, hebronNow }

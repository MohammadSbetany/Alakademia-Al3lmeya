import { expect } from 'vitest'
import { Prisma } from '@/generated/prisma/client'
import { dayBefore, fromColumn, hebronDay, type Day } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { existingLectures, withAttendanceList } from '@/lib/db/queries/attendance-list'

type Row = { lectureId: string; status: string | null; membershipId: string; enrollmentId: string; listed: boolean }

/** Requirement 5 written a second time, lecture by lecture and without SQL */
async function expectedList(studentId: string, lectureIds: string[]): Promise<Row[]> {
  const lectures = await db.lecture.findMany({ where: { id: { in: lectureIds } } })
  const { deactivatedAt } = await db.user.findUniqueOrThrow({ where: { id: studentId } })
  const attendance = await db.attendance.findMany({ where: { studentId, status: { not: null } } })
  const memberships = await db.classMembership.findMany({ where: { studentId } })
  const isMistake = (id: string) => memberships.find((m) => m.id === id)!.mistakeActionId !== null
  const enrollments = await db.enrollment.findMany({
    where: { studentId }, include: { moves: { orderBy: { createdAt: 'asc' } } }, orderBy: { createdAt: 'asc' },
  })

  /** The class of this enrollment on this day, and since when */
  function classOn(e: (typeof enrollments)[number], day: Day): { membershipId: string; from: Day } | null {
    if (day < fromColumn(e.startedOn)) return null // 5.1
    // 5.2, and 5.3: a student who left the class is on no later list, also when the subject was completed before
    const membership = memberships.find((m) => m.id === e.membershipId)!
    for (const { endedOn, endKind } of membership.mistakeActionId ? [e] : [e, membership]) {
      const end = endedOn && fromColumn(endedOn)
      if (end && day > (endKind === 'TRANSFERRED' ? dayBefore(end) : end)) return null
    }
    const steps = [
      { membershipId: e.moves[0]?.fromMembershipId ?? e.membershipId, from: fromColumn(e.startedOn) },
      ...e.moves.map((m) => ({ membershipId: m.toMembershipId, from: fromColumn(m.movedOn) })),
    ]
    // A mistake counts as if it had never happened. Only when it was the last class, the student left the one before
    while (steps.length > 0 && isMistake(steps.at(-1)!.membershipId)) {
      if (steps.pop()!.from <= day) return null
    }
    // What admin saved last is what is true for the day
    return steps.findLast((step) => !isMistake(step.membershipId) && step.from <= day) ?? null
  }

  return lectures.flatMap((l): Row[] => {
    const day = fromColumn(l.day)
    const active = !deactivatedAt || day <= hebronDay(deactivatedAt) // 5.8
    const recorded = attendance.find((a) => a.lectureId === l.id)
    const status = recorded?.status ?? null
    // 5.5: once, with the class that started last
    let found: { membershipId: string; from: Day; enrollmentId: string } | null = null
    for (const e of active ? enrollments.filter((x) => x.offeringId === l.offeringId) : []) {
      const on = classOn(e, day)
      if (on && (!found || on.from >= found.from)) found = { ...on, enrollmentId: e.id }
    }
    if (found) {
      return [{ lectureId: l.id, status, membershipId: found.membershipId, enrollmentId: found.enrollmentId, listed: true }]
    }
    if (!recorded || isMistake(recorded.membershipId)) return [] // 5.7
    const { membershipId, enrollmentId } = recorded
    return [{ lectureId: l.id, status, membershipId, enrollmentId, listed: false }] // 5.4
  })
}

const byLecture = (rows: Row[]) => rows.toSorted((a, b) => (a.lectureId < b.lectureId ? -1 : 1))

/** The SQL gives the same list, also when it is asked for this student only. Returns the rows */
export async function checkList(studentId: string, lectureIds: string[], where: string): Promise<Row[]> {
  const lectures = existingLectures(Prisma.sql`l.id = ANY(${lectureIds}::uuid[])`)
  const read = (only?: string) => db.$queryRaw<Row[]>`
    ${withAttendanceList(lectures, only)}
    SELECT lecture_id::text AS "lectureId", status::text AS status, membership_id::text AS "membershipId",
      enrollment_id::text AS "enrollmentId", listed
    FROM attendance_list WHERE student_id = ${studentId}::uuid`
  const expected = byLecture(await expectedList(studentId, lectureIds))
  expect(byLecture(await read()), where).toEqual(expected)
  expect(byLecture(await read(studentId)), `${where}, one student`).toEqual(expected)
  return expected
}

import { expect } from 'vitest'
import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { fromColumn, hebronDay } from '@/lib/academics/calendar'
import { withAttendanceList, existingLectures } from '@/lib/db/queries/attendance-list'

const before = (day: string) => new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10)

/** Requirement 5 written a second time, day by day and without SQL */
export async function expectedList(studentId: string) {
  const lectures = await db.lecture.findMany()
  const student = await db.user.findUniqueOrThrow({ where: { id: studentId } })
  const attendance = await db.attendance.findMany({ where: { studentId, status: { not: null } } })
  const mistakes = new Set((await db.classMembership.findMany({ where: { studentId, NOT: { mistakeActionId: null } } })).map((m) => m.id))
  const enrollments = await db.enrollment.findMany({ where: { studentId }, include: { moves: { orderBy: { createdAt: 'asc' } } } })
  const lines: string[] = []
  for (const l of lectures) {
    const day = fromColumn(l.day)
    const found = enrollments.filter((e) => e.offeringId === l.offeringId).flatMap((e) => {
      const last = e.endedOn ? (e.endKind === 'TRANSFERRED' ? before(fromColumn(e.endedOn)) : fromColumn(e.endedOn)) : '9999'
      if (day < fromColumn(e.startedOn) || day > last) return []
      const chain = [e.moves[0]?.fromMembershipId ?? e.membershipId, ...e.moves.map((m) => m.toMembershipId)]
      let now = 0 // The step that was in use on this day
      e.moves.forEach((m, i) => { if (fromColumn(m.movedOn) <= day) now = i + 1 })
      // The step must have had at least one day itself, also the ones around it
      const lasted = (i: number) => {
        const from = i === 0 ? fromColumn(e.startedOn) : fromColumn(e.moves[i - 1].movedOn)
        return e.moves.slice(i).every((m) => fromColumn(m.movedOn) > from) && from <= last
      }
      if (!mistakes.has(chain[now])) return [{ e, membership: chain[now], from: now === 0 ? fromColumn(e.startedOn) : fromColumn(e.moves[now - 1].movedOn) }]
      const earlier = chain.findLastIndex((m, i) => i < now && !mistakes.has(m) && lasted(i))
      const laterValid = chain.some((m, i) => i > now && !mistakes.has(m) )
      return earlier >= 0 && laterValid ? [{ e, membership: chain[earlier], from: '' }] : []
    })
    const active = !student.deactivatedAt || day <= hebronDay(student.deactivatedAt)
    const row = attendance.find((a) => a.lectureId === l.id)
    if (found.length > 0 && active) lines.push(`${l.id} ${row?.status ?? null} ${found.length > 1 ? 'one of ' + found.length : found[0].membership}`)
    else if (row && !mistakes.has(row.membershipId)) lines.push(`${l.id} ${row.status} ${row.membershipId}`)
  }
  return lines.sort()
}
export async function checkList(studentId: string) {
  const rows = await db.$queryRaw<{ key: string; status: string | null; m: string }[]>`
    ${withAttendanceList(existingLectures(Prisma.sql`true`))}
    SELECT lecture_id::text AS key, status::text, membership_id::text AS m FROM attendance_list WHERE student_id = ${studentId}::uuid`
  const one = await db.$queryRaw<{ key: string; status: string | null; m: string }[]>`
    ${withAttendanceList(existingLectures(Prisma.sql`true`), studentId)}
    SELECT lecture_id::text AS key, status::text, membership_id::text AS m FROM attendance_list`
  const text = (r: (typeof rows)) => r.map((x) => `${x.key} ${x.status} ${x.m}`).sort()
  expect(text(one)).toEqual(text(rows))
  const expected = await expectedList(studentId)
  const loose = (all: string[]) => all.map((x) => (expected.some((e) => e.startsWith(x.slice(0, 41)) && e.includes('one of')) ? x.split(' ').slice(0, 2).join(' ') : x.replace(/ one of .*/, '')))
  expect(loose(text(rows))).toEqual(loose(expected))
  return rows.length
}

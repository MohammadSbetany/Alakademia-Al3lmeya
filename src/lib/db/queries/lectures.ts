import { Prisma, type LectureStatus, type Semester } from '@/generated/prisma/client'
import { fromColumn, toColumn, type Now, type Slot, type Time } from '@/lib/academics/calendar'
import type { Period } from '@/lib/lectures/time'
import { withAttendanceList } from './attendance-list'

type Tx = Prisma.TransactionClient

export type LectureRow = Slot & { id: string; offeringId: string; status: LectureStatus }

// Raw queries give days and times as text, so no Date object can shift them
export const SLOT = Prisma.sql`l.day::text AS day, to_char(l.start_time, 'HH24:MI') AS start,
  to_char(l.end_time, 'HH24:MI') AS end`
export const LECTURE = Prisma.sql`l.id, l.offering_id AS "offeringId", l.status::text AS status, ${SLOT}`

// Prisma writes a TIME column from the UTC time of a Date
const toTimeColumn = (time: Time) => new Date(`1970-01-01T${time}:00Z`)

/** What the checks need to know about an offering */
export type LectureOffering = { subject: string; semester: Period }

/** An ID that does not exist is not in the result */
export async function loadOfferings(tx: Tx, ids: string[]): Promise<Map<string, LectureOffering>> {
  const rows = await tx.offering.findMany({
    where: { id: { in: ids } },
    select: { id: true, semester: true, subject: { select: { name: true } }, academicYear: true },
  })
  return new Map(
    rows.map(({ id, semester, subject, academicYear: year }) => {
      const dates: Record<Semester, Period> = {
        FIRST: { start: fromColumn(year.semester1Start), end: fromColumn(year.semester1End) },
        SECOND: { start: fromColumn(year.semester2Start), end: fromColumn(year.semester2End) },
      }
      return [id, { subject: subject.name, semester: dates[semester] }]
    })
  )
}

/** Locks them in the order of their IDs, against other changes and against saving attendance */
export const lockLectures = (tx: Tx, ids: string[]) => tx.$queryRaw<LectureRow[]>`
  SELECT ${LECTURE} FROM lectures l WHERE l.id = ANY(${ids}::uuid[]) ORDER BY l.id FOR NO KEY UPDATE`

export const scheduledSlots = (tx: Tx, offeringIds: string[]) => tx.$queryRaw<LectureRow[]>`
  SELECT ${LECTURE} FROM lectures l WHERE l.offering_id = ANY(${offeringIds}::uuid[]) AND l.status = 'SCHEDULED'
  ORDER BY l.day, l.start_time`

/** A lecture with the slot it will have. A new one has its new ID already */
export type Planned = Slot & { id: string; offeringId: string }

export async function insertLectures(tx: Tx, lectures: Planned[], now: Date): Promise<void> {
  await tx.lecture.createMany({
    data: lectures.map((l) => ({
      id: l.id, offeringId: l.offeringId, day: toColumn(l.day), startTime: toTimeColumn(l.start),
      endTime: toTimeColumn(l.end), createdAt: now,
    })),
  })
}

/** Without `day`, each lecture keeps its own */
export async function setTimes(
  tx: Tx,
  ids: string[],
  { day, start, end }: { day?: string; start: Time; end: Time }
): Promise<void> {
  await tx.lecture.updateMany({
    where: { id: { in: ids } },
    data: { day: day && toColumn(day), startTime: toTimeColumn(start), endTime: toTimeColumn(end) },
  })
}

export async function setStatus(tx: Tx, ids: string[], status: LectureStatus): Promise<void> {
  await tx.lecture.updateMany({ where: { id: { in: ids } }, data: { status } })
}

/** W25: the students with recorded attendance, for each of these lectures */
export const recordedStudents = (tx: Tx, lectureIds: string[]) =>
  tx.$queryRaw<{ lectureId: string; studentId: string }[]>`
    SELECT lecture_id::text AS "lectureId", student_id::text AS "studentId" FROM attendance
    WHERE lecture_id = ANY(${lectureIds}::uuid[]) AND status IS NOT NULL`

/** The slot is the one of the other lecture, `id` the planned one */
export type Clash = Slot & {
  id: string; otherId: string; offeringId: string; otherOffering: string; subject: string
  /** Of both offerings, with open assignments */
  teachers: string[]
  /** On both attendance lists */
  students: string[]
}

/** What W21 to W23 need: every scheduled lecture that overlaps one of the planned ones, also among themselves */
export async function findClashes(tx: Tx, planned: Planned[]): Promise<Clash[]> {
  const pairs = await tx.$queryRaw<Omit<Clash, 'teachers' | 'students'>[]>`
    WITH planned AS (
      SELECT * FROM unnest(
        ${planned.map((p) => p.id)}::uuid[], ${planned.map((p) => p.offeringId)}::uuid[],
        ${planned.map((p) => p.day)}::date[], ${planned.map((p) => p.start)}::time[], ${planned.map((p) => p.end)}::time[]
      ) AS p(id, offering_id, day, start_time, end_time)
    ), scheduled AS (
      SELECT * FROM planned
      UNION ALL
      SELECT l.id, l.offering_id, l.day, l.start_time, l.end_time FROM lectures l
      WHERE l.status = 'SCHEDULED' AND l.day IN (SELECT day FROM planned) AND l.id NOT IN (SELECT id FROM planned)
    )
    SELECT p.id, l.id AS "otherId", p.offering_id AS "offeringId", l.offering_id AS "otherOffering", s.name AS subject,
      l.day::text AS day, to_char(l.start_time, 'HH24:MI') AS start, to_char(l.end_time, 'HH24:MI') AS end
    FROM planned p
    JOIN scheduled l ON l.day = p.day AND l.start_time < p.end_time AND l.end_time > p.start_time AND l.id <> p.id
    JOIN offerings o ON o.id = l.offering_id JOIN subjects s ON s.id = o.subject_id`
  const others = pairs.filter((p) => p.offeringId !== p.otherOffering)
  if (others.length === 0) return pairs.map((p) => ({ ...p, teachers: [], students: [] }))

  const offeringIds = [...new Set(others.flatMap((p) => [p.offeringId, p.otherOffering]))]
  const assignments = await tx.teacherAssignment.findMany({
    where: { offeringId: { in: offeringIds }, endedOn: null },
    select: { offeringId: true, teacher: { select: { id: true, fullName: true } } },
  })
  const teachersOf = Map.groupBy(assignments, (a) => a.offeringId)
  const lectures = new Map(others.flatMap((p) => [
    [p.id, { offeringId: p.offeringId, day: p.day }], [p.otherId, { offeringId: p.otherOffering, day: p.day }]] as const))
  const lists = await tx.$queryRaw<{ id: string; students: string[] }[]>`
    ${withAttendanceList(Prisma.sql`
      SELECT * FROM unnest(${[...lectures.keys()]}::uuid[], ${[...lectures.values()].map((l) => l.offeringId)}::uuid[],
        ${[...lectures.values()].map((l) => l.day)}::date[]) AS l(lecture_id, offering_id, day)`)}
    SELECT lecture_id::text AS id, array_agg(student_id::text) AS students FROM attendance_list GROUP BY lecture_id`
  const studentsOf = new Map(lists.map((l) => [l.id, new Set(l.students)]))
  const none = new Set<string>()
  return pairs.map((p) => {
    if (p.offeringId === p.otherOffering) return { ...p, teachers: [], students: [] }
    const there = new Set(teachersOf.get(p.otherOffering)?.map((a) => a.teacher.id))
    return {
      ...p,
      teachers: (teachersOf.get(p.offeringId) ?? []).filter((a) => there.has(a.teacher.id)).map((a) => a.teacher.fullName),
      students: [...(studentsOf.get(p.id) ?? none).intersection(studentsOf.get(p.otherId) ?? none)],
    }
  })
}

/** `lectures` are those of `offeringId` that have not ended and overlap one of `otherId` */
export type OfferingClash = {
  offeringId: string; otherId: string; subject: string; otherSubject: string; lectures: string[]
}

/**
 * What W24 needs: each pair of one of `offeringIds` and another one of `all` whose scheduled lectures overlap.
 * The names come after the grouping: the lectures of many classes meet at the same hours, and sorting all of them by name took 4 times as long
 */
export const findOfferingClashes = (tx: Tx, offeringIds: string[], all: string[], now: Now) =>
  tx.$queryRaw<OfferingClash[]>`
    SELECT c.offering_id::text AS "offeringId", c.other_id::text AS "otherId", sa.name AS subject,
      sb.name AS "otherSubject", c.lectures::text[] AS lectures
    FROM (
      SELECT a.offering_id, b.offering_id AS other_id, array_agg(DISTINCT a.id) AS lectures
      FROM lectures a
      JOIN lectures b ON b.day = a.day AND b.start_time < a.end_time AND b.end_time > a.start_time
        AND b.status = 'SCHEDULED' AND b.offering_id = ANY(${all}::uuid[]) AND b.offering_id <> a.offering_id
      WHERE a.offering_id = ANY(${offeringIds}::uuid[]) AND a.status = 'SCHEDULED'
        AND (a.day, a.end_time) > (${now.day}::date, ${now.time}::time)
      GROUP BY a.offering_id, b.offering_id
    ) c
    JOIN offerings oa ON oa.id = c.offering_id JOIN subjects sa ON sa.id = oa.subject_id
    JOIN offerings ob ON ob.id = c.other_id JOIN subjects sb ON sb.id = ob.subject_id
    ORDER BY sa.name, sb.name, c.offering_id, c.other_id`

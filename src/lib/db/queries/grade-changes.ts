import type { Prisma } from '@/generated/prisma/client'
import type { YearResult } from '@/generated/prisma/enums'
import { ACTIVITIES } from '@/lib/grades/subject'

type Tx = Prisma.TransactionClient

// The reads and writes of the changes of grades. They run only inside runChange(), after lockSubjects()

/** Waits for other changes of these grades and exams, in the order of the IDs. The same rows as lockSubject() of the exams */
export async function lockSubjectRows(tx: Tx, where: { offeringIds: string[] } | { academicYearId: string }): Promise<void> {
  const offeringIds = 'offeringIds' in where ? where.offeringIds : []
  const yearId = 'academicYearId' in where ? where.academicYearId : null
  await tx.$queryRaw`
    SELECT 1 FROM subjects
    WHERE id IN (SELECT o.subject_id FROM offerings o WHERE o.id = ANY(${offeringIds}::uuid[]) OR o.academic_year_id = ${yearId}::uuid)
    ORDER BY id FOR NO KEY UPDATE`
}

/**
 * For automatic results: the subjects of all enrollments of the students, in the same order. A change of their grades has to wait,
 * but two students of the same subject do not wait for each other
 */
export async function shareSubjectRows(tx: Tx, studentIds: string[]): Promise<void> {
  await tx.$queryRaw`
    SELECT 1 FROM subjects
    WHERE id IN (SELECT o.subject_id FROM enrollments e JOIN offerings o ON o.id = e.offering_id WHERE e.student_id = ANY(${studentIds}::uuid[]))
    ORDER BY id FOR SHARE`
}

export type Scope = { offeringId: string } | { enrollmentIds: string[] } | { academicYearId: string }

/** Every enrollment whose grade can change: those of the scope, and those that a transfer took from them (8.1) */
export async function affectedEnrollments(tx: Tx, scope: Scope): Promise<string[]> {
  const offeringId = 'offeringId' in scope ? scope.offeringId : null
  const yearId = 'academicYearId' in scope ? scope.academicYearId : null
  const ids = 'enrollmentIds' in scope ? scope.enrollmentIds : []
  const rows = await tx.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE x (id) AS (
      SELECT e.id FROM enrollments e
      WHERE e.offering_id = ${offeringId}::uuid OR e.id = ANY(${ids}::uuid[])
        OR e.offering_id IN (SELECT o.id FROM offerings o WHERE o.academic_year_id = ${yearId}::uuid)
      UNION SELECT n.id FROM x JOIN enrollments n ON n.transferred_from_id = x.id
    )
    SELECT id FROM x ORDER BY id`
  return rows.map((row) => row.id)
}

/** What transfers started from the enrollments of this membership, also when it has ended since then */
export const movedOnFrom = async (tx: Tx, membershipId: string): Promise<string[]> =>
  (await tx.enrollment.findMany({ where: { transferredFrom: { membershipId } }, select: { id: true }, orderBy: { id: 'asc' } }))
    .map((row) => row.id)

export const offeringsOf = async (tx: Tx, enrollmentIds: string[]): Promise<string[]> =>
  (await tx.enrollment.findMany({ where: { id: { in: enrollmentIds } }, select: { offeringId: true }, distinct: ['offeringId'] }))
    .map((row) => row.offeringId)

export async function namesOf(tx: Tx, studentIds: string[]): Promise<Map<string, string>> {
  const rows = await tx.user.findMany({ where: { id: { in: studentIds } }, select: { id: true, fullName: true } })
  return new Map(rows.map((row) => [row.id, row.fullName]))
}

/** For W52: the result of the main class of each student in each academic year, by `student year`. The latest class counts */
export async function mainResults(tx: Tx, studentIds: string[]): Promise<Map<string, YearResult>> {
  const rows = await tx.classMembership.findMany({
    where: { studentId: { in: studentIds }, kind: 'MAIN', mistakeActionId: null, result: { not: null } },
    select: { studentId: true, result: true, class: { select: { academicYearId: true } } },
    orderBy: [{ openedAt: 'asc' }, { id: 'asc' }],
  })
  return new Map(rows.map((row) => [`${row.studentId} ${row.class.academicYearId}`, row.result!]))
}

/** The memberships of these students with a result that admin recorded. An automatic change never touches them (10.5, 10.11) */
export async function resultsByHand(tx: Tx, studentIds: string[]): Promise<Set<string>> {
  const rows = await tx.classMembership.findMany({
    where: { studentId: { in: studentIds }, resultAction: { recordedById: { not: null } } }, select: { id: true },
  })
  return new Set(rows.map((row) => row.id))
}

// ---- Percentages, pass mark ----

/** By exam ID or `activities`, without demo and cancelled exams. Null: there is no such offering */
export async function percentagesOf(tx: Tx, offeringId: string): Promise<Map<string, string> | null> {
  const offering = await tx.offering.findUnique({
    where: { id: offeringId },
    select: {
      activitiesPercentage: true,
      exams: { where: { type: { not: 'DEMO' }, cancelledAt: null }, select: { id: true, percentage: true }, orderBy: { id: 'asc' } },
    },
  })
  return offering && new Map([
    ...offering.exams.map((exam) => [exam.id, exam.percentage.toString()] as const),
    [ACTIVITIES, offering.activitiesPercentage.toString()],
  ])
}

/** Only the parts that change, as percentagesOf() names them */
export async function savePercentages(tx: Tx, offeringId: string, changed: Map<string, string>): Promise<void> {
  for (const [key, value] of changed) {
    if (key === ACTIVITIES) await tx.offering.update({ where: { id: offeringId }, data: { activitiesPercentage: value } })
    else await tx.exam.update({ where: { id: key, offeringId }, data: { percentage: value } })
  }
}

/** A year without subjects has no row that lockSubjectRows() could lock. Null: there is no such year */
export async function lockPassMark(tx: Tx, academicYearId: string): Promise<number | null> {
  const [year] = await tx.$queryRaw<{ passMark: number }[]>`
    SELECT pass_mark AS "passMark" FROM academic_years WHERE id = ${academicYearId}::uuid FOR NO KEY UPDATE`
  return year?.passMark ?? null
}
export async function savePassMark(tx: Tx, academicYearId: string, passMark: number): Promise<void> {
  await tx.academicYear.update({ where: { id: academicYearId }, data: { passMark } })
}

// ---- Entries, decisions, releases ----

type By = { by: string; now: Date }

export type NewEntry = { enrollmentId: string; offeringId: string; examId: string | null; number: number; value: string | null; outOf: string }
export const insertEntry = (tx: Tx, entry: NewEntry, by: By): Promise<void> => insertEntries(tx, [entry], by)
/** At most one for each enrollment and part */
export async function insertEntries(tx: Tx, entries: NewEntry[], { by, now }: By): Promise<void> {
  if (entries.length === 0) return
  await tx.enteredGrade.createMany({ data: entries.map((entry) => ({ ...entry, savedById: by, savedAt: now })) })
}

export type NewDecision = {
  enrollmentId: string; offeringId: string; examId: string; attemptId: string | null; movedFromId: string | null
  points: string; total: string
}
/** Each one gets the next number of its enrollment and exam. At most one for each pair */
export async function insertDecisions(tx: Tx, kind: 'USED' | 'KEPT', rows: NewDecision[], { by, now }: By): Promise<void> {
  if (rows.length === 0) return
  const ids = [...new Set(rows.map((row) => row.enrollmentId))]
  const found = await tx.examResultDecision.groupBy({
    by: ['enrollmentId', 'examId'], where: { enrollmentId: { in: ids } }, _max: { number: true },
  })
  const last = new Map(found.map((row) => [`${row.enrollmentId} ${row.examId}`, row._max.number ?? 0]))
  await tx.examResultDecision.createMany({
    data: rows.map((row) => ({
      ...row, kind, number: (last.get(`${row.enrollmentId} ${row.examId}`) ?? 0) + 1, decidedById: by, decidedAt: now,
    })),
  })
}

/** Is the grade of one of them final? */
export const hasOpenRelease = async (tx: Tx, enrollmentIds: string[]): Promise<boolean> =>
  (await tx.gradeRelease.findFirst({ where: { enrollmentId: { in: enrollmentIds }, endedAt: null }, select: { id: true } })) !== null

export type OpenEnrollment = { id: string; offeringId: string; released: boolean }
/** The students of these offerings: without those who left and those who were added by mistake (6.3, 8.8, 8.10) */
export async function openEnrollments(tx: Tx, offeringIds: string[]): Promise<OpenEnrollment[]> {
  const rows = await tx.enrollment.findMany({
    where: { offeringId: { in: offeringIds }, endedOn: null, membership: { mistakeActionId: null } },
    select: { id: true, offeringId: true, gradeReleases: { where: { endedAt: null }, select: { id: true } } },
    orderBy: { id: 'asc' },
  })
  return rows.map(({ id, offeringId, gradeReleases }) => ({ id, offeringId, released: gradeReleases.length > 0 }))
}

export async function insertReleases(tx: Tx, enrollmentIds: string[], { by, now }: By): Promise<void> {
  await tx.gradeRelease.createMany({ data: enrollmentIds.map((enrollmentId) => ({ enrollmentId, releasedAt: now, releasedById: by })) })
}

export async function endReleases(tx: Tx, enrollmentIds: string[], { by, now }: By): Promise<void> {
  if (enrollmentIds.length === 0) return
  await tx.gradeRelease.updateMany({
    where: { enrollmentId: { in: enrollmentIds }, endedAt: null }, data: { endedAt: now, endedById: by },
  })
}

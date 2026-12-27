import type { Prisma } from '@/generated/prisma/client'
import type { RecitationResult, Semester } from '@/generated/prisma/enums'
import { fromColumn, toColumn, type Day } from '@/lib/academics/calendar'
import type { StudyYear } from '@/lib/academics/state'

type Tx = Prisma.TransactionClient
export type Period = { academicYearId: string; semester: Semester }
export type SemesterRecitationValues = { result: RecitationResult; recitedOn: Day }

// The semester recitation (spec 8, Requirement 11). No grade, year result or move ever reads these tables (11.11)

export async function findClassSemester(
  tx: Tx, classId: string, semester: Semester
): Promise<{ academicYearId: string; studyYear: number; startsOn: Day } | null> {
  const found = await tx.class.findUnique({ where: { id: classId }, select: { academicYearId: true, studyYear: true, academicYear: true } })
  if (!found) return null
  const { academicYear: year, ...rest } = found
  return { ...rest, startsOn: fromColumn(semester === 'FIRST' ? year.semester1Start : year.semester2Start) }
}

export type MainInSemester = { studentId: string; name: string; classId: string }

/** 11.3: the main class of each student in that semester. After a transfer the later one, and never one that was a mistake */
export function mainClassesIn(tx: Tx, studentIds: string[], { academicYearId, semester }: Period): Promise<MainInSemester[]> {
  return tx.$queryRaw<MainInSemester[]>`
    SELECT DISTINCT ON (m.student_id) m.student_id::text AS "studentId", u.full_name AS name, m.class_id::text AS "classId"
    FROM class_memberships m
    JOIN classes c ON c.id = m.class_id
    JOIN academic_years y ON y.id = c.academic_year_id
    JOIN users u ON u.id = m.student_id
    WHERE m.student_id = ANY(${studentIds}::uuid[]) AND m.kind = 'MAIN' AND m.mistake_action_id IS NULL
      AND c.academic_year_id = ${academicYearId}::uuid
      AND m.started_on <= CASE ${semester} WHEN 'FIRST' THEN y.semester1_end ELSE y.semester2_end END
      AND (m.ended_on IS NULL OR m.ended_on >= CASE ${semester} WHEN 'FIRST' THEN y.semester1_start ELSE y.semester2_start END)
    ORDER BY m.student_id, m.opened_at DESC, m.id`
}

/** 11.6: those of the students whom this teacher teaches in this semester now */
export async function taughtInSemester(
  tx: Tx, teacherId: string, studentIds: string[], { academicYearId, semester }: Period
): Promise<Set<string>> {
  const rows = await tx.enrollment.findMany({
    where: {
      studentId: { in: studentIds }, endedOn: null, membership: { mistakeActionId: null },
      offering: { academicYearId, semester, assignments: { some: { teacherId, endedOn: null } } },
    },
    select: { studentId: true },
  })
  return new Set(rows.map(({ studentId }) => studentId))
}

/** The numbers that are required now. `lock`: until the end of the transaction, nobody else changes them */
export async function findRequiredHizb(
  tx: Tx, studyYear: number, semester: Semester, { lock = false } = {}
): Promise<number[] | null> {
  const where = { studyYear_semester: { studyYear, semester } }
  if (lock) await tx.$queryRaw`SELECT 1 FROM required_hizb WHERE study_year = ${studyYear} AND semester = ${semester}::"Semester" FOR UPDATE`
  return (await tx.requiredHizb.findUnique({ where }))?.numbers ?? null
}

/** Two first entries at the same time: the primary key refuses the second one */
export async function saveRequiredHizb(
  tx: Tx, key: { studyYear: StudyYear; semester: Semester }, numbers: number[], updatedById: string, isNew: boolean, now: Date
): Promise<void> {
  const data = { numbers, updatedById, updatedAt: now }
  if (isNew) await tx.requiredHizb.create({ data: { ...key, ...data } })
  else await tx.requiredHizb.update({ where: { studyYear_semester: key }, data })
}

export type NewRecitations = Period & {
  classId: string; studyYear: number; hizbNumbers: number[]; recitedOn: Day; recordedById: string
  rows: { id: string; studentId: string; result: RecitationResult }[]
}

/**
 * Saves those that have no result yet, and returns their IDs. The unique index decides between two requests (11.8).
 * The rows are saved in the order of the students, so two requests never wait for each other in a circle
 */
export async function insertRecitations(tx: Tx, r: NewRecitations, now: Date): Promise<Set<string>> {
  const of = <K extends 'id' | 'studentId' | 'result'>(key: K) => r.rows.map((row) => row[key])
  const saved = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO semester_recitations (id, student_id, academic_year_id, semester, class_id, study_year, hizb_numbers, result, recited_on,
      recorded_by_id, created_at, updated_at)
    SELECT v.id, v.student_id, ${r.academicYearId}::uuid, ${r.semester}::"Semester", ${r.classId}::uuid, ${r.studyYear}, ${r.hizbNumbers}::smallint[],
      v.result, ${r.recitedOn}::date, ${r.recordedById}::uuid, ${now}, ${now}
    FROM unnest(${of('id')}::uuid[], ${of('studentId')}::uuid[], ${of('result')}::"RecitationResult"[]) AS v (id, student_id, result)
    ORDER BY v.student_id
    ON CONFLICT (student_id, academic_year_id, semester) WHERE cancelled_at IS NULL DO NOTHING
    RETURNING id::text`
  return new Set(saved.map(({ id }) => id))
}

type InUse = SemesterRecitationValues & { studentId: string; recordedById: string }

/** The results in use of these students in this semester. A cancelled one does not count */
export async function findSemesterRecitations(tx: Tx, studentIds: string[], period: Period): Promise<InUse[]> {
  const rows = await tx.semesterRecitation.findMany({
    where: { studentId: { in: studentIds }, academicYearId: period.academicYearId, semester: period.semester, cancelledAt: null },
    select: { studentId: true, recordedById: true, result: true, recitedOn: true },
  })
  return rows.map((row) => ({ ...row, recitedOn: fromColumn(row.recitedOn) }))
}

/** The results in use of one student, the latest academic year first, for the student's own page (11.10) */
export function findOwnRecitations(tx: Tx, studentId: string) {
  return tx.semesterRecitation.findMany({
    where: { studentId, cancelledAt: null },
    orderBy: { academicYear: { startDate: 'desc' } },
    select: {
      classId: true, studyYear: true, semester: true, hizbNumbers: true, result: true,
      academicYear: { select: { startDate: true, endDate: true } },
    },
  })
}

type Entry = SemesterRecitationValues & { studentId: string; classId: string; cancelled: boolean }

/** One entry, locked until the end of the transaction */
export async function lockRecitation(tx: Tx, id: string): Promise<Entry | null> {
  await tx.$queryRaw`SELECT 1 FROM semester_recitations WHERE id = ${id}::uuid FOR UPDATE`
  const row = await tx.semesterRecitation.findUnique({ where: { id } })
  return row && {
    studentId: row.studentId, classId: row.classId, result: row.result, recitedOn: fromColumn(row.recitedOn), cancelled: row.cancelledAt !== null,
  }
}

/** The old values stay in the history (11.9). `values` null: the entry is cancelled */
export async function saveRecitationChange(
  tx: Tx, id: string, old: SemesterRecitationValues, values: SemesterRecitationValues | null, changedById: string, now: Date
): Promise<void> {
  await tx.semesterRecitationChange.create({
    data: { recitationId: id, oldResult: old.result, oldRecitedOn: toColumn(old.recitedOn), cancelled: values === null, changedById, createdAt: now },
  })
  await tx.semesterRecitation.update({
    where: { id }, data: values ? { result: values.result, recitedOn: toColumn(values.recitedOn) } : { cancelledAt: now },
  })
}

// ---- For pages ----

export type SemesterResult = SemesterRecitationValues & { studentId: string; hizb: number[] }

/** The results in use, for teachers too: without the person who recorded them */
export async function semesterResults(tx: Tx, studentIds: string[], { academicYearId, semester }: Period): Promise<Map<string, SemesterResult>> {
  const rows = await tx.semesterRecitation.findMany({
    where: { studentId: { in: studentIds }, academicYearId, semester, cancelledAt: null },
    select: { studentId: true, hizbNumbers: true, result: true, recitedOn: true },
  })
  return new Map(rows.map(({ hizbNumbers, recitedOn, ...row }) => [row.studentId, { ...row, hizb: hizbNumbers, recitedOn: fromColumn(recitedOn) }]))
}

export type RecitationEntry = SemesterResult & {
  id: string; academicYearId: string; semester: Semester; className: string; recordedBy: string; recordedAt: Date; cancelled: boolean
  /** The old values, the last change first (11.9) */
  changes: (SemesterRecitationValues & { cancelled: boolean; by: string; at: Date })[]
}

/** Only for admin: every entry of these students with its history, also cancelled ones. The latest first */
export async function recitationHistory(tx: Tx, studentIds: string[], period: Partial<Period> = {}): Promise<RecitationEntry[]> {
  const rows = await tx.semesterRecitation.findMany({
    where: { studentId: { in: studentIds }, academicYearId: period.academicYearId, semester: period.semester },
    select: {
      id: true, studentId: true, academicYearId: true, semester: true, hizbNumbers: true, result: true, recitedOn: true, createdAt: true,
      cancelledAt: true, class: { select: { name: true } }, recordedBy: { select: { fullName: true } },
      changes: {
        select: { oldResult: true, oldRecitedOn: true, cancelled: true, createdAt: true, changedBy: { select: { fullName: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
    },
    orderBy: [{ academicYear: { startDate: 'desc' } }, { semester: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  })
  return rows.map((row) => ({
    id: row.id, studentId: row.studentId, academicYearId: row.academicYearId, semester: row.semester, hizb: row.hizbNumbers,
    result: row.result, recitedOn: fromColumn(row.recitedOn), className: row.class.name, recordedBy: row.recordedBy.fullName,
    recordedAt: row.createdAt, cancelled: row.cancelledAt !== null,
    changes: row.changes.map((x) => ({
      result: x.oldResult, recitedOn: fromColumn(x.oldRecitedOn), cancelled: x.cancelled, by: x.changedBy.fullName, at: x.createdAt,
    })),
  }))
}

/** What admin chose for the study years and semesters (11.1). A pair without numbers is not in the list */
export async function allRequiredHizb(tx: Tx): Promise<{ studyYear: number; semester: Semester; numbers: number[] }[]> {
  return tx.requiredHizb.findMany({
    select: { studyYear: true, semester: true, numbers: true }, orderBy: [{ studyYear: 'asc' }, { semester: 'asc' }],
  })
}

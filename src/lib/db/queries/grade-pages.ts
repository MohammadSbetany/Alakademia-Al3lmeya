import type { Prisma } from '@/generated/prisma/client'
import type { Semester } from '@/generated/prisma/enums'
import { compareArabic } from '@/lib/arabic'
import { fromColumn, hebronDay } from '@/lib/academics/calendar'
import { isId } from '@/lib/academics/input'
import { yearName } from '@/lib/academics/rules'
import { pageOf } from '@/lib/academics/views'
import {
  ACTIVITIES, compare, equal, failedSubjects, gradeText, hundredths, isReady, partsOf, resultNow, studentGrades, subjectGrade, sum, whole,
  ZERO, type EnrollmentFact, type Fraction, type OfferingFact, type PartGrade, type Source,
} from '@/lib/grades'
import { activitiesField } from '@/lib/grades/activities'
import { adminRow, resultKey, teacherRow, type AdminPart, type AdminRow, type TeacherRow } from '@/lib/grades/staff-view'
import { partialText, partName, partText, totalText } from '@/lib/grades/student-view'
import { fillText, messages } from '@/lib/i18n'
import { loadStudents } from './academic-state'
import { loadFacts, loadOfferings, loadStudentFacts } from './grade-facts'
import { factsOf, waitingForResult, waitingResults } from './grade-lists'
import {
  allRequiredHizb, mainClassesIn, recitationHistory, semesterResults, type Period, type RecitationEntry, type SemesterResult,
} from './semester-recitations'

// What the grade pages of admin and teachers show (Requirement 13). Never for students: they have student-grades.ts.
// A function with `viewer` or `teacherId` asks for the open assignment inside its query, so an ended one closes the page (14.4).
// For all others the caller has checked that the user is an admin. A wrong ID gives null, like one that does not exist

type Tx = Prisma.TransactionClient
/** From the session */
export type Viewer = { id: string; role: 'ADMIN' | 'TEACHER' }

const NAMES = {
  id: true, studentId: true, membership: { select: { student: { select: { fullName: true, deactivatedAt: true } }, class: { select: { name: true } } } },
} satisfies Prisma.EnrollmentSelect
const BY_NAME = [{ membership: { student: { fullName: 'asc' } } }, { studentId: 'asc' }] satisfies Prisma.EnrollmentOrderByWithRelationInput[]

const mayOpen = ({ id, role }: Viewer): Prisma.OfferingWhereInput =>
  role === 'ADMIN' ? {} : { assignments: { some: { teacherId: id, endedOn: null } } }
/** The students of AS 19.3 */
const open = { endedOn: null, membership: { mistakeActionId: null } } satisfies Prisma.EnrollmentWhereInput

export type OfferingHead = { id: string; subject: string; semester: Semester; year: string }

async function findHead(tx: Tx, viewer: Viewer, offeringId: string) {
  if (!isId(offeringId)) return null
  const row = await tx.offering.findFirst({
    where: { ...mayOpen(viewer), id: offeringId },
    select: { id: true, semester: true, academicYearId: true, subject: { select: { name: true } }, academicYear: true },
  })
  if (!row) return null
  const { academicYear: y, academicYearId, semester } = row
  const head: OfferingHead = { id: row.id, subject: row.subject.name, semester, year: nameOf(y) }
  return { head, period: { academicYearId, semester }, startsOn: fromColumn(semester === 'FIRST' ? y.semester1Start : y.semester2Start) }
}
const nameOf = (y: { startDate: Date; endDate: Date }) => yearName({ startDate: fromColumn(y.startDate), endDate: fromColumn(y.endDate) })

/** For the title of a page. Null: no such offering, or no open assignment of this teacher */
export const offeringHead = async (tx: Tx, viewer: Viewer, offeringId: string): Promise<OfferingHead | null> =>
  (await findHead(tx, viewer, offeringId))?.head ?? null

// ---- Percentages (2.2, 2.4) ----

export type Percentages = { parts: { key: string; name: string; percentage: string }[]; total: string; isFull: boolean }

function percentagesIn(o: OfferingFact): Percentages {
  const parts = partsOf(o)
  const total = sum(parts.map((p) => p.percentage))
  return {
    parts: parts.map((p) => ({ key: p.key, name: partName(p), percentage: hundredths(p.percentage) })),
    total: hundredths(total), isFull: equal(total, whole(100)),
  }
}
export async function percentagesPage(tx: Tx, offeringId: string, now: Date): Promise<Percentages | null> {
  const offering = isId(offeringId) ? (await loadOfferings(tx, [offeringId], now)).get(offeringId) : undefined
  return offering ? percentagesIn(offering) : null
}

// ---- The students of an offering (13.1 to 13.4) ----

/** The semester recitation beside the grades. NOT_NEEDED: no main class in this semester (11.3) */
export type ShownRecitation = { state: 'RECORDED'; hizb: number[]; result: SemesterResult['result'] } | { state: 'MISSING' | 'NOT_NEEDED' }

async function shownRecitations(tx: Tx, studentIds: string[], period: Period): Promise<(studentId: string) => ShownRecitation> {
  const results = await semesterResults(tx, studentIds, period)
  const mains = new Set((await mainClassesIn(tx, studentIds, period)).map((m) => m.studentId))
  return (id) => {
    const found = results.get(id)
    if (found) return { state: 'RECORDED', hizb: found.hizb, result: found.result }
    return { state: mains.has(id) ? 'MISSING' : 'NOT_NEEDED' }
  }
}

export type TeacherGrades = Record<string, { row: TeacherRow; recitation: ShownRecitation }>

/** 13.1: by student ID, for the students that the page of the teacher shows. One of another offering is not in the result */
export async function teacherGrades(tx: Tx, teacherId: string, offeringId: string, studentIds: string[], now: Date): Promise<TeacherGrades> {
  const viewer: Viewer = { id: teacherId, role: 'TEACHER' }
  const found = await findHead(tx, viewer, offeringId)
  if (!found) return {}
  const rows = await tx.enrollment.findMany({
    where: { ...open, offeringId, offering: mayOpen(viewer), studentId: { in: studentIds.filter(isId) } }, select: { id: true, studentId: true },
  })
  const recitationOf = await shownRecitations(tx, rows.map((r) => r.studentId), found.period)
  const facts = await loadFacts(tx, rows.map((r) => r.id), now)
  return Object.fromEntries(facts.flatMap((e) => {
    const row = teacherRow(e)
    return row ? [[e.studentId, { row, recitation: recitationOf(e.studentId) }]] : []
  }))
}

export type AdminStudent = { name: string; active: boolean; className: string; row: AdminRow; recitation: ShownRecitation }
export type AdminGrades = { percentages: Percentages; students: AdminStudent[]; page: number; pages: number }

/** 13.4: every enrollment of the offering in pages of 20, those that ended early after the others. The caller knows that the offering exists */
export async function adminGrades(tx: Tx, offeringId: string, page: number, now: Date): Promise<AdminGrades | null> {
  const found = await findHead(tx, { id: '', role: 'ADMIN' }, offeringId)
  const percentages = found && (await percentagesPage(tx, offeringId, now))
  if (!percentages) return null
  const { rows, ...shown } = await pageOf(page, await tx.enrollment.count({ where: { offeringId } }), (skip, take) =>
    tx.enrollment.findMany({
      where: { offeringId }, select: NAMES, orderBy: [{ endedOn: { sort: 'desc', nulls: 'first' } }, ...BY_NAME, { id: 'asc' }], skip, take,
    })
  )
  const recitationOf = await shownRecitations(tx, rows.map((r) => r.studentId), found.period)
  const facts = new Map((await loadFacts(tx, rows.map((r) => r.id), now)).map((e) => [e.id, e]))
  return {
    percentages, ...shown,
    students: rows.map(({ id, studentId, membership: { student, class: c } }) => ({
      name: student.fullName, active: !student.deactivatedAt, className: c.name,
      row: adminRow(facts.get(id)!), recitation: recitationOf(studentId),
    })),
  }
}

// ---- The form of the activities grades (4.6, 4.12) ----

export type ActivitiesRow = {
  /** The enrollment */
  id: string
  name: string; className: string
  /** The exact saved grade, as `seen` of saveActivities(). Null: no grade */
  value: string | null
  /** What the field shows, or the page in its place after the release. Empty without a grade */
  text: string
  /** Only text: the final grade is released (4.11) */
  released: boolean
}
export type ActivitiesPage = { offering: OfferingHead; percentage: string; rows: ActivitiesRow[] }

/** All students on one page, by name. Null: no such offering, or no open assignment */
export async function activitiesPage(tx: Tx, viewer: Viewer, offeringId: string, now: Date): Promise<ActivitiesPage | null> {
  const found = await findHead(tx, viewer, offeringId)
  const percentages = found && (await percentagesPage(tx, offeringId, now))
  if (!percentages) return null
  const rows = await tx.enrollment.findMany({ where: { ...open, offeringId, offering: mayOpen(viewer) }, select: NAMES, orderBy: BY_NAME })
  const facts = new Map((await loadFacts(tx, rows.map((r) => r.id), now)).map((e) => [e.id, e]))
  return {
    offering: found.head, percentage: percentages.parts.find((p) => p.key === ACTIVITIES)!.percentage,
    rows: rows.map(({ id, membership }) => {
      const e = facts.get(id)!
      const { key, text } = activitiesField(e)
      return { id, name: membership.student.fullName, className: membership.class.name, value: key, text, released: e.releasedAt !== null }
    }),
  }
}

// ---- One student in one offering, for admin (13.4) ----

/** One value that counted, or counts now. `source` null: admin or a teacher took the grade away */
export type GradeEvent = { source: Source | null; grade: string | null; by: string; at: Date }
export type DetailPart = AdminPart & {
  /** The points or the entered value behind the grade, for example 15 of 20 */
  points: string | null
  /** Somebody entered a grade that can be removed */
  entered: boolean
  /** The result of the exam now, when an admin grade or an older result counts in its place (7.5) */
  examResult: { source: Source; points: string } | null
  /** The last one first. An exam result has an entry only since a release or a decision wrote it down */
  history: GradeEvent[]
}
export type EnrollmentPage = {
  id: string; offering: OfferingHead; student: { id: string; name: string; active: boolean }; className: string
  startedOn: string; endedOn: string | null
  /** The enrollment in the old class, whose grades count here (8.1) */
  movedFrom: { id: string; className: string } | null
  row: Omit<AdminRow, 'parts'>; parts: DetailPart[]
  /** The last one first. `endedAt` null: open now */
  releases: { releasedAt: Date; releasedBy: string; endedAt: Date | null; endedBy: string | null }[]
}

const outOf = (value: string, max: string) => fillText(messages.grades.outOf, { grade: value, max })
const pointsText = ({ points, total }: Pick<PartGrade, 'points' | 'total'>) => outOf(hundredths(points), hundredths(total))
const BY = { select: { fullName: true } } as const
const samePart = (a: PartGrade | null, b: PartGrade | null) =>
  !!a && !!b && a.source === b.source && a.attemptId === b.attemptId && equal(a.points, b.points) && equal(a.total, b.total)

export async function enrollmentPage(tx: Tx, enrollmentId: string, now: Date): Promise<EnrollmentPage | null> {
  if (!isId(enrollmentId)) return null
  const [e] = await loadFacts(tx, [enrollmentId], now)
  if (!e) return null
  const found = await tx.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    select: {
      membership: { select: { student: { select: { fullName: true, deactivatedAt: true } } } },
      enteredGrades: { select: { examId: true, value: true, outOf: true, savedAt: true, savedBy: BY }, orderBy: { number: 'desc' } },
      gradeReleases: { select: { releasedAt: true, endedAt: true, releasedBy: BY, endedBy: BY }, orderBy: [{ releasedAt: 'desc' }, { id: 'desc' }] },
    },
  })
  const used = await tx.examResultDecision.findMany({
    where: { enrollmentId, kind: 'USED' },
    select: { examId: true, attemptId: true, movedFromId: true, points: true, total: true, decidedAt: true, decidedBy: BY },
    orderBy: { number: 'desc' },
  })
  const historyOf = (key: string): GradeEvent[] => [
    ...found.enteredGrades.filter((x) => (x.examId ?? ACTIVITIES) === key).map((x): GradeEvent => ({
      source: x.value === null ? null : x.examId ? 'ADMIN' : 'ACTIVITIES', grade: x.value && outOf(x.value.toString(), x.outOf.toString()),
      by: x.savedBy.fullName, at: x.savedAt,
    })),
    ...used.filter((x) => x.examId === key).map((x): GradeEvent => ({
      source: x.movedFromId ? 'MOVED' : x.attemptId ? 'RESULT' : 'ZERO', grade: outOf(x.points.toString(), x.total.toString()),
      by: x.decidedBy.fullName, at: x.decidedAt,
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime())

  const { parts, ...row } = adminRow(e)
  const { student } = found.membership
  const graded = subjectGrade(e).parts
  return {
    id: e.id, student: { id: e.studentId, name: student.fullName, active: !student.deactivatedAt }, className: e.className,
    offering: { id: e.offering.id, subject: e.offering.subject, semester: e.offering.semester, year: e.offering.yearName },
    startedOn: e.startedOn, endedOn: e.endedOn, movedFrom: e.transferredFrom && { id: e.transferredFrom.id, className: e.transferredFrom.className },
    row,
    parts: parts.map((p, i): DetailPart => {
      const { grade } = graded[i]
      const result = graded[i].exam && resultNow(e, graded[i])
      return {
        ...p, points: grade && pointsText(grade), entered: !!e.entered.get(p.key)?.value,
        examResult: result && !samePart(grade, result) ? { source: result.source, points: pointsText(result) } : null,
        history: historyOf(p.key),
      }
    }),
    releases: found.gradeReleases.map((r) => ({
      releasedAt: r.releasedAt, releasedBy: r.releasedBy.fullName, endedAt: r.endedAt, endedBy: r.endedBy?.fullName ?? null,
    })),
  }
}

// ---- The release page (6.2, 6.5) ----

export type ReleaseFilter = { academicYearId?: string; semester?: Semester; classId?: string; ready: boolean; page: number }
export type ReleaseStudent = { enrollmentId: string; name: string; className: string }
export type ReleaseOffering = OfferingHead & {
  classes: string[]
  /** Of the percentages. `isFull`: 100% */
  total: string; isFull: boolean
  /** For `ready` of releaseGrades() */
  ready: ReleaseStudent[]
  /** `missing` is for fillWithZero(). It is empty when no part has a percentage above 0 */
  notReady: (ReleaseStudent & { missing: { key: string; name: string }[] })[]
  released: number
}

/** Each offering has the names of all its students: 20 of them made a page of 1.8 MB for a phone */
export const RELEASE_PAGE = 10

export async function releasePage(
  tx: Tx, { academicYearId, semester, classId, ready, page }: ReleaseFilter, now: Date
): Promise<{ offerings: ReleaseOffering[]; page: number; pages: number }> {
  const all = await tx.offering.findMany({
    where: {
      academicYearId, semester,
      ...(classId && { OR: [{ classSubjects: { some: { classId, removedAt: null } } }, { enrollments: { some: { ...open, membership: { ...open.membership, classId } } } }] }),
    },
    select: { id: true },
    orderBy: [{ academicYear: { startDate: 'desc' } }, { semester: 'asc' }, { subject: { name: 'asc' } }, { id: 'asc' }],
  })
  let ids = all.map(({ id }) => id)
  if (ready) {
    // Only those without a release can be ready, so past years cost little
    const rows = await tx.enrollment.findMany({
      where: { ...open, offeringId: { in: ids }, gradeReleases: { none: { endedAt: null } } }, select: { id: true },
    })
    const hasReady = new Set((await factsOf(tx, rows.map((r) => r.id), now)).filter((e) => isReady(e)).map((e) => e.offering.id))
    ids = ids.filter((id) => hasReady.has(id))
  }
  const { rows: shown, ...pages } = await pageOf(page, ids.length, async (skip, take) => ids.slice(skip, skip + take), RELEASE_PAGE)

  const facts = await loadOfferings(tx, shown, now)
  const links = await tx.classSubject.findMany({
    where: { offeringId: { in: shown }, removedAt: null }, select: { offeringId: true, class: { select: { name: true } } }, orderBy: { class: { name: 'asc' } },
  })
  const students = await tx.enrollment.findMany({ where: { ...open, offeringId: { in: shown } }, select: NAMES, orderBy: BY_NAME })
  const enrollments = new Map((await factsOf(tx, students.map((s) => s.id), now)).map((e) => [e.id, e]))
  return {
    ...pages,
    offerings: shown.map((id): ReleaseOffering => {
      const o = facts.get(id)!
      const { total, isFull } = percentagesIn(o)
      const row: ReleaseOffering = {
        id, subject: o.subject, semester: o.semester, year: o.yearName, total, isFull,
        classes: links.filter((l) => l.offeringId === id).map((l) => l.class.name), ready: [], notReady: [], released: 0,
      }
      for (const { id: enrollmentId, membership } of students) {
        const e = enrollments.get(enrollmentId)!
        if (e.offering.id !== id) continue
        const student = { enrollmentId, name: membership.student.fullName, className: membership.class.name }
        const grade = subjectGrade(e)
        if (grade.final) row.released++
        else if (isReady(e, grade)) row.ready.push(student)
        else row.notReady.push({ ...student, missing: grade.missing.map((p) => ({ key: p.key, name: partName(p) })) })
      }
      return row
    }),
  }
}

// ---- The pages of the semester recitation (11.7, 11.9) ----

export type RecitationStudent = { id: string; name: string; recorded: Omit<SemesterResult, 'studentId'> | null }
export type RecitationGroup = {
  /** The main class of these students in this semester. One group is one request */
  classId: string; className: string; studyYear: number
  /** What recordRecitations() gets back. Null: not set yet (11.5) */
  hizb: number[] | null
  students: RecitationStudent[]
}
export type TeacherRecitations = {
  offering: OfferingHead
  /** 11.7: nothing is recorded before the semester */
  started: boolean
  groups: RecitationGroup[]
  /** They need no recitation in this semester (11.3) */
  withoutClass: { id: string; name: string }[]
}

/** The students of one offering, by their main class. Null: no open assignment, or no such offering */
export async function teacherRecitations(tx: Tx, teacherId: string, offeringId: string, now: Date): Promise<TeacherRecitations | null> {
  const viewer: Viewer = { id: teacherId, role: 'TEACHER' }
  const found = await findHead(tx, viewer, offeringId)
  if (!found) return null
  const rows = await tx.enrollment.findMany({ where: { ...open, offeringId, offering: mayOpen(viewer) }, select: NAMES, orderBy: BY_NAME })
  const people = rows.map((r) => ({ id: r.studentId, name: r.membership.student.fullName }))
  const mains = new Map((await mainClassesIn(tx, people.map((p) => p.id), found.period)).map((m) => [m.studentId, m.classId]))
  return {
    offering: found.head, started: found.startsOn <= hebronDay(now),
    groups: await recitationGroups(tx, people.filter((p) => mains.has(p.id)).map((p) => ({ ...p, classId: mains.get(p.id)! })), found.period),
    withoutClass: people.filter((p) => !mains.has(p.id)),
  }
}

async function recitationGroups(tx: Tx, people: { id: string; name: string; classId: string }[], period: Period): Promise<RecitationGroup[]> {
  const classes = await tx.class.findMany({
    where: { id: { in: [...new Set(people.map((p) => p.classId))] } }, select: { id: true, name: true, studyYear: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
  })
  const required = await allRequiredHizb(tx)
  const results = await semesterResults(tx, people.map((p) => p.id), period)
  return classes.map(({ id: classId, name, studyYear }) => ({
    classId, className: name, studyYear,
    hizb: required.find((r) => r.studyYear === studyYear && r.semester === period.semester)?.numbers ?? null,
    students: people.filter((p) => p.classId === classId).map(({ id, name }) => {
      const result = results.get(id)
      return { id, name, recorded: result ? { hizb: result.hizb, result: result.result, recitedOn: result.recitedOn } : null }
    }),
  }))
}

export type AdminRecitations = Omit<RecitationGroup, 'students'> & {
  semester: Semester; year: string; started: boolean
  /** `entries` with their history, also cancelled ones. The one in use, if any, is not cancelled */
  students: (RecitationStudent & { entries: RecitationEntry[] })[]
}

/** The students whose main class in this semester is this one. Null: no such class */
export async function adminRecitations(tx: Tx, classId: string, semester: Semester, now: Date): Promise<AdminRecitations | null> {
  const found = isId(classId)
    ? await tx.class.findUnique({ where: { id: classId }, select: { name: true, studyYear: true, academicYearId: true, academicYear: true } })
    : null
  if (!found) return null
  const { academicYear: y, academicYearId } = found
  const period = { academicYearId, semester }
  const members = await tx.user.findMany({
    where: { memberships: { some: { classId, kind: 'MAIN', mistakeActionId: null } } }, select: { id: true, fullName: true },
    orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
  })
  const here = new Set((await mainClassesIn(tx, members.map((m) => m.id), period)).filter((m) => m.classId === classId).map((m) => m.studentId))
  const people = members.filter((m) => here.has(m.id)).map((m) => ({ id: m.id, name: m.fullName, classId }))
  const [group] = await recitationGroups(tx, people, period)
  const entries = await recitationHistory(tx, people.map((p) => p.id), period)
  return {
    classId, className: found.name, studyYear: found.studyYear, semester, year: nameOf(y),
    started: fromColumn(semester === 'FIRST' ? y.semester1Start : y.semester2Start) <= hebronDay(now),
    hizb: (await allRequiredHizb(tx)).find((r) => r.studyYear === found.studyYear && r.semester === semester)?.numbers ?? null,
    students: (group?.students ?? []).map((s) => ({ ...s, entries: entries.filter((x) => x.studentId === s.id) })),
  }
}

// ---- The academic record, for admin (13.5) ----

export type RecordSubject = {
  subject: string
  /** The enrollment whose final grade counts. Null: none yet, or the subject is left out */
  countingId: string | null
  /** The latest enrollment, also with a partial grade */
  latestId: string | null
  /** Older final grades that a repeat replaced */
  earlierIds: string[]
}
export type RecordGrades = {
  overall: string | null
  /** The study years in `overall` */
  finishedYears: number[]
  /** The latest first */
  years: {
    studyYear: number; grade: string | null; partial: boolean; onlySemester: Semester | null
    semesters: { semester: Semester; grade: string | null; counted: number; of: number; subjects: RecordSubject[] }[]
  }[]
  /** By enrollment, also those that ended early or were a mistake */
  rows: Record<string, AdminRow>
  /** The latest first, with the old values, also cancelled ones */
  recitations: (RecitationEntry & { year: string })[]
}

/** Null: no such ID. The caller has checked that it is a student */
export async function recordGrades(tx: Tx, studentId: string, now: Date): Promise<RecordGrades | null> {
  const student = isId(studentId) ? (await loadStudents(tx, [studentId])).get(studentId) : undefined
  if (!student) return null
  const facts = await loadStudentFacts(tx, [studentId], now)
  const { overall, finishedYears, years } = studentGrades(student, facts, hebronDay(now))
  const entries = await recitationHistory(tx, [studentId])
  const names = new Map((await tx.academicYear.findMany({ where: { id: { in: entries.map((x) => x.academicYearId) } } })).map((y) => [y.id, nameOf(y)]))
  return {
    overall: averageText(overall), finishedYears,
    years: years.toReversed().map((y) => ({
      studyYear: y.studyYear, grade: averageText(y.value), partial: !y.finished, onlySemester: y.onlySemester,
      semesters: y.semesters.toReversed().map((s) => ({
        semester: s.semester, grade: averageText(s.value), counted: s.count, of: s.total,
        subjects: s.subjects.map(({ subject, counting, latest, earlier }) => ({
          subject, countingId: counting?.fact.id ?? null, latestId: latest?.id ?? null, earlierIds: earlier.map((x) => x.fact.id),
        })),
      })),
    })),
    rows: Object.fromEntries(facts.map((e) => [e.id, adminRow(e)])),
    recitations: entries.map((x) => ({ ...x, year: names.get(x.academicYearId)! })),
  }
}
const averageText = (x: Fraction | null) => x && gradeText(x, whole(100))

// ---- The two decision lists (7.5, 10.6). Both calculate the whole list, then the page cuts 20 out (design 11.3) ----

/** `grade` is out of `max`, the percentage of the exam. `points` are those behind it */
export type ShownResult = { grade: string; max: string; points: string; source: Source }
export type WaitingResult = {
  enrollmentId: string; examId: string; name: string; active: boolean; className: string
  /** The enrollment ended with a transfer: the result is from the old class, and counts in the new one (8.1) */
  oldClass: boolean
  subject: string; semester: Semester; year: string; exam: string
  inUse: ShownResult | null; result: ShownResult
  /** `result` of decideResult(): what this page showed */
  key: string
}

export async function waitingResultsPage(tx: Tx, page: number, now: Date) {
  const pending = await waitingResults(tx, now)
  const people = await peopleOf(tx, pending.map((p) => p.enrollment.studentId))
  const rows = pending.map(({ enrollment: e, part, inUse, result }): WaitingResult => {
    // A part with 0% shows its result out of 100, as everywhere
    const max = compare(part.percentage, ZERO) > 0 ? hundredths(part.percentage) : '100'
    const shown = (grade: PartGrade): ShownResult => ({
      grade: partText({ grade, percentage: part.percentage })!, max, points: pointsText(grade), source: grade.source,
    })
    const person = people.get(e.studentId)!
    return {
      enrollmentId: e.id, examId: part.key, name: person.fullName, active: !person.deactivatedAt, className: e.className, oldClass: e.endedOn !== null,
      subject: e.offering.subject, semester: e.offering.semester, year: e.offering.yearName, exam: partName(part),
      inUse: inUse && shown(inUse), result: shown(result), key: resultKey(result),
    }
  })
  rows.sort((a, b) => compareArabic(a.name, b.name) || compareArabic(a.subject, b.subject) || a.enrollmentId.localeCompare(b.enrollmentId))
  return pageOf(page, rows.length, async (skip, take) => rows.slice(skip, skip + take))
}

export type DecisionRow = {
  studentId: string; name: string; classId: string; className: string; membershipId: string
  automaticFailed: boolean
  failed: { enrollmentId: string; subject: string; semester: Semester; year: string; grade: string }[]
}

export async function decisionsPage(tx: Tx, page: number, now: Date) {
  const all = await waitingForResult(tx, now)
  return pageOf(page, all.length, async (skip, take) =>
    all.slice(skip, skip + take).map(({ class: c, failed, ...student }): DecisionRow => ({
      ...student, classId: c.id, className: c.name,
      failed: failed.map(({ fact: e, grade }) => ({
        enrollmentId: e.id, subject: e.offering.subject, semester: e.offering.semester, year: e.offering.yearName,
        grade: totalText(grade, e.offering.passMark),
      })),
    }))
  )
}

async function peopleOf(tx: Tx, ids: string[]) {
  const rows = await tx.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, deactivatedAt: true } })
  return new Map(rows.map((row) => [row.id, row]))
}

// ---- The grades beside each student on the results page of a class (10.10) ----

export type ResultSubject = {
  enrollmentId: string; subject: string; semester: Semester; year: string
  grade: string | null; passed: boolean | null; released: boolean
}
export type ResultGrades = {
  /** Of the academic year of the class. A single-subject membership: only its own ones */
  subjects: ResultSubject[]
  /** Failed subjects of other years: they stop the move too (10.1) */
  failedBefore: ResultSubject[]
}

const toResultSubject = (e: EnrollmentFact): ResultSubject => {
  const g = subjectGrade(e)
  return {
    enrollmentId: e.id, subject: e.offering.subject, semester: e.offering.semester, year: e.offering.yearName,
    grade: g.final ? totalText(g, e.offering.passMark) : partialText(g.parts), passed: g.passed, released: g.final,
  }
}

/** By membership ID, for the students that the page shows */
export async function resultGrades(
  tx: Tx, rows: { membershipId: string; studentId: string }[], now: Date
): Promise<Record<string, ResultGrades>> {
  const ids = [...new Set(rows.map((r) => r.studentId))]
  const states = await loadStudents(tx, ids)
  const facts = Map.groupBy(await loadStudentFacts(tx, ids, now), (f) => f.studentId)
  return Object.fromEntries(rows.map(({ membershipId, studentId }) => {
    const [s, own] = [states.get(studentId)!, facts.get(studentId) ?? []]
    const m = s.memberships.find((x) => x.id === membershipId)!
    const isMain = m.kind === 'MAIN'
    const subjects = own
      .filter((f) => !f.endedOn && !f.mistake && (isMain ? f.offering.yearId === m.class.year.id : f.membershipId === m.id))
      .sort((a, b) => a.offering.semester.localeCompare(b.offering.semester) || compareArabic(a.offering.subject, b.offering.subject))
    const failedBefore = isMain
      ? failedSubjects(s, own, hebronDay(now)).filter(({ fact }) => fact.offering.yearId !== m.class.year.id).map(({ fact }) => fact)
      : []
    return [membershipId, { subjects: subjects.map(toResultSubject), failedBefore: failedBefore.map(toResultSubject) }]
  }))
}

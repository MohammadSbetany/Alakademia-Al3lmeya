import type { CountedYearSource, MembershipKind, Role, Semester } from '@/generated/prisma/client'
import { expect } from 'vitest'
import type { ChangeContext, Outcome } from '@/lib/academics'
import { db } from '@/lib/db'

// Creates rows directly, without the operations. Every test file has its own empty database.

const date = (day: string) => new Date(`${day}T00:00:00Z`)

let count = 0

export async function user(role: Role, name: string = role): Promise<string> {
  count += 1
  const { id } = await db.user.create({
    data: {
      fullName: `${name} ${count}`,
      phoneNumber: '0599000000',
      idNumberHmac: `world-${count}`,
      idNumberLast4: '0000',
      role,
    },
  })
  return id
}

const subjects = new Map<string, string>()

/** The same name always gives the same subject */
export async function subject(name: string): Promise<string> {
  const known = subjects.get(name)
  if (known) return known
  const { id } = await db.subject.create({ data: { name } })
  subjects.set(name, id)
  return id
}

/** September 1 to June 30. Semester 1 ends on January 15, and semester 2 starts on February 1 */
export async function year(start: number): Promise<string> {
  const { id } = await db.academicYear.create({
    data: {
      startDate: date(`${start}-09-01`),
      endDate: date(`${start + 1}-06-30`),
      semester1Start: date(`${start}-09-01`),
      semester1End: date(`${start + 1}-01-15`),
      semester2Start: date(`${start + 1}-02-01`),
      semester2End: date(`${start + 1}-06-30`),
    },
  })
  return id
}

export type TestClass = { id: string; name: string; o: Record<string, string>; all: string[] }

/**
 * `names` are subjects with their semester, for example 'فقه@1'. The class gets a new offering for each,
 * or the one in `shared`. `o` has the offerings by the same names.
 */
export async function klass(
  academicYearId: string,
  studyYear: number,
  names: string[],
  shared: Record<string, string> = {}
): Promise<TestClass> {
  count += 1
  const { id, name } = await db.class.create({ data: { name: `صف ${count}`, academicYearId, studyYear } })
  const o: Record<string, string> = {}
  for (const key of names) {
    const [subjectName, number] = key.split('@')
    const semester: Semester = number === '1' ? 'FIRST' : 'SECOND'
    const subjectId = await subject(subjectName)
    o[key] =
      shared[key] ?? (await db.offering.create({ data: { subjectId, academicYearId, semester } })).id
    await db.classSubject.create({ data: { classId: id, offeringId: o[key], subjectId, semester } })
  }
  return { id, name, o, all: Object.values(o) }
}

type MemberOptions = {
  kind?: MembershipKind
  /** The membership and its enrollments end on this day */
  leftOn?: string
  source?: CountedYearSource
  /** Without it, the study year of the class */
  studyYear?: number
}

/** Puts a student into a class with these offerings. The result has the enrollments by their offering */
export async function member(
  studentId: string,
  { id: classId }: TestClass,
  offeringIds: string[],
  startedOn: string,
  { kind = 'MAIN', leftOn, source = 'CLASS', studyYear }: MemberOptions = {}
): Promise<{ id: string; enrollments: Record<string, string> }> {
  const action = () => db.studentAction.create({ data: { studentId, createdAt: date(startedOn) } })
  const start = { studentId, startedOn: date(startedOn), startActionId: (await action()).id }
  const end = leftOn ? { endedOn: date(leftOn), endKind: 'LEFT' as const, endActionId: (await action()).id } : {}
  const { id } = await db.classMembership.create({
    data: { ...start, ...end, classId, kind, openedAt: date(startedOn) },
  })
  const countedStudyYear = studyYear ?? (await db.class.findUniqueOrThrow({ where: { id: classId } })).studyYear
  const enrollments: Record<string, string> = {}
  for (const offeringId of offeringIds) {
    const data = { ...start, ...end, membershipId: id, offeringId, countedStudyYear, countedYearSource: source }
    enrollments[offeringId] = (await db.enrollment.create({ data })).id
  }
  return { id, enrollments }
}

/**
 * Exactly these IDs, in any order. The subjects of a class have the order of their creation, and those that klass()
 * creates in the same millisecond come in a random one
 */
export const inAnyOrder = (ids: string[]) =>
  expect.toSatisfy((found: string[]) => `${[...found].sort()}` === `${[...ids].sort()}`)

let looks = 0

/** An admin, or the system, who works on this day. Each look at a clock is a millisecond later, so the order is clear */
export function at(actor: string | 'automatic', day: string): ChangeContext {
  const start = Date.parse(`${day}T09:00:00Z`)
  return {
    actor: actor === 'automatic' ? actor : { id: actor, role: 'ADMIN' },
    ipAddress: null,
    clock: () => new Date(start + looks++),
  }
}

/** 'saved', the error, or the codes of the warnings, for example 'W1 W8' */
export function codes(outcome: Outcome<unknown>): string {
  if (outcome.success) return 'saved'
  if ('error' in outcome) return outcome.error
  return outcome.warnings
    .flatMap((group) => group.warnings.map(({ code }) => code))
    .sort()
    .join(' ')
}

/** How often each answer came back, for parallel requests */
export function tally(outcomes: Outcome<unknown>[]): Record<string, number> {
  const count: Record<string, number> = {}
  for (const code of outcomes.map(codes)) count[code] = (count[code] ?? 0) + 1
  return count
}

/** Admin confirms exactly these warnings */
export const fingerprints = (outcome: Outcome<unknown>): string[] =>
  !outcome.success && 'warnings' in outcome ? outcome.warnings.map((group) => group.fingerprint) : []

/** Sends the request again with the warnings that came back, like an admin who confirms at once */
export async function insist<T>(run: (confirmed: string[]) => Promise<Outcome<T>>): Promise<Outcome<T>> {
  const first = await run([])
  return !first.success && 'warnings' in first ? run(fingerprints(first)) : first
}

/** The data of an outcome that must be saved */
export async function saved<T>(run: Promise<Outcome<T>>): Promise<T> {
  const outcome = await run
  if (!outcome.success) throw new Error(`not saved: ${codes(outcome)}`)
  return outcome.data
}

const dayOf = (value: Date) => value.toISOString().slice(0, 10)

/**
 * All enrollments of a student as short texts, for example 'صف 1 فقه@1 y1:CLASS counts' or
 * 'صف 1 فقه@1 y1:CLASS LEFT 2030-12-01'. `linked` is an enrollment that continues one of the old class.
 */
export async function enrollmentsOf(studentId: string): Promise<string[]> {
  const rows = await db.enrollment.findMany({
    where: { studentId },
    include: { offering: { include: { subject: true } }, membership: { include: { class: true } } },
  })
  return rows
    .map(({ offering, membership, countedStudyYear, countedYearSource, endKind, endedOn, transferredFromId }) => {
      const key = `${offering.subject.name}@${offering.semester === 'FIRST' ? 1 : 2}`
      const status = endedOn ? `${endKind} ${dayOf(endedOn)}` : 'counts'
      const year = `y${countedStudyYear}:${countedYearSource}`
      return `${membership.class.name} ${key} ${year} ${status}${transferredFromId ? ' linked' : ''}`
    })
    .sort()
}

/** Only those that count: the active and the completed ones */
export const countingOf = async (studentId: string) =>
  (await enrollmentsOf(studentId)).filter((text) => text.includes(' counts'))

/** All memberships of a student in the order of their creation, for example 'صف 1 MAIN 2030-09-01 LEFT 2030-12-01' */
export async function membershipsOf(studentId: string): Promise<string[]> {
  const rows = await db.classMembership.findMany({
    where: { studentId },
    include: { class: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map((m) =>
    [
      m.class.name,
      m.kind,
      dayOf(m.startedOn),
      ...(m.endedOn ? [m.endKind, dayOf(m.endedOn)] : []),
      ...(m.result ? [m.result] : []),
      ...(m.mistakeActionId ? ['MISTAKE'] : []),
    ].join(' ')
  )
}

/** The two entries of the midterm and final that a new offering gets (spec 6, 7.1) */
export async function examEntriesOf(offeringId: string, userId: string) {
  const exams = await db.exam.findMany({ where: { offeringId } })
  return exams.map(({ id, type }) => ({
    userId, action: 'exam_created', details: { examId: id, offeringId, type, percentage: '40' },
  }))
}

/** All rows that the operations can change, to show that nothing was saved */
export const everything = async () => ({
  years: await db.academicYear.findMany({ orderBy: { id: 'asc' } }),
  subjects: await db.subject.findMany({ orderBy: { id: 'asc' } }),
  classes: await db.class.findMany({ orderBy: { id: 'asc' } }),
  offerings: await db.offering.findMany({ orderBy: { id: 'asc' } }),
  exams: await db.exam.findMany({ orderBy: { id: 'asc' } }),
  examQuestions: await db.examQuestion.findMany({ orderBy: { id: 'asc' } }),
  makeups: await db.examMakeup.findMany({ orderBy: { id: 'asc' } }),
  makeupRequests: await db.makeupRequest.findMany({ orderBy: { id: 'asc' } }),
  introQuestions: await db.examIntroQuestion.findMany({ orderBy: { id: 'asc' } }),
  questions: await db.question.findMany({ orderBy: { id: 'asc' } }),
  versions: await db.questionVersion.findMany({ orderBy: [{ questionId: 'asc' }, { number: 'asc' }], include: { answerKey: true } }),
  classSubjects: await db.classSubject.findMany({ orderBy: { id: 'asc' } }),
  assignments: await db.teacherAssignment.findMany({ orderBy: { id: 'asc' } }),
  actions: await db.studentAction.findMany({ orderBy: { id: 'asc' } }),
  memberships: await db.classMembership.findMany({ orderBy: { id: 'asc' } }),
  enrollments: await db.enrollment.findMany({ orderBy: { id: 'asc' } }),
  moves: await db.enrollmentMove.findMany({ orderBy: { id: 'asc' } }),
  recitations: await db.year3Recitation.findMany({ orderBy: { id: 'asc' } }),
  recitationChanges: await db.year3RecitationChange.findMany({ orderBy: { id: 'asc' } }),
  lectures: await db.lecture.findMany({ orderBy: { id: 'asc' } }),
  attendance: await db.attendance.findMany({ orderBy: [{ lectureId: 'asc' }, { studentId: 'asc' }] }),
  attendanceValues: await db.attendanceValue.findMany({ orderBy: { id: 'asc' } }),
  attempts: await db.examAttempt.findMany({ orderBy: { id: 'asc' } }),
  examAnswers: await db.examAnswer.findMany({ orderBy: [{ attemptId: 'asc' }, { questionId: 'asc' }] }),
  introAnswers: await db.examIntroAnswer.findMany({ orderBy: [{ attemptId: 'asc' }, { questionId: 'asc' }] }),
  enteredGrades: await db.enteredGrade.findMany({ orderBy: { id: 'asc' } }),
  gradeDecisions: await db.examResultDecision.findMany({ orderBy: { id: 'asc' } }),
  gradeReleases: await db.gradeRelease.findMany({ orderBy: { id: 'asc' } }),
  requiredHizb: await db.requiredHizb.findMany({ orderBy: [{ studyYear: 'asc' }, { semester: 'asc' }] }),
  semesterRecitations: await db.semesterRecitation.findMany({ orderBy: { id: 'asc' } }),
  semesterRecitationChanges: await db.semesterRecitationChange.findMany({ orderBy: { id: 'asc' } }),
  audit: await db.auditLog.findMany({ orderBy: { id: 'asc' } }),
})

/** Runs something that must change nothing, and returns its answer */
export async function unchanged<T>(run: () => Promise<T>): Promise<T> {
  const before = await everything()
  const answer = await run()
  expect(await everything()).toEqual(before)
  return answer
}

/** The audit entry of the change cannot be saved, so nothing of the change may be saved (21.4) */
export async function failsWithItsAuditEntry(
  ctx: ChangeContext,
  run: (ctx: ChangeContext) => Promise<unknown>
): Promise<void> {
  // PostgreSQL cannot store this character
  await unchanged(() => expect(run({ ...ctx, ipAddress: '\u0000' })).rejects.toThrow())
}

/** The audit entries that `run` writes, without the fields that every entry has */
export async function entriesOf<T>(run: () => Promise<T>): Promise<{ data: T; entries: unknown[] }> {
  const known = new Set((await db.auditLog.findMany({ select: { id: true } })).map(({ id }) => id))
  const data = await run()
  const rows = await db.auditLog.findMany({ orderBy: { id: 'asc' } })
  const added = rows.filter(({ id }) => !known.has(id))
  return { data, entries: added.map(({ userId, action, details }) => ({ userId, action, details })) }
}

/**
 * Checks which warnings come back, and that nothing is saved without a confirmation or with a wrong one.
 * Then it confirms exactly these.
 */
export async function confirm<T>(
  expected: string,
  run: (confirmed: string[]) => Promise<Outcome<T>>
): Promise<T> {
  let outcome = await unchanged(() => run([]))
  expect(codes(outcome)).toBe(expected)
  if (!outcome.success && 'warnings' in outcome) {
    const { warnings } = outcome
    expect(await unchanged(() => run(['0'.repeat(64)]))).toEqual(outcome)
    outcome = await run(warnings.map((group) => group.fingerprint))
  }
  if (!outcome.success) throw new Error(`not saved: ${codes(outcome)}`)
  return outcome.data
}

/** The year result of a membership, as the operation of a later task saves it */
export async function passed(studentId: string, membershipId: string): Promise<void> {
  const action = await db.studentAction.create({ data: { studentId, createdAt: new Date() } })
  await db.classMembership.update({
    where: { id: membershipId },
    data: { result: 'PASSED', resultAt: new Date(), resultActionId: action.id },
  })
}

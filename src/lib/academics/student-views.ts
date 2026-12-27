import type { RecitationResult, YearResult } from '@/generated/prisma/client'
import * as lists from '@/lib/db/queries/academic-lists'
import { loadClasses, loadStudents } from '@/lib/db/queries/academic-state'
import { db } from '@/lib/db'
import type { MessageKey } from '@/lib/i18n'
import { fromColumn, hebronDay, type Day } from './calendar'
import { isId } from './input'
import { planMain } from './main-membership'
import {
  countedYear, earlierEnrollments, enrollmentStatus, hasOffering, isOpen, leftOutSubjects, membershipStatus,
  semesterEnded, shownMembership, yearName, type EnrollmentStatus, type MembershipStatus,
} from './rules'
import { planSingle } from './single-subjects'
import { canHaveResult } from './year-results'
import type { EnrollmentState, MembershipState, StudentState, StudyYear } from './state'
import { getClassSummary, pageNumber, PAGE_SIZE, pageOf, toClass, type ClassSummary } from './views'

// What the admin pages show about students. The caller has checked that the user is an admin.
// The state of a student never leaves this file: each function returns only what its page shows.

type Semester = 'FIRST' | 'SECOND'

// ---- Adding students ----

export type FoundStudent = {
  /** The class of the open main membership, when it is another one. A warning about it links to its results */
  otherClassId?: string
  id: string
  name: string
  active: boolean
  /** Only when another student has the same name */
  idLast4?: string
  /** In this class already, so cannot be chosen */
  inClass: boolean
}

export async function getAddStudentsPage(classId: string, query: Record<string, unknown>, search: string) {
  const summary = await getClassSummary(classId)
  if (!summary) return null
  const today = hebronDay(new Date())
  const state = (await loadClasses(db, [classId])).get(classId)!

  const page = await pageOf(pageNumber.parse(query.page), await lists.countStudents(db, search), (skip, take) =>
    lists.findStudents(db, search, { skip, take })
  )
  const shared = await lists.findSharedNames(db, page.rows.map((s) => s.fullName))
  const inClass = await lists.findMainStudentIds(db, classId, page.rows.map((s) => s.id))

  const others = await lists.findOpenMainClasses(db, classId, page.rows.map((s) => s.id))

  return {
    class: summary,
    today,
    subjects: state.links
      .filter((link) => !link.removedAt)
      .map(({ offering }) => ({
        offeringId: offering.id,
        subject: offering.subject,
        semester: offering.semester,
        ended: semesterEnded(offering, today),
      }))
      .sort((a, b) => a.semester.localeCompare(b.semester) || a.subject.localeCompare(b.subject, 'ar')),
    students: page.rows.map(
      (s): FoundStudent => ({
        id: s.id,
        name: s.fullName,
        active: !s.deactivatedAt,
        idLast4: shared.has(s.fullName) ? s.idNumberLast4 : undefined,
        inClass: inClass.has(s.id),
        otherClassId: others.get(s.id),
      })
    ),
    page: page.page,
    pages: page.pages,
  }
}

// ---- Actions on a membership ----

/** What the buttons of one membership need */
export type MembershipControls = {
  id: string
  classId: string
  /** 8.11, 14.11: the results page of the class can record or change the result of this membership */
  canHaveResult: boolean
  hasResult: boolean
  studentId: string
  studentName: string
  className: string
  kind: 'MAIN' | 'SUBJECT_ONLY'
  status: MembershipStatus
  startedOn: Day
  endedOn: Day | null
  /** The action that the undo takes back */
  undoes: string | null
  /** 11.7: active subjects with other classes, which stay when this membership ends */
  kept: { subject: string; className: string }[]
  /** 7.6: the membership that the transfer of this one started */
  movedTo?: { membershipId: string; className: string }
}

async function transfersOf(students: StudentState[]) {
  const actions = students.flatMap((s) =>
    s.memberships.flatMap((m) => (m.endKind === 'TRANSFERRED' && m.endActionId ? [m.endActionId] : []))
  )
  const started = await lists.findMembershipsStartedBy(db, actions)
  return new Map(started.map((m) => [m.startActionId, { membershipId: m.id, className: m.class.name }]))
}

const controlsOf = (
  s: StudentState,
  m: MembershipState,
  transfers: Awaited<ReturnType<typeof transfersOf>>,
  today: Day
): MembershipControls => ({
  id: m.id,
  classId: m.class.id,
  canHaveResult: canHaveResult({ student: s, membership: m }, today),
  hasResult: m.result !== null,
  studentId: s.id,
  studentName: s.name,
  className: m.class.name,
  kind: m.kind,
  status: membershipStatus(m),
  startedOn: m.startedOn,
  endedOn: m.endedOn,
  undoes: m.mistakeActionId ?? m.endActionId,
  kept: s.enrollments
    .filter((e) => e.membershipId !== m.id && enrollmentStatus(s, e, today) === 'ACTIVE')
    .map((e) => ({
      subject: e.offering.subject,
      className: s.memberships.find((other) => other.id === e.membershipId)!.class.name,
    })),
  movedTo: m.endKind === 'TRANSFERRED' ? transfers.get(m.endActionId!) : undefined,
})

const newestFirst = (a: MembershipState, b: MembershipState) => b.openedAt.getTime() - a.openedAt.getTime()

// ---- The students of a class ----

export type ClassStudent = {
  id: string
  name: string
  active: boolean
  idLast4?: string
  /** 17.2: of an open membership, or else of the latest one */
  status: MembershipStatus
  kind: 'MAIN' | 'SUBJECT_ONLY'
  subjects: number
  /** Every membership of the student in this class, the newest first */
  memberships: MembershipControls[]
}

/** 18.3 and 18.7: by name in Arabic order, 20 per page */
export async function getClassStudents(classId: string, query: Record<string, unknown>, search: string) {
  const collator = new Intl.Collator('ar')
  const people = isId(classId) ? await lists.findClassPeople(db, classId, search) : []
  people.sort((a, b) => collator.compare(a.fullName, b.fullName) || a.id.localeCompare(b.id))
  const pages = Math.max(1, Math.ceil(people.length / PAGE_SIZE))
  const page = Math.min(pageNumber.parse(query.page), pages)
  const shown = people.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const states = await loadStudents(db, shown.map((s) => s.id))
  const transfers = await transfersOf([...states.values()])
  const today = hebronDay(new Date())

  const students = shown.map((person): ClassStudent => {
    const s = states.get(person.id)!
    const here = s.memberships.filter((m) => m.class.id === classId).sort(newestFirst)
    const current = here.find(isOpen) ?? here.find((m) => !m.mistakeActionId) ?? here[0]
    return {
      id: s.id,
      name: s.name,
      active: s.active,
      idLast4: people.some((other) => other.id !== s.id && other.fullName === s.name)
        ? person.idNumberLast4
        : undefined,
      status: membershipStatus(current),
      kind: current.kind,
      subjects: s.enrollments.filter((e) => e.membershipId === current.id && !e.endedOn).length,
      memberships: here.map((m) => controlsOf(s, m, transfers, today)),
    }
  })
  return { students, page, pages }
}

// ---- The academic record ----

/** 11.10: how something ended or was marked, who recorded it and why */
export type Recorded = {
  kind: 'LEFT' | 'REMOVED' | 'TRANSFERRED' | 'SUBJECT_REMOVED' | 'MISTAKE'
  /** The day that admin chose */
  day: Day
  /** Null: an automatic change */
  by: string | null
  reason: string | null
}

export type RecordEnrollment = {
  id: string
  subject: string
  semester: Semester
  status: EnrollmentStatus
  countedStudyYear: StudyYear
  startedOn: Day
  ended: Recorded | null
  /** 10.7: the classes where the student completed this subject before. Not empty: a repeat */
  earlier: string[]
  /** Undo of this one subject (12.2) */
  undoes: string | null
  canUndo: boolean
}

export type RecordMembership = {
  result: (ResultRecord & { result: YearResult }) | null
  controls: MembershipControls
  class: ClassSummary
  history: Recorded[]
  enrollments: RecordEnrollment[]
}

/** Who recorded or last changed a year result. `by` is null for an automatic change */
export type ResultRecord = { by: string | null; day: Day }

async function resultsOf(membershipIds: string[]): Promise<Map<string, ResultRecord>> {
  const rows = await lists.findResultRecords(db, membershipIds)
  return new Map(
    rows.map(({ id, resultAction }) => [
      id,
      { by: resultAction!.recordedBy?.fullName ?? null, day: hebronDay(resultAction!.createdAt) },
    ])
  )
}

export type ResultRow = {
  membershipId: string
  studentId: string
  name: string
  active: boolean
  /** Only when another student of the list has the same name */
  idLast4?: string
  kind: 'MAIN' | 'SUBJECT_ONLY'
  status: MembershipStatus
  record: (ResultRecord & { result: YearResult }) | null
  /** 14.10: shown before a result is saved */
  leftOut: { subject: string; studyYear: StudyYear }[]
}

/**
 * The results page of a class (14.1 to 14.12). A student is listed with the membership that can get a result now,
 * and with every membership that has one, so it can be changed or withdrawn.
 */
export async function getResultsPage(classId: string, query: Record<string, unknown>) {
  const summary = await getClassSummary(classId)
  if (!summary) return null
  const today = hebronDay(new Date())
  const people = await lists.findClassPeople(db, classId, '')
  const states = await loadStudents(db, people.map((p) => p.id))
  const collator = new Intl.Collator('ar')
  people.sort((a, b) => collator.compare(a.fullName, b.fullName) || a.id.localeCompare(b.id))

  const all = people.flatMap((person) => {
    const student = states.get(person.id)!
    const current = shownMembership(student, classId)?.id
    return student.memberships
      .filter((m) => m.class.id === classId && !m.mistakeActionId)
      .filter((m) => m.result || (m.id === current && canHaveResult({ student, membership: m }, today)))
      .sort(newestFirst)
      .map((membership) => ({ person, student, membership }))
  })
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE))
  const page = Math.min(pageNumber.parse(query.page), pages)
  const shown = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const results = await resultsOf(shown.map((row) => row.membership.id))
  const names = new Map(all.map(({ person }) => [person.id, person.fullName]))

  const rows = shown.map(({ person, student, membership: m }): ResultRow => ({
    membershipId: m.id,
    studentId: student.id,
    name: student.name,
    active: student.active,
    idLast4: [...names].some(([id, name]) => id !== student.id && name === student.name)
      ? person.idNumberLast4
      : undefined,
    kind: m.kind,
    status: membershipStatus(m),
    record: m.result ? { result: m.result, ...results.get(m.id)! } : null,
    leftOut: leftOutSubjects(student).map(({ subject, studyYear }) => ({ subject, studyYear })),
  }))
  return { class: summary, rows, page, pages }
}

export type RecordRecitation = {
  id: string
  result: RecitationResult
  recitedOn: Day
  by: string
  enteredOn: Day
  cancelled: boolean
  inUse: boolean
  /** The values before each change or cancellation, the oldest first (16.11) */
  changes: { result: RecitationResult; recitedOn: Day; cancelled: boolean; by: string; on: Day }[]
}

export async function getStudentRecord(id: string) {
  const account = isId(id) ? await lists.findStudentAccount(db, id) : null
  if (!account) return null
  const s = (await loadStudents(db, [id])).get(id)!
  const today = hebronDay(new Date())
  const transfers = await transfersOf([s])

  const actionIds = [
    ...s.memberships.flatMap((m) => [m.endActionId, m.mistakeActionId]),
    ...s.enrollments.map((e) => e.endActionId),
  ].filter((actionId): actionId is string => actionId !== null)
  const actions = new Map((await lists.findActions(db, actionIds)).map((a) => [a.id, a]))
  const recorded = (actionId: string, kind: Recorded['kind'], day?: Day | null): Recorded => {
    const action = actions.get(actionId)!
    return {
      kind,
      day: day ?? hebronDay(action.createdAt),
      by: action.recordedBy?.fullName ?? null,
      reason: action.reason,
    }
  }
  const endKinds = new Map((await lists.findEndKinds(db, id)).map((row) => [row.id, row.endKind!]))
  const classOf = (membershipId: string) => s.memberships.find((m) => m.id === membershipId)!.class

  const results = await resultsOf(s.memberships.map((m) => m.id))
  const enrollment = (e: EnrollmentState, m: MembershipState): RecordEnrollment => ({
    id: e.id,
    subject: e.offering.subject,
    semester: e.offering.semester,
    status: enrollmentStatus(s, e, today),
    countedStudyYear: e.countedStudyYear,
    startedOn: e.startedOn,
    ended: e.endActionId ? recorded(e.endActionId, endKinds.get(e.id)!, e.endedOn) : null,
    earlier: [...new Set(earlierEnrollments(s, e.offering, today).map((other) => classOf(other.membershipId).name))],
    undoes: e.endActionId,
    canUndo: e.endedOn !== null && !m.endedOn && !m.mistakeActionId && hasOffering(m.class, e.offering.id),
  })

  const summaries = new Map((await lists.findAllClasses(db)).map((row) => [row.id, toClass(row)]))
  const memberships = [...s.memberships].sort(newestFirst).map(
    (m): RecordMembership => ({
      controls: controlsOf(s, m, transfers, today),
      class: summaries.get(m.class.id)!,
      result: m.result && !m.mistakeActionId ? { result: m.result, ...results.get(m.id)! } : null,
      history: [
        ...(m.endActionId ? [recorded(m.endActionId, m.endKind!, m.endedOn)] : []),
        ...(m.mistakeActionId ? [recorded(m.mistakeActionId, 'MISTAKE')] : []),
      ],
      enrollments: s.enrollments.filter((e) => e.membershipId === m.id).map((e) => enrollment(e, m)),
    })
  )

  const entries = await lists.findStudentRecitations(db, id)
  const inUse = entries.find((entry) => !entry.cancelledAt)?.id
  const recitations: RecordRecitation[] = entries.map((entry) => ({
    id: entry.id,
    result: entry.result,
    recitedOn: fromColumn(entry.recitedOn),
    by: entry.recordedBy.fullName,
    enteredOn: hebronDay(entry.createdAt),
    cancelled: entry.cancelledAt !== null,
    inUse: entry.id === inUse,
    changes: entry.changes.map((change) => ({
      result: change.oldResult,
      recitedOn: fromColumn(change.oldRecitedOn),
      cancelled: change.cancelled,
      by: change.changedBy.fullName,
      on: hebronDay(change.createdAt),
    })),
  }))

  return {
    student: { id: account.id, name: account.fullName, active: !account.deactivatedAt },
    recitations,
    memberships,
    leftOut: leftOutSubjects(s).map(({ subjectId, subject, studyYear, className }) => ({
      subjectId,
      subject,
      studyYear,
      className,
    })),
  }
}

// ---- Transfer ----

export type PlanSubject = { offeringId: string; subject: string; semester: Semester }

export async function getTransferPage(studentId: string, query: Record<string, unknown>) {
  const account = isId(studentId) ? await lists.findStudentAccount(db, studentId) : null
  if (!account) return null
  const s = (await loadStudents(db, [studentId])).get(studentId)!
  const current = s.memberships.find((m) => m.kind === 'MAIN' && isOpen(m))
  const today = hebronDay(new Date())
  const classes = (await lists.findAllClasses(db)).map(toClass)
  const base = {
    student: { id: account.id, name: account.fullName },
    today,
    current: current && { membershipId: current.id, class: classes.find((c) => c.id === current.class.id)! },
    classes: classes.filter((c) => c.id !== current?.class.id),
  }

  const classId = typeof query.class === 'string' ? query.class : ''
  const date = typeof query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date) ? query.date : today
  const target = base.classes.find((c) => c.id === classId)
  if (!current || !target) return { ...base, classId: '', date, plan: null, error: null }

  const state = (await loadClasses(db, [target.id])).get(target.id)!
  const planned = planMain(s, state, [], today, { date })
  const startOk = date === today || (date < today && date >= state.year.startDate)
  const error: MessageKey | null = !startOk
    ? 'academics.transferDateInvalid'
    : 'error' in planned ? planned.error : null
  if (error || 'error' in planned) return { ...base, classId: target.id, date, plan: null, error }

  const shown = (offering: { id: string; subject: string; semester: Semester }): PlanSubject => ({
    offeringId: offering.id,
    subject: offering.subject,
    semester: offering.semester,
  })
  const moving = new Set([...planned.moves.map((m) => m.enrollment.id), ...planned.ends.map((e) => e.id)])
  // Subjects that the student has or gets anyway cannot be chosen again
  const has = new Set([
    ...s.enrollments.filter((e) => !e.endedOn && !planned.ends.includes(e)).map((e) => e.offering.id),
    ...planned.creates.map((e) => e.offering.id),
  ])
  return {
    ...base,
    classId: target.id,
    date,
    error,
    plan: {
      stays: s.enrollments
        .filter((e) => e.membershipId === current.id && !e.endedOn && !moving.has(e.id))
        .map((e) => shown(e.offering)),
      moves: planned.moves.map((m) => shown(m.enrollment.offering)),
      ends: planned.ends.map((e) => shown(e.offering)),
      continued: planned.creates.map((e) => shown(e.offering)),
      choices: state.links
        .filter((link) => !link.removedAt && !has.has(link.offering.id))
        .map((link) => ({ ...shown(link.offering), ended: semesterEnded(link.offering, today) })),
    },
  }
}

// ---- One subject ----

export type SubjectChoice = {
  offeringId: string
  classId: string
  subject: string
  semester: Semester
  year: string
  className: string
  studyYear: StudyYear
  /** The counted study year that the rules give. Null: admin must choose it (10.5) */
  rule: StudyYear | null
  /** Where the student completed the subject before */
  earlier: string[]
}

/** 8.2: each offering of the year, with each class that it serves. Only what the student does not have */
export async function getSingleSubjectPage(studentId: string, query: Record<string, unknown>) {
  const account = isId(studentId) ? await lists.findStudentAccount(db, studentId) : null
  if (!account) return null
  const s = (await loadStudents(db, [studentId])).get(studentId)!
  const today = hebronDay(new Date())
  const years = (await lists.findYears(db)).map((y) => ({ ...y, name: yearName(y) }))
  const chosen =
    years.find((y) => y.id === query.year) ?? years.find((y) => y.startDate <= today && today <= y.endDate) ?? years[0]

  const offerings = chosen ? await lists.findOfferingChoices(db, chosen.id) : []
  const classes = await loadClasses(db, [...new Set(offerings.flatMap((o) => o.classSubjects.map((l) => l.class.id)))])
  const subjectId = typeof query.subject === 'string' ? query.subject : ''
  // 9.5: only an active or completed subject of this student can be replaced
  const replaced = s.enrollments.find((e) => e.id === query.replace && !e.endedOn)

  const choices = offerings
    .filter((o) => !subjectId || o.subjectId === subjectId)
    .flatMap((o) =>
      o.classSubjects.flatMap(({ class: { id: classId } }): SubjectChoice[] => {
        const target = classes.get(classId)!
        // With a year chosen by admin the plan succeeds, unless the student cannot take this offering
        const plan = planSingle(s, target, { offeringId: o.id, countedStudyYear: target.studyYear }, today, replaced)
        if ('error' in plan) return []
        const { offering, membership } = plan
        const via = { classId, studyYear: target.studyYear, kind: membership?.kind ?? ('SUBJECT_ONLY' as const) }
        return [
          {
            offeringId: o.id,
            classId,
            subject: offering.subject,
            semester: offering.semester,
            year: chosen.name,
            className: target.name,
            studyYear: target.studyYear,
            rule: countedYear(s, offering, via, today, replaced?.id)?.year ?? null,
            earlier: [
              ...new Set(
                earlierEnrollments(s, offering, today).map(
                  (e) => s.memberships.find((m) => m.id === e.membershipId)!.class.name
                )
              ),
            ],
          },
        ]
      })
    )
    .sort((a, b) => a.subject.localeCompare(b.subject, 'ar') || a.semester.localeCompare(b.semester))

  return {
    student: { id: account.id, name: account.fullName },
    years: years.map(({ id, name }) => ({ id, name })),
    yearId: chosen?.id,
    replaced: replaced && { id: replaced.id, subject: replaced.offering.subject },
    choices,
  }
}

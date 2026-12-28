import type { RecitationResult, YearResult } from '@/generated/prisma/client'
import { compareArabic } from '@/lib/arabic'
import * as lists from '@/lib/db/queries/academic-lists'
import { loadClasses, loadStudents } from '@/lib/db/queries/academic-state'
import { db } from '@/lib/db'
import type { MessageKey } from '@/lib/i18n'
import { waitingReasons, type WaitingReason } from './access'
import { fromColumn, hebronDay, type Day } from './calendar'
import { changeInput, isId } from './input'
import { planMain, waitingStudyYear } from './main-membership'
import {
  canHaveResult, countedYear, earlierEnrollments, enrollmentStatus, hasOffering, isOpen, latestMain, leftOutSubjects,
  membershipStatus, openMain, semesterEnded, shownMembership, yearName, type EnrollmentStatus, type MembershipStatus,
} from './rules'
import { planSingle } from './single-subjects'
import type { ClassState, EnrollmentState, MembershipState, OfferingState, StudentState, StudyYear } from './state'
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
  classId = classId.toLowerCase() // The spelling of the database. An address in capital letters has the same ID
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
      .sort((a, b) => a.semester.localeCompare(b.semester) || compareArabic(a.subject, b.subject)),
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
  canHaveResult: canHaveResult(s, m, today),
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
  classId = classId.toLowerCase()
  const people = isId(classId) ? await lists.findClassPeople(db, classId, search) : []
  people.sort((a, b) => compareArabic(a.fullName, b.fullName) || a.id.localeCompare(b.id))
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
  /** The page shows the current ones. Without a current one it shows the latest, which admin may have to undo */
  open: boolean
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
  classId = classId.toLowerCase()
  const summary = await getClassSummary(classId)
  if (!summary) return null
  const today = hebronDay(new Date())
  const people = await lists.findClassPeople(db, classId, '')
  const states = await loadStudents(db, people.map((p) => p.id))
  people.sort((a, b) => compareArabic(a.fullName, b.fullName) || a.id.localeCompare(b.id))

  const all = people.flatMap((person) => {
    const student = states.get(person.id)!
    const current = shownMembership(student, classId)?.id
    return student.memberships
      .filter((m) => m.class.id === classId && !m.mistakeActionId)
      .filter((m) => m.result || (m.id === current && canHaveResult(student, m, today)))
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
  id = id.toLowerCase()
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
  const sorted = [...s.memberships].sort(newestFirst).map((m) => ({ m, controls: controlsOf(s, m, transfers, today) }))
  const current = sorted.some(({ controls }) => controls.status === 'CURRENT')
  const memberships = sorted.map(
    ({ m, controls }, i): RecordMembership => ({
      open: current ? controls.status === 'CURRENT' : i === 0,
      controls,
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
  studentId = studentId.toLowerCase()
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
  const date = changeInput.day.catch(today).parse(query.date)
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
  // Without chosen subjects, the plan starts only enrollments that continue an old one
  const linked = new Set(planned.creates.map((e) => e.from?.id))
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
      // 13.4: one enrollment ends and a linked one starts, but for admin it is one subject that goes on
      continues: planned.creates.map((e) => shown(e.offering)),
      ends: planned.ends.filter((e) => !linked.has(e.id)).map((e) => shown(e.offering)),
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
  /** Where the student completed the subject before (8.7) */
  earlier: ClassSummary[]
}

/** 8.2: each offering of the year, with each class that it serves. Only what the student does not have */
export async function getSingleSubjectPage(studentId: string, query: Record<string, unknown>) {
  studentId = studentId.toLowerCase()
  const account = isId(studentId) ? await lists.findStudentAccount(db, studentId) : null
  if (!account) return null
  const s = (await loadStudents(db, [studentId])).get(studentId)!
  const today = hebronDay(new Date())
  const years = (await lists.findYears(db)).map((y) => ({ ...y, name: yearName(y) }))
  const chosen =
    years.find((y) => y.id === query.year) ?? years.find((y) => y.startDate <= today && today <= y.endDate) ?? years[0]

  const offerings = chosen ? await lists.findOfferingChoices(db, chosen.id) : []
  const classes = await loadClasses(db, [...new Set(offerings.flatMap((o) => o.classSubjects.map((l) => l.class.id)))])
  const summaries = new Map((await lists.findAllClasses(db)).map((row) => [row.id, toClass(row)]))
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
                  (e) => s.memberships.find((m) => m.id === e.membershipId)!.class.id
                )
              ),
            ].map((id) => summaries.get(id)!),
          },
        ]
      })
    )
    .sort((a, b) => compareArabic(a.subject, b.subject) || a.semester.localeCompare(b.semester))

  return {
    student: { id: account.id, name: account.fullName },
    years: years.map(({ id, name }) => ({ id, name })),
    yearId: chosen?.id,
    replaced: replaced && { id: replaced.id, subject: replaced.offering.subject },
    choices,
  }
}

// ---- The waiting list and placement (15.1 to 15.14) ----

export type WaitingStudent = {
  /** The old main membership with the year result */
  membershipId: string
  studentId: string
  name: string
  active: boolean
  /** Only when another student has the same name */
  idLast4?: string
  oldClass: ClassSummary
  result: YearResult
  leftOut: { subject: string; studyYear: StudyYear }[]
  reasons: WaitingReason[]
}

/** The students of the list as it opens, without the deactivated ones (15.14). Only for pages of admin */
export const getWaitingCount = (): Promise<number> => lists.countWaiting(db, false)

export async function getWaitingPage(query: Record<string, unknown>) {
  const withInactive = query.inactive === '1'
  const found = await pageOf(pageNumber.parse(query.page), await lists.countWaiting(db, withInactive), (skip, take) =>
    lists.findWaiting(db, withInactive, { skip, take })
  )
  const states = await loadStudents(db, found.rows.map((row) => row.studentId))
  const nextClasses = await loadClasses(db, found.rows.flatMap((row) => row.nextClassId ?? []))
  const classes = (await lists.findAllClasses(db)).map(toClass)
  const shared = await lists.findSharedNames(db, [...states.values()].map((s) => s.name))

  const students = found.rows.flatMap((row): WaitingStudent[] => {
    const s = states.get(row.studentId)!
    const old = s.memberships.find((m) => m.id === row.membershipId)
    if (!old?.result) return [] // Changed while the page was read
    return [
      {
        membershipId: old.id,
        studentId: s.id,
        name: s.name,
        active: s.active,
        idLast4: shared.has(s.name) ? row.idLast4 : undefined,
        oldClass: classes.find((c) => c.id === old.class.id)!,
        result: old.result,
        leftOut: leftOutSubjects(s).map(({ subject, studyYear }) => ({ subject, studyYear })),
        reasons: waitingReasons(s, (row.nextClassId && nextClasses.get(row.nextClassId)) || null),
      },
    ]
  })
  return { students, classes, withInactive, page: found.page, pages: found.pages }
}

export type RepeatOption = { offeringId: string; classId: string; class: ClassSummary; semester: Semester; ended: boolean }

export type PlacementPlanData = {
  /** Subjects of the new class that the student never took */
  subjects: (PlanSubject & { ended: boolean })[]
  /** Subjects that the student took before, each with where it can be repeated in the year of the new class */
  taken: { subjectId: string; subject: string; classes: string[]; options: RepeatOption[] }[]
}

export async function getPlacementPage(studentId: string, query: Record<string, unknown>) {
  studentId = studentId.toLowerCase()
  const account = isId(studentId) ? await lists.findStudentAccount(db, studentId) : null
  if (!account) return null
  const s = (await loadStudents(db, [studentId])).get(studentId)!
  const student = { id: account.id, name: account.fullName, active: !account.deactivatedAt }
  const old = latestMain(s)
  const studyYear = old && waitingStudyYear(s, old)
  if (!old?.result || !studyYear) return { student, waiting: null }

  const rows = await lists.findAllClasses(db)
  const open = openMain(s)
  // 15.4, 15.5: the expected study year in a later academic year comes first
  const expected = new Set(
    rows
      .filter((c) => c.studyYear === studyYear && fromColumn(c.academicYear.startDate) > old.class.year.startDate)
      .map((c) => c.id)
  )
  const classes = rows
    .filter((c) => c.id !== old.class.id && c.id !== open?.class.id)
    .sort((a, b) => Number(expected.has(b.id)) - Number(expected.has(a.id)))
    .map(toClass)
  const next = rows.find((c) => c.id === old.class.id)!.nextClassId
  // Only a passed student has a class chosen at first, and only a next class that still fits
  const wanted = typeof query.class === 'string' ? query.class : old.result === 'PASSED' && next && expected.has(next) ? next : ''
  const classId = classes.find((c) => c.id === wanted)?.id ?? ''
  const waiting = {
    membershipId: old.id,
    result: old.result,
    oldClass: toClass(rows.find((c) => c.id === old.class.id)!),
    classes,
    classId,
    noFittingClass: expected.size === 0,
    plan: null as PlacementPlanData | null,
    error: null as MessageKey | null,
  }
  if (!classId) return { student, waiting }

  const today = hebronDay(new Date())
  const target = (await loadClasses(db, [classId])).get(classId)!
  const planned = planMain(s, target, [], today)
  if ('error' in planned) return { student, waiting: { ...waiting, error: planned.error } }

  const kept = s.enrollments.filter((e) => !e.endedOn && !planned.ends.includes(e))
  const has = new Set([...kept, ...planned.creates].map((e) => e.offering.id))
  const takenSubjects = new Map(kept.map((e) => [e.offering.subjectId, e.offering.subject]))
  const inTarget = target.links.filter((link) => !link.removedAt).map((link) => link.offering)
  const option = (offering: OfferingState, c: ClassState): RepeatOption => ({
    offeringId: offering.id,
    classId: c.id,
    class: toClass(rows.find((row) => row.id === c.id)!),
    semester: offering.semester,
    ended: semesterEnded(offering, today),
  })

  const others = (await lists.findOfferingChoices(db, target.year.id)).filter(
    (o) => takenSubjects.has(o.subjectId) && !has.has(o.id) && !inTarget.some((t) => t.id === o.id)
  )
  const otherClasses = await loadClasses(db, [...new Set(others.flatMap((o) => o.classSubjects.map((l) => l.class.id)))])

  const plan: PlacementPlanData = {
    subjects: inTarget
      .filter((o) => !has.has(o.id) && !takenSubjects.has(o.subjectId))
      .map((o) => ({ offeringId: o.id, subject: o.subject, semester: o.semester, ended: semesterEnded(o, today) }))
      .sort((a, b) => a.semester.localeCompare(b.semester) || compareArabic(a.subject, b.subject)),
    taken: [...takenSubjects]
      .map(([subjectId, subject]) => ({
        subjectId,
        subject,
        classes: [
          ...new Set(
            kept
              .filter((e) => e.offering.subjectId === subjectId)
              .map((e) => s.memberships.find((m) => m.id === e.membershipId)!.class.name)
          ),
        ],
        options: [
          // With the new class first
          ...inTarget.filter((o) => o.subjectId === subjectId && !has.has(o.id)).map((o) => option(o, target)),
          ...others
            .filter((o) => o.subjectId === subjectId)
            .flatMap((o) =>
              o.classSubjects.map(({ class: { id } }) => {
                const c = otherClasses.get(id)!
                return option(c.links.find((l) => l.offering.id === o.id)!.offering, c)
              })
            ),
        ].sort((a, b) => a.semester.localeCompare(b.semester)),
      }))
      .sort((a, b) => compareArabic(a.subject, b.subject)),
  }
  return { student, waiting: { ...waiting, plan } }
}

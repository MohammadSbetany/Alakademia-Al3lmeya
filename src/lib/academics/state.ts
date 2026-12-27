import type {
  CountedYearSource,
  EndKind,
  MembershipKind,
  Role,
  Semester,
  YearResult,
} from '@/generated/prisma/client'
import type { Day } from './calendar'

// What the rules need to know about students and classes. The loaders are in lib/db/queries/academic-state.ts.
// It never goes to a client component, or to a page of a teacher or student.

export type StudyYear = 1 | 2 | 3 | 4

export type YearState = { id: string; startDate: Day; semesterEnd: Record<Semester, Day> }

export type YearDates = {
  startDate: Day
  endDate: Day
  semester1Start: Day
  semester1End: Day
  semester2Start: Day
  semester2End: Day
}

export type OfferingState = {
  id: string
  subjectId: string
  subject: string
  semester: Semester
  year: YearState
}

/** A subject of a class. A subject that was removed and added again has two links */
export type ClassLink = { offering: OfferingState; addedAt: Date; removedAt: Date | null }

export type ClassState = {
  id: string
  name: string
  studyYear: StudyYear
  year: YearState
  links: ClassLink[]
}

export type MembershipState = {
  id: string
  kind: MembershipKind
  class: ClassState
  startedOn: Day
  openedAt: Date
  createdAt: Date
  endedOn: Day | null
  endKind: EndKind | null
  endActionId: string | null
  result: YearResult | null
  resultAt: Date | null
  mistakeActionId: string | null
}

export type EnrollmentState = {
  id: string
  membershipId: string
  offering: OfferingState
  countedStudyYear: StudyYear
  countedYearSource: CountedYearSource
  startedOn: Day
  startActionId: string
  /** The enrollment in the old class, if a transfer started this one (13.4) */
  transferredFromId: string | null
  /** The day that admin chose. `endedAt` is the moment when it was recorded */
  endedOn: Day | null
  endedAt: Date | null
  endActionId: string | null
}

/** The enrollment was with this earlier membership before it moved */
export type MoveState = { enrollmentId: string; fromMembershipId: string }

export type StudentState = {
  id: string
  name: string
  /** Also loaded for accounts that are no student, so an operation can refuse them */
  role: Role
  active: boolean
  year3Passed: boolean
  memberships: MembershipState[]
  enrollments: EnrollmentState[]
}

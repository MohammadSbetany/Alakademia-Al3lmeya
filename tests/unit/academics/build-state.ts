import type { Semester } from '@/generated/prisma/client'
import type {
  ClassLink,
  ClassState,
  EnrollmentState,
  MembershipState,
  OfferingState,
  StudentState,
  StudyYear,
  YearState,
} from '@/lib/academics/state'

// Builds the state of a student for tests of the pure rules, without a database

let count = 0
const nextId = (name: string) => `${name}-${++count}`

/** September 1 to June 30. Semester 1 ends on January 15 */
export const buildYear = (start: number): YearState => ({
  id: `year-${start}`,
  startDate: `${start}-09-01`,
  semesterEnd: { FIRST: `${start + 1}-01-15`, SECOND: `${start + 1}-06-30` },
})

/** `key` is a subject with its semester, for example 'fiqh@1' */
export function buildOffering(key: string, year: YearState): OfferingState {
  const [subject, number] = key.split('@')
  const semester: Semester = number === '1' ? 'FIRST' : 'SECOND'
  return { id: nextId(key), subjectId: `subject-${subject}`, subject, semester, year }
}

export const buildLink = (offering: OfferingState, data: Partial<ClassLink> = {}): ClassLink => ({
  offering,
  addedAt: new Date('2030-08-01T09:00:00Z'),
  removedAt: null,
  ...data,
})

/** `o` has the offerings by the same names as in `keys` */
export function buildClass(studyYear: StudyYear, year: YearState, keys: string[] = []) {
  const id = nextId('class')
  const o = Object.fromEntries(keys.map((key) => [key, buildOffering(key, year)]))
  const links = Object.values(o).map((offering) => buildLink(offering))
  const state: ClassState = { id, name: id, studyYear, year, links }
  return { ...state, o }
}

export const buildMembership = (c: ClassState, data: Partial<MembershipState> = {}): MembershipState => ({
  id: nextId('membership'),
  kind: 'MAIN',
  class: c,
  startedOn: c.year.startDate,
  openedAt: new Date(`${c.year.startDate}T09:00:00Z`),
  createdAt: new Date(`${c.year.startDate}T09:00:00Z`),
  endedOn: null,
  endKind: null,
  endActionId: null,
  result: null,
  resultAt: null,
  mistakeActionId: null,
  ...data,
})

export const buildEnrollment = (
  membership: MembershipState,
  offering: OfferingState,
  data: Partial<EnrollmentState> = {}
): EnrollmentState => ({
  id: nextId('enrollment'),
  membershipId: membership.id,
  offering,
  countedStudyYear: membership.class.studyYear,
  countedYearSource: 'CLASS',
  startedOn: membership.startedOn,
  startActionId: 'start',
  transferredFromId: null,
  endedOn: null,
  endedAt: null,
  endActionId: null,
  ...data,
})

export const buildStudent = (
  memberships: MembershipState[] = [],
  enrollments: EnrollmentState[] = [],
  data: Partial<StudentState> = {}
): StudentState => ({
  id: 'student',
  name: 'Ali',
  role: 'STUDENT',
  active: true,
  year3Passed: false,
  memberships,
  enrollments,
  ...data,
})

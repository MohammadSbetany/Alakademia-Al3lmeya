import type { ClassState, EnrollmentState, MembershipState, StudentState } from '@/lib/academics/state'
import type { EnrollmentFact } from '@/lib/grades/subject'
import { buildEnrollment, buildMembership, buildStudent } from '../academics/build-state'
import { buildFact } from './build-facts'

// A student with grades, for tests of the averages and the year situation

/** A number: the final grade. null: complete, but not released. undefined: nothing yet */
type Grade = number | null | undefined
type Taken = Partial<EnrollmentState> & { mistake?: boolean; createdAt?: Date }

export function newStudent() {
  const memberships: MembershipState[] = []
  const enrollments: EnrollmentState[] = []
  const facts: EnrollmentFact[] = []
  return {
    facts,
    join(c: ClassState, data: Partial<MembershipState> = {}): MembershipState {
      const m = buildMembership(c, data)
      memberships.push(m)
      return m
    },
    /** `key` is a subject of the class, for example 'fiqh@1' */
    take(m: MembershipState, key: string, grade: Grade, { mistake = false, createdAt, ...data }: Taken = {}): EnrollmentFact {
      const [subject, number] = key.split('@')
      const offering = m.class.links.find((l) => l.offering.subject === subject && l.offering.semester === (number === '1' ? 'FIRST' : 'SECOND'))!.offering
      const e = buildEnrollment(m, offering, data)
      enrollments.push(e)
      const points = String(grade ?? 90)
      const fact = buildFact({
        id: e.id, membershipId: m.id, offering: offering.id, subject: offering.subjectId, semester: offering.semester,
        yearId: offering.year.id, yearStart: offering.year.startDate, endedOn: e.endedOn, mistake, createdAt,
        share: '0', exams: [{ share: '100', result: grade === undefined ? undefined : [points, '100'], used: [points, '100'] }],
        released: typeof grade === 'number',
      })
      facts.push(fact)
      return fact
    },
    state: (data: Partial<StudentState> = {}): StudentState => buildStudent(memberships, enrollments, data),
  }
}
export type TestStudent = ReturnType<typeof newStudent>

const RESULT_DAY = new Date('2031-07-01T09:00:00Z')
export const PASSED = { result: 'PASSED', resultAt: RESULT_DAY } as const
export const STAYED = { result: 'STAYED', resultAt: RESULT_DAY } as const

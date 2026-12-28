import type { Prisma } from '@/generated/prisma/client'
import type { Semester } from '@/generated/prisma/enums'
import { compareArabic } from '@/lib/arabic'
import { fromColumn, hebronDay } from '@/lib/academics/calendar'
import { yearName } from '@/lib/academics/rules'
import { studentPage, studentSubject, withRecitations, type MyGrades, type StudentPage, type StudentSubject } from '@/lib/grades/student-view'
import { loadMoves, loadStudents } from './academic-state'
import { loadStudentFacts } from './grade-facts'
import { findOwnRecitations } from './semester-recitations'

// What the two grade pages of a student get. `studentId` is always the user of the session (14.7).
// Only these functions connect the facts with a student, and only student-view.ts decides what is in the answer

type Tx = Prisma.TransactionClient

/** The grades of the page "my grades" of the student (12.1 to 12.5) */
export async function gradesOfStudent(tx: Tx, studentId: string, now: Date): Promise<StudentPage> {
  const student = (await loadStudents(tx, [studentId])).get(studentId)
  if (!student) return { overall: null, finishedYears: [], years: [] }
  return studentPage(student, await loadStudentFacts(tx, [studentId], now), hebronDay(now))
}

/** The whole page: the grades with the own semester recitations (11.10) */
export async function myGrades(tx: Tx, studentId: string, now: Date): Promise<MyGrades> {
  const page = await gradesOfStudent(tx, studentId, now)
  const student = (await loadStudents(tx, [studentId])).get(studentId)
  if (!student) return { ...page, years: [] }
  const recitations = (await findOwnRecitations(tx, studentId)).map(({ hizbNumbers, academicYear, ...rest }) => ({
    ...rest, numbers: hizbNumbers,
    year: yearName({ startDate: fromColumn(academicYear.startDate), endDate: fromColumn(academicYear.endDate) }),
  }))
  return withRecitations(page, student, recitations)
}

export type ClassSubjectGrade = { subject: string; semester: Semester; view: StudentSubject }

/**
 * 12.6: what the student got in this class, also when a repeat replaced it, by the name of the subject. A subject that the
 * student took there twice has two entries, the newer one first. A class of others, and one that was a mistake, has none
 */
export async function gradesInClass(tx: Tx, studentId: string, classId: string, now: Date): Promise<ClassSubjectGrade[]> {
  const student = (await loadStudents(tx, [studentId])).get(studentId)
  const here = student?.memberships.filter((m) => m.class.id === classId && !m.mistakeActionId).map((m) => m.id) ?? []
  if (here.length === 0) return []
  const facts = await loadStudentFacts(tx, [studentId], now)
  // An offering of both classes keeps its enrollment in a transfer, so only the move knows the old class (8.6)
  const moved = new Set((await loadMoves(tx, [studentId])).filter((m) => here.includes(m.fromMembershipId)).map((m) => m.enrollmentId))
  const found = facts.toReversed().flatMap((e): ClassSubjectGrade[] => {
    const { subject, semester } = e.offering
    if (here.includes(e.membershipId)) {
      const view = studentSubject(e)
      return view ? [{ subject, semester, view }] : []
    }
    if (!moved.has(e.id)) return []
    // The later class was a mistake, so the student must not hear of it (AS 12.10). The time in this class counts, as after
    // a transfer to another offering: the mark has ended the enrollment
    const view: StudentSubject | null = e.mistake ? studentSubject({ ...e, mistake: false }) : { state: 'MOVED' }
    return view ? [{ subject, semester, view }] : []
  })
  const has = (subject: string) => found.some((x) => x.subject === subject && x.view.state !== 'MOVED')
  return found
    .filter((x, i) => x.view.state !== 'MOVED' || (!has(x.subject) && found.findIndex((y) => y.subject === x.subject) === i))
    .sort((a, b) => compareArabic(a.subject, b.subject))
}

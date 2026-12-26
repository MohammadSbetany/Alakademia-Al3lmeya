import type { ChangeContext, Outcome } from './change'
import type { Day } from './calendar'

type Semester = 'FIRST' | 'SECOND'
type StudyYear = 1 | 2 | 3 | 4
type Confirmed = { confirmed: string[] } // Fingerprints of the warnings that admin saw; [] on the first try
type Op<I, T = null> = (ctx: ChangeContext, input: I) => Promise<Outcome<T>>
type Refused = { studentId: string; name: string; error: string }
type YearDates = {
  startDate: Day; endDate: Day; semester1Start: Day; semester1End: Day; semester2Start: Day; semester2End: Day
}
type NewClassSubject = { semester: Semester; subjectId: string; offeringId: string | null } // null: new offering
type Single = { classId: string; offeringId: string; countedStudyYear?: StudyYear }

// Requirement 2
export const createAcademicYear: Op<YearDates, { id: string }>
export const updateAcademicYear: Op<YearDates & { id: string } & Confirmed> // W7
// Requirement 3
export const createSubject: Op<{ name: string }, { id: string }>
export const updateSubject: Op<{ id: string; name?: string; stopped?: boolean }>
// Requirements 4 and 5
export const createClass: Op<
  { name: string; academicYearId: string; studyYear: StudyYear; subjects: NewClassSubject[] } & Confirmed, // W2 W3 W4
  { id: string }>
export const updateClass: Op<
  { id: string; name: string; academicYearId: string; studyYear: StudyYear } & Confirmed> // W6, W1 W8 per student
export const setNextClass: Op<{ id: string; nextClassId: string | null }>
export const addClassSubject: Op<
  { classId: string; studentIds: string[] } & NewClassSubject & Confirmed, { refused: Refused[] }> // W2 W3 W4, W1 W8 W9
export const removeClassSubject: Op<{ classSubjectId: string } & Confirmed> // W4 W5
// Requirement 6
export const assignTeacher: Op<{ offeringId: string; teacherId: string; startedOn: Day } & Confirmed, { id: string }> // W9
export const endAssignment: Op<{ assignmentId: string }>
// Requirements 7, 13 and 15: one planner, planMain()
export const addStudents: Op<
  { classId: string; studentIds: string[]; offeringIds: string[]; startedOn: Day } & Confirmed, // W1 W4 W8 to W12
  { added: string[]; refused: Refused[] }>
export const transferStudent: Op<
  { membershipId: string; classId: string; offeringIds: string[]; date: Day } & Confirmed, // W1 W4 W8 W9 W11 W12
  { membershipId: string }>
export const placeStudent: Op<
  { membershipId: string; classId: string; offeringIds: string[]; singles: Single[] } & Confirmed, // and W10 W15 W18
  { membershipId: string }>
export const placeStudents: Op<{ membershipIds: string[]; classId: string } & Confirmed, { refused: Refused[] }>
// Requirements 8 to 10
export const enrollInSubject: Op<{ studentId: string } & Single & Confirmed, { enrollmentId: string }> // W1 W4 W8 W9 W18
export const replaceSubject: Op<
  { enrollmentId: string; reason: string } & Single & Confirmed, { enrollmentId: string }>
export const changeCountedYear: Op<{ enrollmentId: string; countedStudyYear: StudyYear } & Confirmed> // W18
// Requirements 11 and 12
type Ending = { kind: 'LEFT' | 'REMOVED'; reason: string; endedOn: Day }
export const endMembership: Op<{ membershipId: string } & Ending>
export const endEnrollment: Op<{ enrollmentId: string } & Ending & Confirmed> // W4
export const undoMembership: Op<{ membershipId: string } & Confirmed, { gone: string[] }> // W1 W8 to W11
export const undoEnrollment: Op<{ enrollmentId: string } & Confirmed> // W1 W8 W9
export const markAddedByMistake: Op<{ membershipId: string } & Confirmed> // W16
// Requirement 14
export const recordYearResult: Op<{ membershipIds: string[]; result: 'PASSED' | 'STAYED' } & Confirmed> // W13 W14 W17
export const withdrawYearResult: Op<{ membershipId: string } & Confirmed> // W9 W10 W11
// Requirement 16
type Recitation = { result: 'PASSED' | 'NOT_PASSED'; recitedOn: Day }
export const recordRecitation: Op<{ id: string; studentId: string } & Recitation> // id from the form (20.9)
export const changeRecitation: Op<{ id: string } & Recitation>
export const cancelRecitation: Op<{ id: string }>

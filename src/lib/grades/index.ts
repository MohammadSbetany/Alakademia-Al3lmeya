// Only pure functions, so browser code may import them. The operations are imported from their own files.
// Pages of students use only './student-view': the facts and grades in here also hold what a student may not see (14.5)
export {
  studentGrades, type SemesterGrade, type StudentGrades, type SubjectRow, type YearGrade,
} from './averages'
export { exactText, gradeText, hundredths, readNumber } from './display'
export { compare, decimal, equal, keyOf, sum, whole, ZERO, type Fraction } from './fraction'
export {
  failedSubjects, mainSituation, resultByHandWarnings, subjectOnlyChanges, subjectOnlyResult, subjectsToRepeat, type Failed, type MainSituation, type SubjectOnlyChange,
} from './situation'
export {
  ACTIVITIES, gradeInUse, isReady, partsOf, pendingResults, resultNow, samePoints, subjectGrade,
  type Decision, type EnrollmentFact, type Entered, type ExamFact, type GradedPart, type OfferingFact, type Part, type PartGrade,
  type PendingResult, type ResultFact, type Source, type SubjectGrade,
} from './subject'

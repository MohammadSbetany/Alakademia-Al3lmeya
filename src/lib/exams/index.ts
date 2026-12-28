// Browser code imports only types from here, because the rest needs the database.
// Student pages import './rules' and './request-makeup' directly: operations here read the correct answers
export { attemptListPath, getAttemptList, getIntroAnswerPage, getRecordAttempts, getStudentExamAttempts } from './attempt-views'
export { addNewQuestion, correctQuestion, refreshQuestion } from './corrections'
export { currentSemester, examsPath, readExamsView, type ExamFilter, type ExamsView } from './filter'
export { examInput, halfMoment, missingMoment, toPeriod, toSettings } from './input'
export { saveIntro, type IntroInput } from './intro'
export type { IntroAnswer, IntroContent } from './intro-rules'
export { changeMakeup, giveMakeups, rejectRequest, withdrawMakeup } from './makeups'
export { cancelExam, createExam, publishExam, restoreExam, unpublishExam, updateExam } from './operations'
export { addQuestions, copyQuestions, MAX_QUESTIONS, moveQuestion, removeQuestion, setPoints } from './questions'
export {
  examState, requestDeadline, validShare,
  type ExamFacts, type ExamState, type Missing, type Settings,
} from './rules'
export { getAddPage, getExamList, getExamPage, getFollowUpCount, getOfferingExams, getMakeupRequests, getPreview, getRequestCount, getTeacherWork, pickRandomQuestions } from './views'
export type { ExamDetails, ExamPage, ExamPageQuestion, ExamRow, MakeupRequestRow, MakeupStudent, TeacherWork } from '@/lib/db/queries/exam-pages'

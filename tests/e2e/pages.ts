import { ADMIN, messages, STUDENT, TEACHER, type Account } from './accounts'

/**
 * Every page of the site, for the permission and the accessibility tests.
 * A new page.tsx needs a row here, or permissions.spec.ts fails. A route.ts too, here or in CHANGE_ROUTES.
 */
export type PageRow = {
  /** The folder of its page.tsx in src/app, '' for the start page */
  folder: string
  /** `public`: no login needed. `any`: every role. Otherwise only this role, or these roles. */
  allow: 'public' | 'any' | 'ADMIN' | 'TEACHER' | 'STUDENT' | ('TEACHER' | 'STUDENT')[]
  /** The address, when it is not '/' and the folder. Needed for a folder like [id]. */
  path?: (ids: Ids) => string
  /** The <h1> of the page. Not for a page that only sends the user to another one. */
  heading?: string | ((ids: Ids) => string)
  /** Where others end up, when it is not the login or /403 */
  ends?: (ids: Ids) => Partial<Record<Who, string>>
}

/** Real records, for the addresses with an ID in them */
export type Ids = {
  account: string
  year: string
  klass: string
  offering: string
  student: string
  /** Of `student` in `offering` */
  enrollment: string
  className: string
  subjectName: string
  studentName: string
  /** The bank of `subjectName`, with one question, and a lecture of `offering` */
  subject: string
  question: string
  questionText: string
  /** A preview of a Word file for the bank of `subject`, of ADMIN */
  preview: string
  foreignLecture: string
  /** A released midterm of `offering`. `studentName` has full marks */
  readyExam: string
  /** A class that the teacher of USERS teaches and the student of USERS is in */
  own: {
    klass: string
    offering: string
    student: string
    className: string
    subjectName: string
    subject: string
    question: string
    questionText: string
    /** All day today */
    lecture: string
    earlierLecture: string
    /** The student takes it now, for an hour */
    runningExam: string
    /** A published demo exam of `offering` with `question` */
    exam: string
    examName: string
    /** The student's practice subject, with an unfinished practice exam and a submitted one */
    practiceSubject: string
    practice: string
    practiceDone: string
  }
  edition: string
  file: string
}

export type Who = 'visitor' | 'ADMIN' | 'TEACHER' | 'STUDENT'

export const USERS: Record<Exclude<Who, 'visitor'>, Account> = { ADMIN, TEACHER, STUDENT }

const welcome = (user: Account) => `${messages.dashboard.welcome} ${user.fullName}`

export const PAGES: PageRow[] = [
  { folder: '', allow: 'any' },
  { folder: 'login', allow: 'public', heading: messages.login.title },
  { folder: '403', allow: 'any', heading: messages.forbidden.title },
  { folder: 'admin/dashboard', allow: 'ADMIN', heading: welcome(ADMIN) },
  { folder: 'admin/accounts', allow: 'ADMIN', heading: messages.accounts.title },
  { folder: 'admin/accounts/create', allow: 'ADMIN', heading: messages.accounts.create.title },
  { folder: 'admin/accounts/create-many', allow: 'ADMIN', heading: messages.accounts.many.title },
  {
    folder: 'admin/accounts/[id]/edit',
    allow: 'ADMIN',
    path: ({ account }) => `/admin/accounts/${account}/edit`,
    heading: messages.accounts.edit.title,
  },
  { folder: 'admin/academic-years', allow: 'ADMIN', heading: messages.academics.new.academicYears },
  {
    folder: 'admin/academic-years/[id]',
    allow: 'ADMIN',
    path: ({ year }) => `/admin/academic-years/${year}`,
    heading: messages.academics.pages.year,
  },
  { folder: 'admin/subjects', allow: 'ADMIN', heading: messages.academics.new.subjects },
  { folder: 'admin/books', allow: 'ADMIN', heading: messages.books.title },
  {
    folder: 'admin/books/[subjectId]',
    allow: 'ADMIN',
    path: ({ subject }) => `/admin/books/${subject}`,
    heading: ({ subjectName }) => subjectName,
  },
  { folder: 'admin/question-bank', allow: 'ADMIN', heading: messages.questionBank.title },
  {
    folder: 'admin/question-bank/[subjectId]',
    allow: 'ADMIN',
    path: ({ subject }) => `/admin/question-bank/${subject}`,
    heading: messages.questionBank.title,
  },
  {
    folder: 'admin/question-bank/[subjectId]/questions/[id]',
    allow: 'ADMIN',
    path: ({ subject, question }) => `/admin/question-bank/${subject}/questions/${question}`,
    heading: messages.questionBankNew.question,
  },
  { folder: 'admin/exams', allow: 'ADMIN', heading: messages.exams.title },
  {
    folder: 'admin/exams/[id]',
    allow: 'ADMIN',
    path: ({ own }) => `/admin/exams/${own.exam}`,
    heading: ({ own }) => `${messages.exams.type.DEMO}: ${own.examName}`,
  },
  {
    folder: 'admin/exams/[id]/questions/add',
    allow: 'ADMIN',
    path: ({ own }) => `/admin/exams/${own.exam}/questions/add`,
    heading: messages.examsNew.addQuestions,
  },
  {
    folder: 'admin/exams/[id]/preview',
    allow: 'ADMIN',
    path: ({ own }) => `/admin/exams/${own.exam}/preview`,
    heading: messages.exams.action.preview,
  },
  {
    folder: 'admin/question-bank/[subjectId]/import',
    allow: 'ADMIN',
    path: ({ subject }) => `/admin/question-bank/${subject}/import`,
    heading: messages.questionImport.action.open,
  },
  {
    folder: 'admin/question-bank/[subjectId]/import/[previewId]',
    allow: 'ADMIN',
    path: ({ subject, preview }) => `/admin/question-bank/${subject}/import/${preview}`,
    heading: messages.questionImportNew.preview,
  },
  {
    folder: 'admin/question-bank/[subjectId]/imports',
    allow: 'ADMIN',
    path: ({ subject }) => `/admin/question-bank/${subject}/imports`,
    heading: messages.examsNew.imports.title,
  },
  { folder: 'admin/makeup-requests', allow: 'ADMIN', heading: messages.makeups.requestsTitle },
  {
    folder: 'admin/exams/[id]/students/[studentId]',
    allow: 'ADMIN',
    path: ({ own }) => `/admin/exams/${own.runningExam}/students/${own.student}`,
    heading: STUDENT.fullName,
  },
  {
    folder: 'admin/exams/[id]/intro-answers',
    allow: 'ADMIN',
    path: ({ own }) => `/admin/exams/${own.runningExam}/intro-answers`,
    heading: messages.examTakingNew.introAnswers,
  },
  { folder: 'admin/ready-results', allow: 'ADMIN', heading: messages.readyResults.title },
  {
    folder: 'admin/ready-results/[examId]',
    allow: 'ADMIN',
    path: ({ readyExam }) => `/admin/ready-results/${readyExam}`,
    heading: ({ subjectName }) => subjectName,
  },
  { folder: 'admin/classes', allow: 'ADMIN', heading: messages.academics.new.classes },
  { folder: 'admin/classes/create', allow: 'ADMIN', heading: messages.academics.pages.createClass },
  {
    folder: 'admin/classes/[id]',
    allow: 'ADMIN',
    path: ({ klass }) => `/admin/classes/${klass}`,
    heading: ({ className }) => className,
  },
  {
    folder: 'admin/classes/[id]/edit',
    allow: 'ADMIN',
    path: ({ klass }) => `/admin/classes/${klass}/edit`,
    heading: messages.academics.pages.editClass,
  },
  {
    folder: 'admin/classes/[id]/subjects/add',
    allow: 'ADMIN',
    path: ({ klass }) => `/admin/classes/${klass}/subjects/add`,
    heading: messages.academics.new.addSubject,
  },
  {
    folder: 'admin/offerings/[id]',
    allow: 'ADMIN',
    path: ({ offering }) => `/admin/offerings/${offering}`,
    heading: ({ subjectName }) => subjectName,
  },
  {
    folder: 'admin/classes/[id]/students/add',
    allow: 'ADMIN',
    path: ({ klass }) => `/admin/classes/${klass}/students/add`,
    heading: messages.academics.new.addStudents,
  },
  {
    folder: 'admin/classes/[id]/results',
    allow: 'ADMIN',
    path: ({ klass }) => `/admin/classes/${klass}/results`,
    heading: messages.academics.new.recordResult,
  },
  {
    folder: 'admin/students/[id]',
    allow: 'ADMIN',
    path: ({ student }) => `/admin/students/${student}`,
    heading: ({ studentName }) => studentName,
  },
  {
    folder: 'admin/students/[id]/attendance',
    allow: 'ADMIN',
    path: ({ own }) => `/admin/students/${own.student}/attendance`,
    heading: STUDENT.fullName,
  },
  {
    folder: 'admin/students/[id]/transfer',
    allow: 'ADMIN',
    path: ({ student }) => `/admin/students/${student}/transfer`,
    heading: messages.academics.new.transfer,
  },
  {
    folder: 'admin/students/[id]/place',
    allow: 'ADMIN',
    path: ({ student }) => `/admin/students/${student}/place`,
    heading: messages.academics.new.place,
  },
  { folder: 'admin/waiting', allow: 'ADMIN', heading: messages.academics.page.waiting },
  {
    folder: 'admin/students/[id]/subjects/add',
    allow: 'ADMIN',
    path: ({ student }) => `/admin/students/${student}/subjects/add`,
    heading: messages.academics.new.addSubject,
  },
  { folder: 'admin/lectures', allow: 'ADMIN', heading: messages.lectures.page.lectures },
  { folder: 'admin/lectures/missing', allow: 'ADMIN', heading: messages.lectures.page.missing },
  {
    folder: 'admin/lectures/[id]',
    allow: 'ADMIN',
    path: ({ own }) => `/admin/lectures/${own.earlierLecture}`,
    heading: ({ own }) => own.subjectName,
  },
  {
    folder: 'admin/lectures/[id]/edit',
    allow: 'ADMIN',
    path: ({ own }) => `/admin/lectures/${own.lecture}/edit`,
    heading: messages.lectures.new.edit,
  },
  { folder: 'admin/recitations', allow: 'ADMIN', heading: messages.semesterRecitation.title },
  { folder: 'admin/grades/results', allow: 'ADMIN', heading: messages.grades.pendingTitle },
  { folder: 'admin/grades/decisions', allow: 'ADMIN', heading: messages.grades.decisionsTitle },
  { folder: 'admin/grades/release', allow: 'ADMIN', heading: messages.grades.release },
  { folder: 'admin/grades/release/last', allow: 'ADMIN', heading: messages.grades.lastRelease },
  {
    folder: 'admin/offerings/[id]/activities',
    allow: 'ADMIN',
    path: ({ offering }) => `/admin/offerings/${offering}/activities`,
    heading: messages.grades.activitiesTitle,
  },
  {
    folder: 'admin/offerings/[id]/percentages',
    allow: 'ADMIN',
    path: ({ offering }) => `/admin/offerings/${offering}/percentages`,
    heading: messages.grades.percentages,
  },
  {
    folder: 'admin/grades/enrollments/[id]',
    allow: 'ADMIN',
    path: ({ enrollment }) => `/admin/grades/enrollments/${enrollment}`,
    heading: ({ studentName }) => studentName,
  },
  {
    folder: 'admin/offerings/[id]/lectures/add',
    allow: 'ADMIN',
    path: ({ offering }) => `/admin/offerings/${offering}/lectures/add`,
    heading: messages.lectures.action.add,
  },
  {
    folder: 'admin/offerings/[id]/lectures/weekly',
    allow: 'ADMIN',
    // With a weekly time, so the preview with its boxes is checked too
    path: ({ offering }) => `/admin/offerings/${offering}/lectures/weekly?t=0-1000-1100`,
    heading: messages.lectures.action.addWeekly,
  },
  {
    folder: 'admin/offerings/[id]/sheet',
    allow: 'ADMIN',
    path: ({ offering }) => `/admin/offerings/${offering}/sheet`,
    heading: messages.lectures.sheet.title,
  },
  // Admin reads every book. The teacher and the student of these tests have none
  { folder: 'books/[editionId]', allow: 'ADMIN', path: ({ edition }) => `/books/${edition}` },
  { folder: 'admin/books/files/[fileId]', allow: 'ADMIN', path: ({ file }) => `/admin/books/files/${file}` },
  { folder: 'books/problem', allow: 'any', heading: messages.books.openFailed },
  { folder: 'books', allow: ['TEACHER', 'STUDENT'], heading: messages.books.myBooks },
  { folder: 'teacher/dashboard', allow: 'TEACHER', heading: welcome(TEACHER) },
  { folder: 'teacher/question-bank', allow: 'TEACHER', heading: messages.questionBank.title },
  {
    folder: 'teacher/question-bank/[subjectId]',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/question-bank/${own.subject}`,
    heading: messages.questionBank.title,
  },
  {
    folder: 'teacher/question-bank/[subjectId]/questions/[id]',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/question-bank/${own.subject}/questions/${own.question}`,
    heading: messages.questionBankNew.question,
  },
  { folder: 'teacher/exams', allow: 'TEACHER', heading: messages.exams.title },
  {
    folder: 'teacher/exams/[id]',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/exams/${own.exam}`,
    heading: ({ own }) => `${messages.exams.type.DEMO}: ${own.examName}`,
  },
  {
    folder: 'teacher/exams/[id]/questions/add',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/exams/${own.exam}/questions/add`,
    heading: messages.examsNew.addQuestions,
  },
  {
    folder: 'teacher/exams/[id]/preview',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/exams/${own.exam}/preview`,
    heading: messages.exams.action.preview,
  },
  {
    folder: 'teacher/exams/[id]/students/[studentId]',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/exams/${own.runningExam}/students/${own.student}`,
    heading: STUDENT.fullName,
  },
  { folder: 'teacher/lectures', allow: 'TEACHER', heading: messages.lectures.page.mine },
  {
    folder: 'teacher/lectures/[id]',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/lectures/${own.lecture}`,
    heading: ({ own }) => own.subjectName,
  },
  { folder: 'student/lectures', allow: 'STUDENT', heading: messages.lectures.page.mine },
  { folder: 'student/attendance', allow: 'STUDENT', heading: messages.lectures.page.attendance },
  { folder: 'student/exams', allow: 'STUDENT', heading: messages.examTaking.listTitle },
  { folder: 'student/dashboard', allow: 'STUDENT', heading: welcome(STUDENT) },
  {
    folder: 'exams/[id]',
    allow: 'STUDENT',
    path: ({ own }) => `/exams/${own.runningExam}`,
    heading: ({ own }) => own.subjectName,
    // Staff see the exam in their own area
    ends: ({ own }) => ({
      visitor: `/login?exam=${own.runningExam}`, ADMIN: `/admin/exams/${own.runningExam}`, TEACHER: `/teacher/exams/${own.runningExam}`,
    }),
  },
  {
    folder: 'exams/[id]/attempt',
    allow: 'STUDENT',
    path: ({ own }) => `/exams/${own.runningExam}/attempt`,
    heading: ({ own }) => own.subjectName,
    ends: ({ own }) => ({ visitor: `/login?exam=${own.runningExam}` }),
  },
  { folder: 'student/practice', allow: 'STUDENT', heading: messages.practice.title },
  {
    folder: 'student/practice/[id]',
    allow: 'STUDENT',
    path: ({ own }) => `/student/practice/${own.practice}`,
    heading: ({ own }) => own.practiceSubject,
  },
  {
    folder: 'student/practice/[id]/result',
    allow: 'STUDENT',
    path: ({ own }) => `/student/practice/${own.practiceDone}/result`,
    heading: ({ own }) => own.practiceSubject,
  },
  { folder: 'admin/question-reports', allow: 'ADMIN', heading: messages.questionReports.title },
  { folder: 'admin/continued-warnings', allow: 'ADMIN', heading: messages.continuedWarnings.title },
  { folder: 'admin/site-status', allow: 'ADMIN', heading: messages.siteStatus.title },
  { folder: 'student/classes', allow: 'STUDENT', heading: messages.academics.page.myClasses },
  {
    folder: 'student/classes/[id]',
    allow: 'STUDENT',
    path: ({ own }) => `/student/classes/${own.klass}`,
    heading: ({ own }) => own.className,
  },
  { folder: 'student/subjects', allow: 'STUDENT', heading: messages.academics.page.mySubjects },
  { folder: 'student/grades', allow: 'STUDENT', heading: messages.grades.title },
  { folder: 'teacher/offerings', allow: 'TEACHER', heading: messages.academics.page.myOfferings },
  {
    folder: 'teacher/offerings/[id]',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/offerings/${own.offering}`,
    heading: ({ own }) => own.subjectName,
  },
  {
    folder: 'teacher/offerings/[id]/activities',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/offerings/${own.offering}/activities`,
    heading: messages.grades.activitiesTitle,
  },
  {
    folder: 'teacher/offerings/[id]/sheet',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/offerings/${own.offering}/sheet?kind=signatures`,
    heading: messages.lectures.sheet.title,
  },
  {
    folder: 'teacher/offerings/[id]/recitations',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/offerings/${own.offering}/recitations`,
    heading: messages.semesterRecitation.title,
  },
  {
    folder: 'teacher/offerings/[id]/students/[studentId]/recitation',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/offerings/${own.offering}/students/${own.student}/recitation`,
    heading: STUDENT.fullName,
  },
  {
    folder: 'teacher/offerings/[id]/students/[studentId]/attendance',
    allow: 'TEACHER',
    path: ({ own }) => `/teacher/offerings/${own.offering}/students/${own.student}/attendance`,
    heading: STUDENT.fullName,
  },
]

export const pathOf = (row: PageRow, ids: Ids) => row.path?.(ids) ?? `/${row.folder}`

/** The folders of route handlers that only change data. There is nothing to open, so they have their own test */
export const CHANGE_ROUTES: { folder: string; allow: 'ADMIN' | 'STUDENT'; wrong: 'ADMIN' | 'STUDENT'; method: 'POST' | 'PUT'; data: object; id?: (ids: Ids) => string }[] = [
  // `id`: the record of the address, where only its owner gets an answer
  {
    folder: 'api/practice-exams/[id]/answers', allow: 'STUDENT', wrong: 'ADMIN', method: 'POST', data: { answers: [], submit: false },
    id: ({ own }) => own.practice,
  },
  { folder: 'api/lectures/[id]/attendance', allow: 'ADMIN', wrong: 'STUDENT', method: 'POST', data: {} },
  { folder: 'api/offerings/[id]/activities', allow: 'ADMIN', wrong: 'STUDENT', method: 'POST', data: {} },
  { folder: 'api/classes/[id]/semester-recitations', allow: 'ADMIN', wrong: 'STUDENT', method: 'POST', data: {} },
  { folder: 'api/subjects/[id]/question-imports', allow: 'ADMIN', wrong: 'STUDENT', method: 'POST', data: {} },
  { folder: 'api/exams/[id]/attempt', allow: 'STUDENT', wrong: 'ADMIN', method: 'POST', data: { intro: [] } },
  { folder: 'api/attempts/[id]/page', allow: 'STUDENT', wrong: 'ADMIN', method: 'POST', data: {} },
  {
    folder: 'api/attempts/[id]/answers', allow: 'STUDENT', wrong: 'ADMIN', method: 'PUT',
    data: { page: 1, tag: '', submit: false, choices: [] },
  },
]

/** The routes of the books send bytes and answer with a status of their own. tests/integration/books/ calls them as every role */
export const BOOK_ROUTES = [
  'api/books/editions/[editionId]/position', 'api/books/files/[fileId]/pages/[page]',
  'api/books/uploads/[uploadId]/check', 'api/books/uploads/[uploadId]/parts/[part]',
]

/** The answers PDF and the marks of the ready results. tests/integration/ready-results/routes.test.ts calls them as every role */
export const RESULT_ROUTES = ['api/ready-results/[examId]/answers', 'api/ready-results/marks']

/** One word, for everybody. tests/integration/operations/health.test.ts calls them */
export const HEALTH_ROUTES = ['api/health', 'api/health/alarms']

/** Where this visitor or user ends up when they open the page */
export function destination(row: PageRow, who: Who, ids: Ids): string {
  const path = pathOf(row, ids)
  const own = row.ends?.(ids)[who]
  if (own) return own
  if (who === 'visitor') return row.allow === 'public' ? path : '/login'
  // The login page and the start page send a user to their own dashboard
  if (row.allow === 'public' || !row.folder) return USERS[who].home
  const allowed = row.allow === 'any' || (Array.isArray(row.allow) ? row.allow.some((role) => role === who) : row.allow === who)
  return allowed ? path : '/403'
}

/** Tells every role only their own account ID. tests/integration/logout.test.ts calls it as every role */
export const SESSION_ROUTE = 'api/session'

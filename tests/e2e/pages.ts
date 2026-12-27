import { ADMIN, messages, STUDENT, TEACHER, type Account } from './accounts'

/**
 * Every page of the site, for the permission and the accessibility tests.
 * A new page.tsx needs a row here, or permissions.spec.ts fails. A route.ts too, here or in CHANGE_ROUTES.
 */
export type PageRow = {
  /** The folder of its page.tsx in src/app, '' for the start page */
  folder: string
  /** `public`: no login needed. `any`: every role. Otherwise only this role. */
  allow: 'public' | 'any' | 'ADMIN' | 'TEACHER' | 'STUDENT'
  /** The address, when it is not '/' and the folder. Needed for a folder like [id]. */
  path?: (ids: Ids) => string
  /** The <h1> of the page. Not for a page that only sends the user to another one. */
  heading?: string | ((ids: Ids) => string)
}

/** Real records, for the addresses with an ID in them */
export type Ids = {
  account: string
  year: string
  klass: string
  offering: string
  student: string
  className: string
  subjectName: string
  studentName: string
  /** The bank of `subjectName`, with one question */
  subject: string
  question: string
  questionText: string
  /** A bank of a subject that TEACHER teaches */
  teacherSubject: string
  teacherQuestion: string
  teacherQuestionText: string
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
    folder: 'admin/students/[id]',
    allow: 'ADMIN',
    path: ({ student }) => `/admin/students/${student}`,
    heading: ({ studentName }) => studentName,
  },
  {
    folder: 'admin/students/[id]/transfer',
    allow: 'ADMIN',
    path: ({ student }) => `/admin/students/${student}/transfer`,
    heading: messages.academics.new.transfer,
  },
  {
    folder: 'admin/students/[id]/subjects/add',
    allow: 'ADMIN',
    path: ({ student }) => `/admin/students/${student}/subjects/add`,
    heading: messages.academics.new.addSubject,
  },
  { folder: 'teacher/dashboard', allow: 'TEACHER', heading: welcome(TEACHER) },
  { folder: 'teacher/question-bank', allow: 'TEACHER', heading: messages.questionBank.title },
  {
    folder: 'teacher/question-bank/[subjectId]',
    allow: 'TEACHER',
    path: ({ teacherSubject }) => `/teacher/question-bank/${teacherSubject}`,
    heading: messages.questionBank.title,
  },
  {
    folder: 'teacher/question-bank/[subjectId]/questions/[id]',
    allow: 'TEACHER',
    path: ({ teacherSubject, teacherQuestion }) => `/teacher/question-bank/${teacherSubject}/questions/${teacherQuestion}`,
    heading: messages.questionBankNew.question,
  },
  { folder: 'student/dashboard', allow: 'STUDENT', heading: welcome(STUDENT) },
]

export const pathOf = (row: PageRow, ids: Ids) => row.path?.(ids) ?? `/${row.folder}`

/** The folders of route handlers that only change data. There is nothing to open, so they have their own test */
export const CHANGE_ROUTES = ['api/lectures/[id]/attendance']

/** Where this visitor or user ends up when they open the page */
export function destination(row: PageRow, who: Who, ids: Ids): string {
  const path = pathOf(row, ids)
  if (who === 'visitor') return row.allow === 'public' ? path : '/login'
  // The login page and the start page send a user to their own dashboard
  if (row.allow === 'public' || !row.folder) return USERS[who].home
  return row.allow === 'any' || row.allow === who ? path : '/403'
}

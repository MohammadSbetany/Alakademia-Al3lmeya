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
  heading?: string
}

/** Real records, for the addresses with an ID in them */
export type Ids = { account: string }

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
  { folder: 'teacher/dashboard', allow: 'TEACHER', heading: welcome(TEACHER) },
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

import { randomUUID } from 'node:crypto'
import { Link } from '@/components/ui/Link'
import { dashboardPath, type CurrentUser } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { Logo } from './Logo'
import { LogoutButton } from './LogoutButton'
import { NavLink } from './NavLink'
import { SessionWatch } from './SessionWatch'
import { SkipLink } from './SkipLink'

/** Only in the header of a computer. The bar of a phone has room for five links */
const WIDE = 'hidden lg:block'

/** The top of every page that needs a login. On phones the links are a bar at the bottom */
export function Navigation({ user }: { user: CurrentUser }) {
  // The eight links of admin do not fit beside the logo, so they keep a line of their own there too
  const oneLine = user.role !== 'ADMIN'

  return (
    <header className="border-b border-line bg-surface">
      <SkipLink />
      <div
        className={`mx-auto grid max-w-5xl grid-cols-[1fr_auto] items-center max-[20rem]:grid-cols-1 gap-x-4 px-4 py-3 sm:pb-0 ${
          oneLine ? 'lg:grid-cols-[1fr_auto_auto] lg:gap-x-6 lg:py-0' : ''
        }`}
      >
        <div>
          <Link href={dashboardPath(user.role)} className="inline-flex min-h-11 items-center gap-2 rounded-lg font-bold">
            <Logo className="h-9" />
            {messages.app.name}
          </Link>
        </div>
        {/* globals.css keeps the end of a page above this bar. Narrower than 20rem means very large text: then the
            links wrap, and the bar is not fixed, so it does not cover the page */}
        <nav
          aria-label={messages.navigation.label}
          data-bottom-nav
          className={`max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-20 max-sm:border-t max-sm:border-line max-sm:bg-surface max-sm:pb-[env(safe-area-inset-bottom)] max-[20rem]:static sm:order-last sm:col-span-full ${
            oneLine ? 'lg:order-none lg:col-span-1 lg:[&_a]:min-h-17' : ''
          }`}
        >
          <ul className="flex max-sm:flex-wrap max-sm:*:flex-1 sm:gap-x-5">
            <li>
              <NavLink href={dashboardPath(user.role)}>{messages.navigation.dashboard}</NavLink>
            </li>
            {(user.role === 'TEACHER' || user.role === 'STUDENT') && (
              <li>
                <NavLink href={`/${user.role === 'TEACHER' ? 'teacher' : 'student'}/lectures`}>
                  {messages.lectures.page.mine}
                </NavLink>
              </li>
            )}
            {user.role === 'TEACHER' && (
              <li>
                <NavLink href="/teacher/offerings">{messages.academics.page.myOfferings}</NavLink>
              </li>
            )}
            {user.role === 'TEACHER' && (
              <li>
                <NavLink href="/teacher/exams">{messages.exams.title}</NavLink>
              </li>
            )}
            {user.role === 'TEACHER' && (
              <>
                <li className={WIDE}>
                  <NavLink href="/teacher/question-bank">{messages.questionBank.title}</NavLink>
                </li>
                <li className={WIDE}>
                  <NavLink href="/books">{messages.books.myBooks}</NavLink>
                </li>
              </>
            )}
            {user.role === 'STUDENT' && (
              <>
                <li>
                  <NavLink href="/student/classes">{messages.academics.page.myClasses}</NavLink>
                </li>
                <li>
                  <NavLink href="/student/subjects">{messages.academics.page.mySubjects}</NavLink>
                </li>
                <li>
                  {/* The page of one exam has the address of its link (exam-taking 17.1) */}
                  <NavLink href="/student/exams" also={['/exams']}>{messages.examTaking.listTitle}</NavLink>
                </li>
                <li className={WIDE}>
                  <NavLink href="/student/grades">{messages.grades.title}</NavLink>
                </li>
                <li className={WIDE}>
                  <NavLink href="/books">{messages.books.myBooks}</NavLink>
                </li>
              </>
            )}
            {user.role === 'ADMIN' && (
              <>
                <li>
                  <NavLink href="/admin/accounts">{messages.navigation.accounts}</NavLink>
                </li>
                <li>
                  <NavLink href="/admin/classes" also={['/admin/offerings', '/admin/grades']}>{messages.academics.new.classes}</NavLink>
                </li>
                <li>
                  <NavLink href="/admin/waiting">{messages.academics.page.waiting}</NavLink>
                </li>
                <li className={WIDE}>
                  <NavLink href="/admin/lectures">{messages.lectures.page.lectures}</NavLink>
                </li>
                <li className={WIDE}>
                  <NavLink href="/admin/exams">{messages.exams.title}</NavLink>
                </li>
                <li className={WIDE}>
                  <NavLink href="/admin/subjects">{messages.academics.new.subjects}</NavLink>
                </li>
                <li className={WIDE}>
                  {/* Admin reads a book in the reader of everybody */}
                  <NavLink href="/admin/books" also={['/books']}>{messages.books.title}</NavLink>
                </li>
              </>
            )}
          </ul>
        </nav>
        <div>
          <LogoutButton />
          <SessionWatch stamp={randomUUID()} userId={user.id} />
        </div>
      </div>
    </header>
  )
}

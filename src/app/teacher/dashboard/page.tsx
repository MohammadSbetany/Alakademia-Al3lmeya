import type { Metadata } from 'next'
import { DashboardLinks } from '@/components/layout/DashboardLinks'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.navigation.dashboard }

const SECTIONS = [
  { href: '/teacher/offerings', label: messages.academics.page.myOfferings, icon: 'subjects' as const },
  { href: '/teacher/lectures', label: messages.lectures.page.mine, icon: 'lectures' as const },
  { href: '/teacher/question-bank', label: messages.questionBank.title, icon: 'questions' as const },
  { href: '/teacher/exams', label: messages.exams.title, icon: 'exams' as const },
  { href: '/books', label: messages.books.myBooks, icon: 'books' as const },
]

export default async function TeacherDashboardPage() {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <h1 className="text-2xl font-bold">
          {messages.dashboard.welcome} {user.fullName}
        </h1>
        <DashboardLinks sections={SECTIONS} />
        <p className="rounded-xl border border-line bg-surface p-5">{messages.dashboard.teacherSoon}</p>
      </main>
    </>
  )
}

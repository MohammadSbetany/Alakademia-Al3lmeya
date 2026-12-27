import type { Metadata } from 'next'
import { DashboardLinks } from '@/components/layout/DashboardLinks'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.navigation.dashboard }

const SECTIONS = [
  { href: '/student/lectures', label: messages.lectures.page.mine, icon: 'lectures' as const },
  { href: '/student/attendance', label: messages.lectures.page.attendance, icon: 'attendance' as const },
  { href: '/student/classes', label: messages.academics.page.myClasses, icon: 'classes' as const },
  { href: '/student/subjects', label: messages.academics.page.mySubjects, icon: 'books' as const },
  { href: '/student/practice', label: messages.practice.title, icon: 'practice' as const },
]

export default async function StudentDashboardPage() {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <h1 className="text-2xl font-bold">
          {messages.dashboard.welcome} {user.fullName}
        </h1>
        <DashboardLinks sections={SECTIONS} />
        <p className="rounded-xl border border-line bg-surface p-5">{messages.dashboard.studentSoon}</p>
      </main>
    </>
  )
}

import type { Metadata } from 'next'
import { Navigation } from '@/components/layout/Navigation'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.navigation.dashboard }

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
        <div>
          <ButtonLink href="/teacher/lectures">{messages.lectures.page.mine}</ButtonLink>
        </div>
        <p className="rounded-xl border border-line bg-surface p-5">{messages.dashboard.teacherSoon}</p>
      </main>
    </>
  )
}

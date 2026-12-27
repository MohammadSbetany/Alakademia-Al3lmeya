import type { Metadata } from 'next'
import { Navigation } from '@/components/layout/Navigation'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.navigation.dashboard }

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
        <ul className="flex flex-wrap gap-3">
          <li>
            <ButtonLink href="/student/lectures">{messages.lectures.page.mine}</ButtonLink>
          </li>
          <li>
            <ButtonLink href="/student/attendance" variant="secondary">
              {messages.lectures.page.attendance}
            </ButtonLink>
          </li>
        </ul>
        <p className="rounded-xl border border-line bg-surface p-5">{messages.dashboard.studentSoon}</p>
      </main>
    </>
  )
}

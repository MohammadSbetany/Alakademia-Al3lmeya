import type { Metadata } from 'next'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { ownExamPage } from '@/lib/db/queries/own-exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.navigation.dashboard }

export default async function StudentDashboardPage() {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  const { exams } = await ownExamPage(db, user.id, 'NOW', 1, new Date())
  const running = exams.find((e) => e.runningId)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <h1 className="text-2xl font-bold">
          {messages.dashboard.welcome} {user.fullName}
        </h1>
        {running && <p>{messages.examTaking.runningNow}: {running.subject} <a className="font-bold text-primary underline" href={`/exams/${running.id}/attempt`}>{messages.examTaking.resume}</a></p>}
        <p className="rounded-xl border border-line bg-surface p-5">{messages.dashboard.studentSoon}</p>
      </main>
    </>
  )
}

import type { Metadata } from 'next'
import { WaitingResults } from '@/components/grades/WaitingResults'
import { Navigation } from '@/components/layout/Navigation'
import { pageNumber } from '@/lib/academics/views'
import { requireAuth, requireRole } from '@/lib/auth'
import { oneState } from '@/lib/db/one-state'
import { waitingResultsPage } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.grades.pendingTitle }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/** 7.5: exam results that arrived or changed beside an admin grade or a final grade */
export default async function WaitingResultsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const page = pageNumber.parse((await searchParams).page)
  const data = await oneState((tx) => waitingResultsPage(tx, page, new Date()))

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{messages.grades.pendingTitle}</h1>
        <WaitingResults {...data} />
      </main>
    </>
  )
}

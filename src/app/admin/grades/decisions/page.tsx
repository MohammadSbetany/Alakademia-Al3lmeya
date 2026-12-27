import type { Metadata } from 'next'
import { Decisions } from '@/components/grades/Decisions'
import { Navigation } from '@/components/layout/Navigation'
import { pageNumber } from '@/lib/academics/views'
import { requireAuth, requireRole } from '@/lib/auth'
import { oneState } from '@/lib/db/one-state'
import { decisionsPage } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.grades.decisionsTitle }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/** 10.6 and 10.12: students whose year result admin decides, or whose automatic one is missing */
export default async function DecisionsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const page = pageNumber.parse((await searchParams).page)
  const data = await oneState((tx) => decisionsPage(tx, page, new Date()))

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{messages.grades.decisionsTitle}</h1>
        <Decisions {...data} />
      </main>
    </>
  )
}

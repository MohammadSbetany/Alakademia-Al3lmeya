import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ClassPeriod } from '@/components/academics/ClassName'
import { ResultsForm } from '@/components/academics/ResultsForm'
import { ResultSubjects } from '@/components/grades/ResultSubjects'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { getResultsPage } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { oneState } from '@/lib/db/one-state'
import { resultGrades } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.new.recordResult }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ResultsPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const found = await getResultsPage((await params).id, await searchParams)
  if (!found) notFound()
  const { class: of, rows, page, pages } = found
  const texts = messages.academics
  // 10.10: what admin decides from
  const grades = await oneState((tx) => resultGrades(tx, rows, new Date()))

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/admin/classes/${of.id}`}>{texts.pages.toClass}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{texts.new.recordResult}</h1>
          <p className="font-bold">{of.name}</p>
          <p className="text-muted">
            <ClassPeriod {...of} />
          </p>
        </div>
        <ResultsForm
          classId={of.id}
          rows={rows}
          page={page}
          pages={pages}
          below={Object.fromEntries(rows.map((row) => [row.membershipId, <ResultSubjects key={row.membershipId} of={grades[row.membershipId]} />]))}
        />
      </main>
    </>
  )
}

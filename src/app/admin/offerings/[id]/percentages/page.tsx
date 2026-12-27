import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PercentagesForm } from '@/components/grades/PercentagesForm'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { oneState } from '@/lib/db/one-state'
import { offeringHead, percentagesPage } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.grades.percentages }

export default async function PercentagesPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { id } = await params
  const offering = await offeringHead(db, { id: user.id, role: 'ADMIN' }, id)
  const percentages = offering && (await oneState((tx) => percentagesPage(tx, id, new Date())))
  if (!percentages) notFound()

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/admin/offerings/${offering.id}`}>{messages.grades.toOffering}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{messages.grades.percentages}</h1>
          <p className="text-muted">
            {offering.subject} · {messages.academics.semester[offering.semester]} · <bdi dir="ltr">{offering.year}</bdi>
          </p>
        </div>
        {/* A new form when somebody else changed the percentages, so it never sends old ones */}
        <PercentagesForm key={JSON.stringify(percentages.parts)} offeringId={offering.id} parts={percentages.parts} />
      </main>
    </>
  )
}

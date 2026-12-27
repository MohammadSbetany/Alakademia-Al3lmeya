import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { WeeklyPreview } from '@/components/lectures/WeeklyPreview'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getWeeklyPage } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.action.addWeekly }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function WeeklyLecturesPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const found = await getWeeklyPage((await params).id, await searchParams)
  if (!found) notFound()
  const { offering, from, to, times, preview } = found

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/admin/offerings/${offering.id}`}>{messages.academics.pages.offeringPage}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{messages.lectures.action.addWeekly}</h1>
          <p className="text-muted">
            {offering.subject} · {messages.academics.semester[offering.semester]}
            {offering.classes.length > 0 && ` · ${offering.classes.join(messages.ui.listSeparator)}`}
          </p>
        </div>
        {/* A new one for another address, also with the back button */}
        <WeeklyPreview
          key={JSON.stringify([from, to, times])}
          offeringId={offering.id}
          subjectId={offering.subjectId}
          from={from}
          to={to}
          times={times}
          preview={preview}
        />
      </main>
    </>
  )
}

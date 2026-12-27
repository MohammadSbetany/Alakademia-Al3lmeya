import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { LectureForm } from '@/components/lectures/LectureForm'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getAdminOffering } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.action.add }

type Props = { params: Promise<{ id: string }> }

export default async function AddLecturePage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const offering = await getAdminOffering((await params).id)
  if (!offering) notFound()

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/admin/offerings/${offering.id}`}>{messages.academics.pages.offeringPage}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{messages.lectures.action.add}</h1>
          <p className="text-muted">
            {offering.subject} · {messages.academics.semester[offering.semester]}
            {offering.classes.length > 0 && ` · ${offering.classes.join(messages.ui.listSeparator)}`}
          </p>
        </div>
        <LectureForm offeringId={offering.id} />
      </main>
    </>
  )
}

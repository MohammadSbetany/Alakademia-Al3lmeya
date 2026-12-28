import { randomUUID } from 'node:crypto'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { Navigation } from '@/components/layout/Navigation'
import { FreshOnReturn } from '@/components/practice/FreshOnReturn'
import { openExamText } from '@/components/practice/open-exam-text'
import { PracticeEnd } from '@/components/practice/PracticeEnd'
import { PracticeScreen } from '@/components/practice/PracticeScreen'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { practicePage } from '@/lib/db/queries/practice-exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.practice.title }

type Props = { params: Promise<{ id: string }> }

export default async function PracticeExamPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  const id = z.uuid().safeParse((await params).id).data
  const found = id ? await practicePage(db, user.id, id, new Date()) : null
  // A wrong ID and the practice exam of another student give the same answer (7.3)
  if (!id || !found) redirect('/403')
  if (found.state === 'SUBMITTED') redirect(`/student/practice/${id}/result`)

  return (
    <>
      <Navigation user={user} />
      <FreshOnReturn stamp={randomUUID()} />
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 pb-10">
        <div className="pt-3">
          <div className="-ms-3">
            <TextLink href="/student/practice">{messages.practiceNew.toPractice}</TextLink>
          </div>
          <h1 className="text-lg font-bold wrap-anywhere">
            {found.state === 'OPEN' ? found.subject : messages.practice.title}
          </h1>
        </div>
        {found.state === 'OPEN' ? (
          <PracticeScreen key={id} id={id} questions={found.questions} />
        ) : (
          // The same notice as the one of PracticeScreen, which this page replaces: so the focus stays on it
          <PracticeEnd id={id} text={found.state === 'CLOSED' ? openExamText(found.exam) : messages.practice.over} />
        )}
      </main>
    </>
  )
}

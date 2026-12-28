import { randomUUID } from 'node:crypto'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { Navigation } from '@/components/layout/Navigation'
import { FreshOnReturn } from '@/components/practice/FreshOnReturn'
import { openExamText } from '@/components/practice/open-exam-text'
import { PracticeResult } from '@/components/practice/PracticeResult'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { practiceResult } from '@/lib/db/queries/practice-results'
import { fillText, formatDate, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.practice.title }

type Props = { params: Promise<{ id: string }> }

const t = messages.practice

export default async function PracticeResultPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  const id = z.uuid().safeParse((await params).id).data
  const found = id ? await practiceResult(db, user.id, id, new Date()) : null
  // A wrong ID and the practice exam of another student give the same answer (7.3)
  if (!found) redirect('/403')
  if (found.state === 'UNFINISHED') redirect(`/student/practice/${id}`)

  return (
    <>
      <Navigation user={user} />
      <FreshOnReturn stamp={randomUUID()} />
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/student/practice">{messages.practiceNew.toPractice}</TextLink>
          </div>
          <h1 className="text-2xl font-bold wrap-anywhere">{found.state === 'SUBMITTED' ? found.subject : t.title}</h1>
          {found.state === 'SUBMITTED' && <p className="text-muted">{formatDate(found.submittedAt)}</p>}
        </div>
        {found.state === 'CLOSED' ? (
          <p className="rounded-xl border border-line bg-surface p-5 text-lg font-bold">{openExamText(found.exam)}</p>
        ) : (
          <>
            <p className="rounded-xl border border-line bg-surface p-5 text-xl font-bold">
              {fillText(t.score, { correct: found.score, total: found.total })}
            </p>
            {found.questions ? (
              <PracticeResult practiceExamId={id!} questions={found.questions} />
            ) : (
              <p className="rounded-xl border border-line bg-surface p-5">{t.detailsGone}</p>
            )}
          </>
        )}
      </main>
    </>
  )
}

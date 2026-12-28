import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Navigation } from '@/components/layout/Navigation'
import { ReadyExamWithFile } from '@/components/ready-results/ReadyExam'
import { ResultsWatch } from '@/components/ready-results/ResultsWatch'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getReadyExam } from '@/lib/ready-results'

const texts = messages.readyResults

// Not the subject: a title is also in the history of the browser, and an exam that is not ready has no name here (1.7)
export const metadata: Metadata = { title: messages.tab.readyExam }

type Props = { params: Promise<{ examId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function ReadyExamPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { examId } = await params
  const { class: classId } = await searchParams
  const exam = await getReadyExam(examId, classId)
  if (exam === 'NOT_FOUND') notFound()

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-6">
        <div className="-ms-3">
          <TextLink href="/admin/ready-results">{texts.toAll}</TextLink>
        </div>
        {exam === 'NOT_READY' ? (
          <h1 className="rounded-xl border border-line bg-surface p-5 font-bold">{texts.notReady}</h1>
        ) : (
          <ResultsWatch marks={{ [exam.id]: exam.mark }} classId={typeof classId === 'string' ? classId : undefined}>
            <ReadyExamWithFile key={exam.id} exam={exam} />
          </ResultsWatch>
        )}
      </main>
    </>
  )
}

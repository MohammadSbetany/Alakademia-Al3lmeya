import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ReadyExam } from '@/components/ready-results/ReadyExam'
import { ResultsWatch } from '@/components/ready-results/ResultsWatch'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getReadyExam } from '@/lib/ready-results'

const texts = messages.readyResults
// Not the subject: a title is also in the history of the browser, and an exam that is not ready has no name here (1.7)
export const metadata: Metadata = { title: texts.title }
type Props = { params: Promise<{ examId: string }>; searchParams: Promise<{ class?: string | string[] }> }

export default async function ReadyExamPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { examId } = await params, classId = (await searchParams).class
  const exam = await getReadyExam(examId, classId)
  if (exam === 'NOT_FOUND') notFound()
  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <div className="-ms-3"><TextLink href="/admin/ready-results">{texts.toAll}</TextLink></div>
        {exam === 'NOT_READY' ? <h1 className="rounded-xl border border-line bg-surface p-5 font-bold">{texts.notReady}</h1> : (
          <>
            <ReadyExam key={exam.id} exam={exam} open openMessages={Boolean(classId)} />
            <ResultsWatch marks={{ [exam.id]: exam.mark }} classId={typeof classId === 'string' ? classId : undefined} />
          </>
        )}
      </main>
    </>
  )
}

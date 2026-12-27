import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { IntroAnswers } from '@/components/exams/IntroAnswers'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { getExamPage, getIntroAnswerPage } from '@/lib/exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.examTakingNew.introAnswers }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function IntroAnswersPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const viewer = { id: user.id, role: 'ADMIN' as const }
  const { id } = await params
  // A wrong ID of an exam is "not found"
  const data = (await getExamPage(viewer, id)) && (await getIntroAnswerPage(viewer, id, await searchParams))
  if (!data) notFound()

  return (
    <>
      <Navigation user={user} />
      <IntroAnswers examId={id} data={data} />
    </>
  )
}

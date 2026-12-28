import { randomUUID } from 'node:crypto'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Navigation } from '@/components/layout/Navigation'
import { BankContent } from '@/components/question-bank/BankContent'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getBankPage, readQuestionSearch } from '@/lib/question-bank'

export const metadata: Metadata = { title: messages.tab.subjectQuestions }

type Props = {
  params: Promise<{ subjectId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function TeacherQuestionBankPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const { subjectId } = await params
  const search = await readQuestionSearch('teacher', subjectId)
  const data = await getBankPage({ id: user.id, role: 'TEACHER' }, subjectId, await searchParams, search)
  // 14.3: the same answer for a bank of another teacher and for one that does not exist
  if (!data) redirect('/403')

  return (
    <>
      <Navigation user={user} />
      <BankContent area="teacher" search={search} newId={randomUUID()} data={data} />
    </>
  )
}

import { randomUUID } from 'node:crypto'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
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

export default async function QuestionBankPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { subjectId } = await params
  const search = await readQuestionSearch('admin', subjectId)
  const data = await getBankPage({ id: user.id, role: 'ADMIN' }, subjectId, await searchParams, search)
  if (!data) notFound()

  return (
    <>
      <Navigation user={user} />
      <BankContent area="admin" search={search} newId={randomUUID()} data={data} />
    </>
  )
}

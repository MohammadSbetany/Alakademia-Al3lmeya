import type { Metadata } from 'next'
import { Navigation } from '@/components/layout/Navigation'
import { BankList } from '@/components/question-bank/BankList'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getBanks } from '@/lib/question-bank'

export const metadata: Metadata = { title: messages.questionBank.title }

export default async function QuestionBanksPage() {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const banks = await getBanks({ id: user.id, role: 'ADMIN' })

  return (
    <>
      <Navigation user={user} />
      <BankList area="admin" banks={banks} />
    </>
  )
}

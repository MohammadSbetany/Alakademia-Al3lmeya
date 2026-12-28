import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Navigation } from '@/components/layout/Navigation'
import { ImportHeader } from '@/components/question-bank/ImportHeader'
import { ImportList } from '@/components/question-bank/ImportList'
import { requireAuth, requireRole } from '@/lib/auth'
import { formatDateTime, messages } from '@/lib/i18n'
import { getImports } from '@/lib/question-import'

export const metadata: Metadata = { title: messages.examsNew.imports.title }

export default async function ImportsPage({ params }: { params: Promise<{ subjectId: string }> }) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const found = await getImports((await params).subjectId)
  if (!found) notFound()

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <ImportHeader subject={found.subject} title={messages.examsNew.imports.title} />
        <ImportList
          subjectId={found.subject.id}
          imports={found.imports.map(({ id, fileName, createdAt, admin, count, visible }) => ({
            id, fileName, date: formatDateTime(createdAt), admin, count, visible,
          }))}
        />
      </main>
    </>
  )
}

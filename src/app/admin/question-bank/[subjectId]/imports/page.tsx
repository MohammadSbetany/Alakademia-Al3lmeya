import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Navigation } from '@/components/layout/Navigation'
import { ImportHeader } from '@/components/question-bank/ImportHeader'
import { ImportList } from '@/components/question-bank/ImportList'
import { Pagination } from '@/components/ui/Pagination'
import { requireAuth, requireRole } from '@/lib/auth'
import { formatDateTime, messages } from '@/lib/i18n'
import { getImports } from '@/lib/question-import'

export const metadata: Metadata = { title: messages.examsNew.imports.title }

type Props = {
  params: Promise<{ subjectId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ImportsPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { subjectId } = await params
  const found = await getImports(subjectId, await searchParams)
  if (!found) notFound()
  const address = `/admin/question-bank/${subjectId}/imports`

  return (
    <>
      <Navigation user={user} />
      <main className="page-3xl flex flex-col gap-5 px-4 py-6">
        <ImportHeader subject={found.subject} title={messages.examsNew.imports.title} />
        <ImportList
          subjectId={found.subject.id}
          imports={found.imports.map(({ id, fileName, createdAt, admin, count, visible }) => ({
            id, fileName, date: formatDateTime(createdAt), admin, count, visible,
          }))}
        />
        <Pagination page={found.page} pages={found.pages} href={(number) => (number > 1 ? `${address}?page=${number}` : address)} />
      </main>
    </>
  )
}

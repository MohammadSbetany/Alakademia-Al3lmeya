import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Navigation } from '@/components/layout/Navigation'
import { ImportHeader } from '@/components/question-bank/ImportHeader'
import { FilePreview } from '@/components/question-bank/FilePreview'
import { requireAuth, requireRole } from '@/lib/auth'
import { formatDate, messages } from '@/lib/i18n'
import { getPreview, readPreviewView } from '@/lib/question-import'

export const metadata: Metadata = { title: messages.questionImportNew.preview }

type Props = {
  params: Promise<{ subjectId: string; previewId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function WordPreviewPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { subjectId, previewId } = await params
  const view = readPreviewView(await searchParams)
  const preview = await getPreview(user, previewId, view)
  if (preview?.subject.id !== subjectId) notFound()
  const { subject, fileName, importedBefore, ...page } = preview

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <ImportHeader subject={subject} title={messages.questionImportNew.preview} />
        <p className="wrap-anywhere">
          <bdi>{fileName}</bdi>
        </p>
        <FilePreview
          // Another file starts with its own selection
          key={previewId}
          previewId={previewId}
          subject={subject}
          importedBefore={importedBefore && formatDate(importedBefore)}
          filter={view.filter}
          {...page}
        />
      </main>
    </>
  )
}

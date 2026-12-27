import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Navigation } from '@/components/layout/Navigation'
import { ImportHeader } from '@/components/question-bank/ImportHeader'
import { ImportUpload } from '@/components/question-bank/ImportUpload'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getImportSubject } from '@/lib/question-import'

export const metadata: Metadata = { title: messages.questionImport.action.open }

export default async function ImportPage({ params }: { params: Promise<{ subjectId: string }> }) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const subject = await getImportSubject((await params).subjectId)
  if (!subject) notFound()
  const texts = messages.questionImportNew

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <ImportHeader subject={subject} title={messages.questionImport.action.open} />
        <section className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          <h2 className="font-bold">{texts.formatTitle}</h2>
          <p className="whitespace-pre-wrap">{texts.example}</p>
        </section>
        <ImportUpload subjectId={subject.id} />
      </main>
    </>
  )
}

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { SubjectBookManager } from '@/components/books/SubjectBookManager'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { subjectBook } from '@/lib/book-admin'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.tab.subjectBook }

type Props = { params: Promise<{ subjectId: string }> }

export default async function SubjectBookPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const id = z.uuid().safeParse((await params).subjectId)
  const book = id.success ? await subjectBook(id.data) : null
  if (!book) notFound()

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/admin/books">{messages.books.admin.toBooks}</TextLink>
          </div>
          <h1 className="text-2xl font-bold wrap-break-word">{book.subject.name}</h1>
        </div>
        <SubjectBookManager book={book} />
      </main>
    </>
  )
}

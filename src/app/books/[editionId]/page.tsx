import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { BookReader } from '@/components/books/BookReader'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { readerBook } from '@/lib/books'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.tab.readBook }

export default async function BookPage({ params }: { params: Promise<{ editionId: string }> }) {
  const { user } = await requireAuth()
  // Every role may have books; which ones, decides readerBook()
  requireRole(user, ['ADMIN', 'TEACHER', 'STUDENT'])

  const book = await readerBook(user, (await params).editionId)
  if (!book) redirect('/403')

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto max-w-3xl px-4 py-4">
        <div className="-ms-3">
          {user.role === 'ADMIN' ? (
            <TextLink href="/admin/books">{messages.books.admin.toBooks}</TextLink>
          ) : (
            <TextLink href="/books">{messages.books.toMyBooks}</TextLink>
          )}
        </div>
        {book === 'hidden' ? <p role="alert">{messages.books.hidden}</p> : <BookReader {...book} />}
      </main>
    </>
  )
}

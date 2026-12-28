import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { BookReader } from '@/components/books/BookReader'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { fileBook } from '@/lib/books'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.tab.readFile }

/** One file as it is, before publishing or after it was replaced. No page is saved for it */
export default async function BookFilePage({ params }: { params: Promise<{ fileId: string }> }) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const book = await fileBook(user, (await params).fileId)
  if (!book) redirect('/403')

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto max-w-3xl px-4 py-4">
        <div className="-ms-3">
          <TextLink href="/admin/books">{messages.books.admin.toBooks}</TextLink>
        </div>
        <BookReader {...book} startPage={1} />
      </main>
    </>
  )
}

import type { Metadata } from 'next'
import { BookButtons } from '@/components/books/BookButtons'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { myBooks, type MyBook } from '@/lib/books'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.books

export const metadata: Metadata = { title: texts.myBooks }

export default async function MyBooksPage() {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT', 'TEACHER'])

  const books = await myBooks(user)
  // In the order of the list: the newest year first
  const years = Map.groupBy(books, (book) => book.year)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{texts.myBooks}</h1>
        {books.length === 0 && <p className="rounded-xl border border-line bg-surface p-5">{texts.empty}</p>}
        {[...years].map(([year, ofYear]) => (
          <section key={year} className="flex flex-col gap-3">
            <h2 className="text-xl font-bold">
              <bdi dir="ltr">{year}</bdi>
            </h2>
            <ul className="flex flex-col gap-3">
              {ofYear.map((book) => (
                <Book key={book.subject} book={book} />
              ))}
            </ul>
          </section>
        ))}
      </main>
    </>
  )
}

function Book({ book }: { book: MyBook }) {
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
      <h3 className="text-lg font-bold wrap-break-word">{book.subject}</h3>
      {book.state === 'ready' && (
        <p className="text-muted wrap-break-word">
          {book.title && <span className="block">{book.title}</span>}
          {fillText(texts.pageTotal, { count: book.pageCount })}
        </p>
      )}
      <BookButtons book={book} />
    </li>
  )
}

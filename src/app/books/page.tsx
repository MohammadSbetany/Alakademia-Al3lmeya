import { randomUUID } from 'node:crypto'
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { ClassPeriod } from '@/components/academics/ClassName'
import { StatusLabel } from '@/components/academics/MembershipStatus'
import { BookButtons } from '@/components/books/BookButtons'
import { Navigation } from '@/components/layout/Navigation'
import { FreshOnReturn } from '@/components/practice/FreshOnReturn'
import { requireAuth, requireRole } from '@/lib/auth'
import { myBooks, studentBooks, type MyBook, type Reader } from '@/lib/books'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.books

export const metadata: Metadata = { title: texts.myBooks }

export default async function MyBooksPage() {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT', 'TEACHER'])

  const groups = user.role === 'STUDENT' ? await classGroups(user) : await yearGroups(user)

  return (
    <>
      <Navigation user={user} />
      {/* After a logout in another tab, the back button must not bring the list back (7.8) */}
      <FreshOnReturn stamp={randomUUID()} />
      <main className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{texts.myBooks}</h1>
        {groups.length === 0 && <p className="rounded-xl border border-line bg-surface p-5">{texts.empty}</p>}
        {groups.map(({ key, title, books }) => (
          <section key={key} className="flex flex-col gap-3">
            {title}
            <ul className="flex flex-col gap-3">
              {books.map((book) => (
                <Book key={book.subject} book={book} />
              ))}
            </ul>
          </section>
        ))}
      </main>
    </>
  )
}

type Group = { key: string; title: ReactNode; books: MyBook[] }

/** 8.2 */
async function classGroups(user: Reader): Promise<Group[]> {
  return (await studentBooks(user)).map(({ id, name, studyYear, year, label, books }) => ({
    key: id,
    books,
    title: (
      <div>
        <div className="flex items-start justify-between gap-2">
          <h2 className="min-w-0 text-xl font-bold wrap-break-word">{name}</h2>
          <StatusLabel status={label} />
        </div>
        <p className="text-muted">
          <ClassPeriod studyYear={studyYear} year={{ id: '', name: year }} />
        </p>
      </div>
    ),
  }))
}

/** 8.3. The list has the newest year first */
async function yearGroups(user: Reader): Promise<Group[]> {
  return [...Map.groupBy(await myBooks(user), (book) => book.year)].map(([year, books]) => ({
    key: year,
    books,
    title: (
      <h2 className="text-xl font-bold">
        <bdi dir="ltr">{year}</bdi>
      </h2>
    ),
  }))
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

import type { Metadata } from 'next'
import { BookButtons } from '@/components/books/BookButtons'
import { Navigation } from '@/components/layout/Navigation'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Link } from '@/components/ui/Link'
import { Pagination } from '@/components/ui/Pagination'
import { getTeacherOfferings } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { bookFinder } from '@/lib/books'
import { fillText, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.page.myOfferings }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const texts = messages.academics

export default async function TeacherOfferingsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const { offerings, page, pages } = await getTeacherOfferings(user.id, await searchParams)
  const bookOf = await bookFinder(user)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{texts.page.myOfferings}</h1>
        {offerings.length === 0 && <EmptyNote text={texts.note.noAssignments} hint={messages.emptyHint.assigned} />}
        <ul className="grid gap-3 sm:grid-cols-2">
          {offerings.map((offering) => (
            <li key={offering.id} className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface">
              <Link href={`/teacher/offerings/${offering.id}`} className="flex grow flex-col gap-1 p-4 hover:bg-tint">
                <span className="font-bold">{offering.subject}</span>
                <span className="text-sm text-muted">
                  {texts.semester[offering.semester]} · <bdi dir="ltr">{offering.year}</bdi>
                </span>
                {offering.classes.map((row, index) => (
                  <span key={index} className="text-sm">
                    {row.name} · {texts.studyYear[row.studyYear]}
                  </span>
                ))}
                <span className="text-sm">{fillText(texts.pages.studentCount, { count: offering.students })}</span>
              </Link>
              <div className="border-t border-line p-4">
                <BookButtons book={bookOf(offering.subject, offering.year)} />
              </div>
            </li>
          ))}
        </ul>
        <Pagination page={page} pages={pages} href={(number) => `/teacher/offerings?page=${number}`} />
      </main>
    </>
  )
}

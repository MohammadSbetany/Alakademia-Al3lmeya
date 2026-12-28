import type { Metadata } from 'next'
import { AdminLectureCard } from '@/components/lectures/AdminLectureCard'
import { Navigation } from '@/components/layout/Navigation'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getMissingLectures } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.page.missing }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const texts = messages.lectures

export default async function MissingLecturesPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { items, page, pages, today } = await getMissingLectures(await searchParams)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/admin/lectures">{texts.new.toLectures}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{texts.page.missing}</h1>
        </div>
        {items.length === 0 && <EmptyNote text={texts.noLectures} hint={messages.emptyHint.missing} />}
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((lecture) => (
            <li key={lecture.id}>
              <AdminLectureCard lecture={lecture} level="h2">
                {lecture.day === today && <p className="font-bold text-primary">{texts.teacherUntilMidnight}</p>}
              </AdminLectureCard>
            </li>
          ))}
        </ul>
        <Pagination page={page} pages={pages} href={(number) => `/admin/lectures/missing?page=${number}`} />
      </main>
    </>
  )
}

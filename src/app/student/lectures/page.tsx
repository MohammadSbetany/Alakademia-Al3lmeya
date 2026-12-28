import type { Metadata } from 'next'
import { LectureCard } from '@/components/lectures/LectureCard'
import { statusText } from '@/components/lectures/AttendanceList'
import { Navigation } from '@/components/layout/Navigation'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getStudentLectures } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.page.mine }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const texts = messages.lectures

/** A cancelled lecture of today has both words (10.1, 10.2) */
function badgeOf({ cancelled, day }: { cancelled: boolean; day: string }, today: string) {
  const words = [day === today && texts.page.today, cancelled && texts.state.CANCELLED].filter(Boolean)
  return words.length > 0 ? { text: words.join(' · '), positive: !cancelled } : undefined
}

export default async function StudentLecturesPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  const { items, page, pages, today } = await getStudentLectures(user.id, await searchParams)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <div>
          <h1 className="text-2xl font-bold">{texts.page.mine}</h1>
          <div className="-ms-3">
            <TextLink href="/student/attendance">{texts.page.attendance}</TextLink>
          </div>
        </div>
        {items.length === 0 && <EmptyNote text={texts.noNextLectures} hint={messages.emptyHint.ownLectures} />}
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((lecture, index) => (
            // Students get no ID of a lecture
            <li key={index}>
              <LectureCard
                title={lecture.subject}
                level="h2"
                slot={lecture}
                badge={badgeOf(lecture, today)}
              >
                {/* 10.8: a status that is recorded while the lecture runs */}
                {lecture.status && <p className="font-bold">{statusText(lecture.status)}</p>}
              </LectureCard>
            </li>
          ))}
        </ul>
        <Pagination page={page} pages={pages} href={(number) => `/student/lectures?page=${number}`} />
      </main>
    </>
  )
}

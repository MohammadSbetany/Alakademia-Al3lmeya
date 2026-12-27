import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { OfferingStudents } from '@/components/academics/OfferingStudents'
import { BookButtons } from '@/components/books/BookButtons'
import { LectureCard } from '@/components/lectures/LectureCard'
import { Navigation } from '@/components/layout/Navigation'
import { Pagination } from '@/components/ui/Pagination'
import { TextLink } from '@/components/ui/TextLink'
import { getTeacherOffering } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { bookFinder } from '@/lib/books'
import { messages } from '@/lib/i18n'
import { getTeacherOfferingLectures } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.academics.page.myOfferings }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const texts = messages.academics

export default async function TeacherOfferingPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const query = await searchParams
  const offering = await getTeacherOffering(user.id, (await params).id, query)
  // A wrong ID and the offering of another teacher give the same answer (20.4)
  if (!offering) redirect('/403')
  const studentIds = offering.students.map((student) => student.id)
  const found = await getTeacherOfferingLectures(user.id, offering.id, studentIds, query)
  if (!found) redirect('/403')
  const { lectures, counts } = found
  // The address of the lectures keeps what the list of students shows
  const href = (number: number) =>
    `/teacher/offerings/${offering.id}?${new URLSearchParams({
      ...(offering.search && { q: offering.search }),
      ...(offering.classId && { class: offering.classId }),
      page: String(offering.page),
      lectures: String(number),
    })}`
  const bookOf = await bookFinder(user)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/teacher/offerings">{texts.pages.toOfferings}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{offering.subject}</h1>
          <p className="text-muted">
            {texts.semester[offering.semester]} · <bdi dir="ltr">{offering.year}</bdi>
          </p>
        </div>
        <BookButtons book={bookOf(offering.subject, offering.year)} />
        <OfferingStudents offering={offering} counts={counts} lecturePage={lectures.page} />
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">{messages.lectures.page.lectures}</h2>
          {lectures.items.length === 0 && <p className="text-muted">{messages.lectures.noLectures}</p>}
          <ul className="grid gap-3 sm:grid-cols-2">
            {lectures.items.map((lecture) => (
              <li key={lecture.id}>
                <LectureCard
                  title={offering.subject}
                  href={`/teacher/lectures/${lecture.id}`}
                  slot={lecture}
                  badge={{ text: messages.lectures.state[lecture.state], positive: lecture.state === 'RECORDED' }}
                  lines={[lecture.classes.join(messages.ui.listSeparator)]}
                />
              </li>
            ))}
          </ul>
          <Pagination page={lectures.page} pages={lectures.pages} href={href} />
        </section>
      </main>
    </>
  )
}

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { OfferingStudents } from '@/components/academics/OfferingStudents'
import { BookButtons } from '@/components/books/BookButtons'
import { OfferingExams } from '@/components/exams/OfferingExams'
import { LectureCard } from '@/components/lectures/LectureCard'
import { Navigation } from '@/components/layout/Navigation'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { TextLink } from '@/components/ui/TextLink'
import { getTeacherOffering } from '@/lib/academics'
import { readOfferingSearch } from '@/lib/accounts/search-cookie'
import { requireAuth, requireRole } from '@/lib/auth'
import { bookFinder } from '@/lib/books'
import { oneState } from '@/lib/db/one-state'
import { teacherGrades } from '@/lib/db/queries/grade-pages'
import { getOfferingExams } from '@/lib/exams'
import { messages } from '@/lib/i18n'
import { getTeacherOfferingLectures } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.tab.offering }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const texts = messages.academics

export default async function TeacherOfferingPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const query = await searchParams
  const { id } = await params
  const offering = await getTeacherOffering(user.id, id, query, await readOfferingSearch(id))
  // A wrong ID and the offering of another teacher give the same answer (20.4)
  if (!offering) redirect('/403')
  const studentIds = offering.students.map((student) => student.id)
  const found = await getTeacherOfferingLectures(user.id, offering.id, studentIds, query)
  if (!found) redirect('/403')
  const { lectures, counts } = found
  const grades = await oneState((tx) => teacherGrades(tx, user.id, offering.id, studentIds, new Date()))
  const exams = await getOfferingExams({ id: user.id, role: 'TEACHER' }, offering.id, query)
  // The address of each list keeps what the list of students shows, and the page of the other list
  const href = (ofLectures: number, ofExams: number) =>
    `/teacher/offerings/${offering.id}?${new URLSearchParams({
      ...(offering.classId && { class: offering.classId }),
      page: String(offering.page),
      lectures: String(ofLectures),
      ...(ofExams > 1 && { exams: String(ofExams) }),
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
        {/* 2.3: the bank of the subject */}
        <div className="flex flex-col gap-3 sm:flex-row">
          <ButtonLink
            href={`/teacher/question-bank/${offering.subjectId}`}
            variant="secondary"
            // The header of a computer has a link with the same words, to all banks
            label={`${messages.questionBank.title}: ${offering.subject}`}
          >
            {messages.questionBank.title}
          </ButtonLink>
          <ButtonLink href={`/teacher/offerings/${offering.id}/activities`} variant="secondary">
            {messages.grades.activitiesTitle}
          </ButtonLink>
          <ButtonLink href={`/teacher/offerings/${offering.id}/recitations`} variant="secondary">
            {messages.semesterRecitation.title}
          </ButtonLink>
          <ButtonLink href={`/teacher/offerings/${offering.id}/sheet`} variant="secondary">
            {messages.lectures.sheet.title}
          </ButtonLink>
        </div>
        <OfferingExams area="teacher" offeringId={offering.id} exams={exams} href={(number) => href(lectures.page, number)} />
        <OfferingStudents offering={offering} counts={counts} grades={grades} lecturePage={lectures.page} examPage={exams.page} />
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">{messages.lectures.page.lectures}</h2>
          {lectures.items.length === 0 && <EmptyNote text={messages.lectures.noLectures} hint={messages.emptyHint.adminAddsLectures} />}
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
          <Pagination page={lectures.page} pages={lectures.pages} href={(number) => href(number, exams.page)} />
        </section>
      </main>
    </>
  )
}

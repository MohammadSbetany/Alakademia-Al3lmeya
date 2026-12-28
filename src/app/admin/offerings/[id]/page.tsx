import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ClassName } from '@/components/academics/ClassName'
import { OfferingTeachers } from '@/components/academics/OfferingTeachers'
import { OfferingExams } from '@/components/exams/OfferingExams'
import { GradesTable } from '@/components/grades/GradesTable'
import { PercentageList } from '@/components/grades/PercentageList'
import { Navigation } from '@/components/layout/Navigation'
import { AdminLectureCard } from '@/components/lectures/AdminLectureCard'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Link } from '@/components/ui/Link'
import { Pagination } from '@/components/ui/Pagination'
import { TextLink } from '@/components/ui/TextLink'
import { getOfferingPage, pageNumber } from '@/lib/academics'
import { readTeacherSearch } from '@/lib/accounts'
import { requireAuth, requireRole } from '@/lib/auth'
import { oneState } from '@/lib/db/one-state'
import { adminGrades } from '@/lib/db/queries/grade-pages'
import { getOfferingExams } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'
import { getAdminOfferingLectures } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.academics.pages.offeringPage }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function OfferingPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const search = await readTeacherSearch()
  const query = await searchParams
  const offering = await getOfferingPage((await params).id, search)
  const grades = offering && (await oneState((tx) => adminGrades(tx, offering.id, pageNumber.parse(query.page), new Date())))
  if (!grades) notFound()
  const { id, subject, semester, yearId, year, classes } = offering
  const { percentages, students, page, pages } = grades
  const { lectures, counts } = await getAdminOfferingLectures(id, students.map(({ row }) => row.studentId), query)
  const exams = await getOfferingExams({ id: user.id, role: 'ADMIN' }, id, query)
  // Each list keeps its page when another one is turned
  const href = (students: number, ofLectures: number, ofExams: number) =>
    `/admin/offerings/${id}?${new URLSearchParams({
      page: String(students),
      ...(ofLectures > 1 && { lectures: String(ofLectures) }),
      ...(ofExams > 1 && { exams: String(ofExams) }),
    })}`
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/admin/classes">{texts.pages.toClasses}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{subject}</h1>
          <p className="text-muted">
            {texts.semester[semester]} · <bdi dir="ltr">{year}</bdi>
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={`/admin/offerings/${id}/lectures/add`} variant="secondary">
            {messages.lectures.action.add}
          </ButtonLink>
          <ButtonLink href={`/admin/offerings/${id}/lectures/weekly`} variant="secondary">
            {messages.lectures.action.addWeekly}
          </ButtonLink>
          <ButtonLink href={`/admin/offerings/${id}/sheet`} variant="secondary">
            {messages.lectures.sheet.title}
          </ButtonLink>
        </div>
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">{texts.new.classes}</h2>
          {classes.length === 0 && <p className="text-muted">{texts.pages.offeringNoClass}</p>}
          <ul className="grid gap-3 sm:grid-cols-2">
            {classes.map((row) => (
              <li key={row.id}>
                <Link
                  href={`/admin/classes/${row.id}`}
                  className="flex min-h-11 rounded-xl border border-line bg-surface p-4 hover:bg-tint"
                >
                  <ClassName of={row} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <OfferingTeachers
          key={id}
          id={id}
          teachers={offering.teachers}
          ended={offering.ended}
          choices={offering.choices}
          today={offering.today}
          search={search}
        />
        <OfferingExams area="admin" offeringId={id} exams={exams} href={(number) => href(page, lectures.page, number)} />
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">{messages.grades.percentages}</h2>
          <PercentageList of={percentages} />
          <div>
            <ButtonLink href={`/admin/offerings/${id}/percentages`} variant="secondary">
              {messages.grades.editPercentages}
            </ButtonLink>
          </div>
        </section>
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">{messages.grades.studentsAndGrades}</h2>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href={`/admin/offerings/${id}/activities`} variant="secondary">
              {messages.grades.activitiesGrades}
            </ButtonLink>
            <ButtonLink href={`/admin/grades/release?${new URLSearchParams({ year: yearId, semester })}`} variant="secondary">
              {messages.grades.release}
            </ButtonLink>
          </div>
          {students.length === 0 && <EmptyNote text={texts.new.noStudentsInOffering} hint={messages.emptyHint.offeringStudents} />}
          <GradesTable
            rows={students.map((student) => ({
              ...student,
              href: `/admin/grades/enrollments/${student.row.enrollmentId}`,
              line: fillText(messages.lectures.totals, counts[student.row.studentId]),
            }))}
          />
          <Pagination page={page} pages={pages} href={(number) => href(number, lectures.page, exams.page)} />
        </section>
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">{messages.lectures.page.lectures}</h2>
          {lectures.items.length === 0 && <EmptyNote text={messages.lectures.noLectures} hint={messages.emptyHint.offeringLectures} />}
          <ul className="grid gap-3 sm:grid-cols-2">
            {lectures.items.map((lecture) => (
              <li key={lecture.id}>
                <AdminLectureCard lecture={lecture} />
              </li>
            ))}
          </ul>
          <Pagination page={lectures.page} pages={lectures.pages} href={(number) => href(page, number, exams.page)} />
        </section>
      </main>
    </>
  )
}

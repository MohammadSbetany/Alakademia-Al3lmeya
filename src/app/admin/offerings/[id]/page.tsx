import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ClassName } from '@/components/academics/ClassName'
import { OfferingTeachers } from '@/components/academics/OfferingTeachers'
import { OfferingExams } from '@/components/exams/OfferingExams'
import { Navigation } from '@/components/layout/Navigation'
import { AdminLectureCard } from '@/components/lectures/AdminLectureCard'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { Pagination } from '@/components/ui/Pagination'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import { getOfferingPage } from '@/lib/academics'
import { readTeacherSearch } from '@/lib/accounts'
import { requireAuth, requireRole } from '@/lib/auth'
import { getOfferingExams } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'
import { getAdminOfferingLectures } from '@/lib/lectures'
import Link from 'next/link'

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
  const offering = await getOfferingPage((await params).id, query, search)
  if (!offering) notFound()
  const { id, subject, semester, year, classes, students, page, pages } = offering
  const { lectures, counts } = await getAdminOfferingLectures(id, students.map((student) => student.id), query)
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
          <h2 className="text-xl font-bold">{texts.pages.students}</h2>
          {students.length === 0 && <p className="text-muted">{texts.new.noStudentsInOffering}</p>}
          <ul className="grid gap-2 sm:grid-cols-2">
            {students.map((student) => (
              <li
                key={student.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-line bg-surface p-3"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="font-bold">{student.name}</span>
                  <span className="text-sm text-muted">{student.className}</span>
                  <span className="text-sm">{fillText(messages.lectures.totals, counts[student.id])}</span>
                </span>
                {!student.active && <StatusBadge tone="neutral">{texts.inactive}</StatusBadge>}
              </li>
            ))}
          </ul>
          <Pagination page={page} pages={pages} href={(number) => href(number, lectures.page, exams.page)} />
        </section>
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">{messages.lectures.page.lectures}</h2>
          {lectures.items.length === 0 && <p className="text-muted">{messages.lectures.noLectures}</p>}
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

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { ClassPeriod } from '@/components/academics/ClassName'
import { StatusLabel } from '@/components/academics/MembershipStatus'
import { BookButtons } from '@/components/books/BookButtons'
import { GradeCard, StudentGradeBody } from '@/components/grades/GradeCard'
import { Navigation } from '@/components/layout/Navigation'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { TextLink } from '@/components/ui/TextLink'
import { getStudentClass, getStudentClassOfferings } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { bookFinder } from '@/lib/books'
import { oneState } from '@/lib/db/one-state'
import { gradesInClass } from '@/lib/db/queries/student-grades'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.tab.class }

type Props = { params: Promise<{ id: string }> }

const texts = messages.academics

export default async function StudentClassPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  const found = await getStudentClass(user.id, (await params).id)
  // A wrong ID and the class of another student give the same answer (20.4)
  if (!found) redirect('/403')
  const offerings = await getStudentClassOfferings(user.id, found.id)
  // The semester only tells apart a subject that the class has in both
  const twice = (subject: string) => offerings.filter((row) => row.subject === subject).length > 1
  const bookOf = await bookFinder(user)
  // 12.6: what the student got here, also when a repeat replaced it
  const grades = await oneState((tx) => gradesInClass(tx, user.id, found.id, new Date()))
  const gradedTwice = (subject: string) => grades.filter((row) => row.subject === subject).length > 1

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/student/classes">{texts.pages.toMyClasses}</TextLink>
          </div>
          <div className="flex items-start justify-between gap-2">
            <h1 className="min-w-0 text-2xl font-bold">{found.name}</h1>
            <StatusLabel status={found.label} />
          </div>
          <p className="text-muted">
            <ClassPeriod studyYear={found.studyYear} year={{ id: '', name: found.year }} />
          </p>
        </div>
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">{texts.pages.subjects}</h2>
          {offerings.length === 0 && <EmptyNote text={texts.new.noSubjects} hint={messages.emptyHint.adminAddsSubjects} />}
          <ul className="grid gap-2 lg:grid-cols-2 lg:gap-3">
            {offerings.map(({ offeringId, subject, semester }) => (
              <li key={offeringId} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
                <span className="font-bold">
                  {subject}
                  {twice(subject) && ` · ${texts.semester[semester]}`}
                </span>
                <span className="-ms-3">
                  <TextLink
                    href={`/student/attendance?class=${found.id}&offering=${offeringId}`}
                    label={`${messages.lectures.page.attendance}: ${subject}`}
                  >
                    {messages.lectures.page.attendance}
                  </TextLink>
                </span>
                <BookButtons book={bookOf(subject, found.year)} />
              </li>
            ))}
          </ul>
        </section>
        {grades.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-xl font-bold">{messages.grades.inClass}</h2>
            <ul className="grid gap-2 lg:grid-cols-2 lg:gap-3">
              {grades.map((row, index) => (
                <GradeCard key={index} subject={row.subject} detail={gradedTwice(row.subject) ? texts.semester[row.semester] : null} level={3}>
                  <StudentGradeBody view={row.view} />
                </GradeCard>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  )
}

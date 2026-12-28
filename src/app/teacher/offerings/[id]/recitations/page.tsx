import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { SemesterRecitationForm } from '@/components/grades/SemesterRecitationForm'
import { Navigation } from '@/components/layout/Navigation'
import { BUTTON, VARIANTS } from '@/components/ui/button-style'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Link } from '@/components/ui/Link'
import { TextLink } from '@/components/ui/TextLink'
import { hebronDay } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { oneState } from '@/lib/db/one-state'
import { teacherRecitations } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.semesterRecitation.title }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const texts = messages.semesterRecitation

export default async function TeacherRecitationsPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const now = new Date()
  const { id } = await params
  const found = await oneState((tx) => teacherRecitations(tx, user.id, id, now))
  // A wrong ID and the offering of another teacher give the same answer (14.3)
  if (!found) redirect('/403')
  const { offering, started, groups, withoutClass } = found
  const asked = (await searchParams).class
  // Only a class of this list can be opened
  const group = groups.find((g) => g.classId === asked) ?? groups[0]

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/teacher/offerings/${offering.id}`}>{messages.grades.toOffering}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{texts.title}</h1>
          <p className="text-muted">
            {offering.subject} · {messages.academics.semester[offering.semester]} · <bdi dir="ltr">{offering.year}</bdi>
          </p>
        </div>
        {groups.length > 1 && (
          <ul className="flex flex-wrap gap-2">
            {groups.map((g) => (
              <li key={g.classId}>
                <Link
                  href={`/teacher/offerings/${offering.id}/recitations?class=${g.classId}`}
                  aria-current={g === group ? 'page' : undefined}
                  className={`${BUTTON} ${g === group ? VARIANTS.primary : VARIANTS.secondary}`}
                >
                  {g.className}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {groups.length === 1 && <h2 className="text-lg font-bold">{group.className}</h2>}
        {!started && <p>{texts.notStarted}</p>}
        {!group && withoutClass.length === 0 && (
          <EmptyNote text={messages.academics.new.noStudentsInOffering} hint={messages.emptyHint.adminAddsStudents} />
        )}
        {started && group && (
          <SemesterRecitationForm
            key={group.classId}
            classId={group.classId}
            semester={offering.semester}
            today={hebronDay(now)}
            hizb={group.hizb}
            hizbHint={messages.emptyHint.adminSetsHizb}
            students={group.students}
          />
        )}
        {withoutClass.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-bold">{texts.noMainClass}</h2>
            <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
              {withoutClass.map((student) => (
                <li key={student.id} className="break-words px-3 py-2">
                  {student.name}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  )
}

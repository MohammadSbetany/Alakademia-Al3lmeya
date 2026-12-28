import type { Metadata } from 'next'
import { RequiredHizbForm } from '@/components/grades/RequiredHizbForm'
import { SemesterRecitationForm } from '@/components/grades/SemesterRecitationForm'
import { SemesterRecitationHistory } from '@/components/grades/SemesterRecitationHistory'
import { Navigation } from '@/components/layout/Navigation'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Select } from '@/components/ui/Select'
import { getClassList, hebronDay } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { oneState } from '@/lib/db/one-state'
import { findClasses } from '@/lib/db/queries/academic-lists'
import { adminRecitations } from '@/lib/db/queries/grade-pages'
import { allRequiredHizb } from '@/lib/db/queries/semester-recitations'
import { fillText, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.semesterRecitation.title }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const texts = messages.semesterRecitation
const academics = messages.academics
const STUDY_YEARS = [1, 2, 3, 4] as const
const SEMESTERS = ['FIRST', 'SECOND'] as const

export default async function AdminRecitationsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const query = await searchParams
  const now = new Date()
  const today = hebronDay(now)
  const semester = query.semester === 'SECOND' ? 'SECOND' : 'FIRST'
  // The current year, if none or a wrong one is asked for
  const { years, academicYearId } = await getClassList({ year: query.year })
  const classes = academicYearId ? await findClasses(db, { academicYearId }, { skip: 0, take: 500 }) : []
  const chosen = classes.find((row) => row.id === query.class)
  const found = chosen ? await oneState((tx) => adminRecitations(tx, chosen.id, semester, now)) : null
  const required = await allRequiredHizb(db)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{texts.title}</h1>
        <details className="rounded-xl border border-line bg-surface px-4 py-2">
          <summary className="min-h-11 cursor-pointer content-center font-bold">{texts.requiredTitle}</summary>
          <p className="text-sm text-muted">{texts.requiredHint}</p>
          <div className="flex flex-col gap-3 py-3">
            {STUDY_YEARS.flatMap((studyYear) =>
              SEMESTERS.map((half) => {
                const numbers = required.find((r) => r.studyYear === studyYear && r.semester === half)?.numbers ?? []
                return <RequiredHizbForm key={`${studyYear} ${half}`} studyYear={studyYear} semester={half} numbers={numbers} />
              })
            )}
          </div>
        </details>
        {academicYearId ? (
          <form
            // New fields for another filter, because a <select> does not follow a new defaultValue
            key={`${academicYearId} ${semester} ${chosen?.id}`}
            className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
          >
            <Select label={academics.pages.year} name="year" defaultValue={academicYearId} options={years.map((y) => ({ value: y.id, label: y.name }))} />
            <Select
              label={academics.pages.semester}
              name="semester"
              defaultValue={semester}
              options={SEMESTERS.map((value) => ({ value, label: academics.semester[value] }))}
            />
            <Select
              label={messages.lectures.new.classLabel}
              name="class"
              defaultValue={chosen?.id ?? ''}
              options={[{ value: '', label: texts.chooseClass }, ...classes.map((row) => ({ value: row.id, label: row.name }))]}
            />
            <Button type="submit" className="justify-self-start">{academics.pages.show}</Button>
          </form>
        ) : (
          <EmptyNote text={academics.new.noYears} hint={messages.emptyHint.yearFirst} href="/admin/academic-years" link={academics.new.academicYears} />
        )}
        {academicYearId && classes.length === 0 && (
          <EmptyNote
            text={academics.new.noClassesYet} hint={messages.emptyHint.recitationClass}
            href="/admin/classes/create" link={academics.pages.createClass}
          />
        )}
        {found && (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-bold">
              {found.className} · {academics.semester[found.semester]}
            </h2>
            {!found.started && <p>{texts.notStarted}</p>}
            {found.started && (
              <SemesterRecitationForm
                key={`${found.classId} ${found.semester}`}
                classId={found.classId}
                semester={found.semester}
                today={today}
                hizb={found.hizb}
                hizbHint={fillText(messages.emptyHint.hizb, { title: texts.requiredTitle })}
                students={found.students.map(({ id, name, recorded }) => ({ id, name, recorded }))}
                below={Object.fromEntries(
                  found.students.map((s) => [s.id, <SemesterRecitationHistory key={s.id} name={s.name} entries={s.entries} today={today} />])
                )}
              />
            )}
          </section>
        )}
      </main>
    </>
  )
}

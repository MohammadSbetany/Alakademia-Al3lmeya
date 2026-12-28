import type { Metadata } from 'next'
import { GradeCard, StudentGradeBody } from '@/components/grades/GradeCard'
import { Navigation } from '@/components/layout/Navigation'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Icon } from '@/components/ui/Icon'
import { requireAuth, requireRole } from '@/lib/auth'
import { oneState } from '@/lib/db/one-state'
import { myGrades } from '@/lib/db/queries/student-grades'
import type { MyGrades, StudentSubject, SubjectOnPage } from '@/lib/grades/student-view'
import { fillText, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.grades.title }

const texts = messages.grades
const { studyYear: yearNames, semester: semesterNames } = messages.academics

type Year = MyGrades['years'][number]
type Semester = Year['semesters'][number]

const hasGrade = (view: StudentSubject | null | undefined) =>
  !!view && view.state !== 'MOVED' && (view.grade !== null || view.parts.some((part) => part.grade !== null))

function Subject({ row }: { row: SubjectOnPage }) {
  return (
    <GradeCard subject={row.subject} detail={row.className} badge={row.repeated ? texts.repeated : null} level={4}>
      <StudentGradeBody view={row.view} />
      {/* 9.3: a repeat without a final grade stands below the older grade, which still counts */}
      {row.newer && (
        <div className="flex flex-col gap-2 border-t border-line pt-2">
          <p className="font-bold break-words">
            {texts.repeated} · {row.newer.className}
          </p>
          <StudentGradeBody view={row.newer.view} />
        </div>
      )}
      {row.earlier.length > 0 && (
        <details className="border-t border-line">
          <summary className="min-h-11 cursor-pointer content-center rounded-lg font-bold">{texts.earlier}</summary>
          <ul className="flex flex-col gap-3">
            {row.earlier.map((old, index) => (
              <li key={index} className="flex flex-col gap-2">
                <p className="text-sm break-words text-muted">
                  {old.className} · <bdi dir="ltr">{old.year}</bdi>
                </p>
                <StudentGradeBody view={old.view} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </GradeCard>
  )
}

/** 9.6, 9.7: words before the first final grade, because "partial" or "0 of 1" looks like a grade of zero */
const NoAverage = () => <span className="text-sm text-muted">{texts.partNone}</span>

function SemesterSection({ semester: s }: { semester: Semester }) {
  return (
    <div className="flex flex-col gap-2">
      <div>
        <h3 className="text-lg font-bold">{semesterNames[s.semester]}</h3>
        {s.of > 0 && (
          <p>
            {texts.semesterGrade}: {s.grade === null ? <NoAverage /> : <bdi className="font-bold">{s.grade}</bdi>}
          </p>
        )}
        {s.grade !== null && s.counted < s.of && (
          <p className="text-sm text-muted">{fillText(texts.partialSemester, { count: s.counted, total: s.of })}</p>
        )}
      </div>
      {s.subjects.length > 0 && (
        <ul className="grid gap-2 lg:grid-cols-2 lg:gap-3">
          {s.subjects.map((row, index) => (
            <Subject key={index} row={row} />
          ))}
        </ul>
      )}
      {s.recitation && (
        <div className="flex items-start gap-3 rounded-xl border border-line bg-surface p-4">
          <span className="rounded-full bg-tint p-2 text-primary">
            <Icon name="books" className="size-5" />
          </span>
          <div className="min-w-0 self-center">
            {s.recitation.length === 0 && (
              <p>
                {messages.semesterRecitation.title}: {messages.semesterRecitation.none}
              </p>
            )}
            {s.recitation.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default async function StudentGradesPage() {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  // The student comes only from the session (14.7)
  const page = await oneState((tx) => myGrades(tx, user.id, new Date()))
  const subjects = page.years.flatMap((year) => year.semesters.flatMap((semester) => semester.subjects))
  const empty = !subjects.some((row) => [row.view, row.newer?.view, ...row.earlier.map((old) => old.view)].some(hasGrade))

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <h1 className="text-2xl font-bold">{texts.title}</h1>
        {empty && <EmptyNote text={texts.none} hint={messages.emptyHint.ownGrades} />}
        {subjects.length > 0 && (
          <section className="flex items-start gap-3 rounded-xl border border-line bg-surface p-4">
            <span className="rounded-full bg-tint p-3 text-primary">
              <Icon name="grades" />
            </span>
            <div className="min-w-0 self-center">
              <h2 className="text-xl font-bold">
                {texts.overall}
                {page.overall !== null && (
                  <>
                    : <bdi>{page.overall}</bdi>
                  </>
                )}
              </h2>
              <p className="text-sm text-muted">
                {page.overall === null
                  ? texts.overallLater
                  : fillText(texts.overallYears, {
                      years: page.finishedYears.map((n) => yearNames[n as keyof typeof yearNames]).join(messages.ui.listSeparator),
                    })}
              </p>
            </div>
          </section>
        )}
        {page.years.map((year) => (
          <section key={year.studyYear} className="flex flex-col gap-4">
            <div className="border-b border-line pb-1">
              <h2 className="text-xl font-bold">{yearNames[year.studyYear as keyof typeof yearNames]}</h2>
              {(year.grade !== null || year.partial) && (
                <p>
                  {texts.yearGrade}: {year.grade === null ? <NoAverage /> : <bdi className="font-bold">{year.grade}</bdi>}{' '}
                  {year.grade !== null && year.partial && <span className="text-sm text-muted">{texts.partialAverage}</span>}
                </p>
              )}
              {year.onlySemester && (
                <p className="text-sm text-muted">{fillText(texts.onlySemester, { semester: semesterNames[year.onlySemester] })}</p>
              )}
            </div>
            {year.semesters.map((semester) => (
              <SemesterSection key={semester.semester} semester={semester} />
            ))}
          </section>
        ))}
      </main>
    </>
  )
}

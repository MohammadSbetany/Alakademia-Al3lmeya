import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { DateRange, dayText } from '@/components/academics/DateRange'
import { recordGradeAddress } from '@/components/academics/record-address'
import { EndRelease } from '@/components/grades/EndRelease'
import { SubjectGrade, sourceText } from '@/components/grades/GradesTable'
import { PartActions } from '@/components/grades/PartActions'
import { Navigation } from '@/components/layout/Navigation'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { oneState } from '@/lib/db/one-state'
import { enrollmentPage, type DetailPart, type EnrollmentPage } from '@/lib/db/queries/grade-pages'
import { fillText, formatDateTime, messages } from '@/lib/i18n'

const texts = messages.grades

export const metadata: Metadata = { title: texts.subjectGrade }

/** 13.4: one student in one offering, with the source, person and time of each grade and all earlier values */
export default async function EnrollmentGradesPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { id } = await params
  const page = await oneState((tx) => enrollmentPage(tx, id, new Date()))
  if (!page) notFound()
  const { offering, student, movedFrom, row, parts, releases } = page

  return (
    <>
      <Navigation user={user} />
      <main className="page-3xl flex flex-col gap-6 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/admin/offerings/${offering.id}`}>{texts.toOffering}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{student.name}</h1>
          {!student.active && <StatusBadge tone="neutral">{messages.academics.inactive}</StatusBadge>}
          <p>
            {offering.subject} · {messages.academics.semester[offering.semester]} · <bdi dir="ltr">{offering.year}</bdi>
          </p>
          <p className="text-muted">{page.className}</p>
          <p className="text-muted">
            {page.endedOn ? (
              <DateRange from={page.startedOn} to={page.endedOn} />
            ) : (
              fillText(messages.academics.pages.since, { date: dayText(page.startedOn) })
            )}
          </p>
          <div className="-ms-3 flex flex-wrap">
            <TextLink href={recordGradeAddress(student.id, page.id)}>{messages.academics.pages.record}</TextLink>
            {movedFrom && (
              <TextLink href={`/admin/grades/enrollments/${movedFrom.id}`}>{fillText(texts.movedFrom, { class: movedFrom.className })}</TextLink>
            )}
          </div>
        </div>

        <section className="flex flex-col gap-3">
          <h2 id="subject-grade" tabIndex={-1} className="text-xl font-bold">{texts.subjectGrade}</h2>
          <div className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
            <SubjectGrade row={row} />
            <Releases releases={releases} />
            <EndRelease enrollmentId={page.id} released={row.released} />
          </div>
        </section>

        {parts.map((part) => (
          <PartSection key={part.key} part={part} enrollmentId={page.id} canChange={row.state !== 'MISTAKE' && !part.notCounted} />
        ))}
      </main>
    </>
  )
}

function Releases({ releases }: Pick<EnrollmentPage, 'releases'>) {
  if (releases.length === 0) return null
  const events = releases.flatMap(({ releasedAt, releasedBy, endedAt, endedBy }) => [
    ...(endedAt ? [{ name: texts.endRelease, at: endedAt, by: endedBy }] : []),
    { name: texts.release, at: releasedAt, by: releasedBy },
  ])
  return (
    <ul className="divide-y divide-line border-t border-line">
      {events.map((event, index) => (
        <li key={index} className="py-2">
          <p>{event.name}</p>
          <By {...event} />
        </li>
      ))}
    </ul>
  )
}

function PartSection({ part, enrollmentId, canChange }: { part: DetailPart; enrollmentId: string; canChange: boolean }) {
  const { key, name, percentage, entered, entry, result, history } = part
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-bold">
          {name} <bdi dir="ltr" className="text-sm font-normal text-muted">{percentage}%</bdi>
        </h2>
        {part.notCounted && <p className="text-muted">{texts.notCounted}</p>}
        <GradeNow part={part} />
      </div>
      {canChange && (
        <PartActions enrollmentId={enrollmentId} part={{ key, name, percentage, entered, entry, result }}>
          <GradeNow part={part} />
        </PartActions>
      )}
      {history.length > 0 && (
        <div className="border-t border-line pt-3">
          <h3 className="font-bold">{texts.history}</h3>
          <ul className="divide-y divide-line">
            {history.map((event, index) => (
              <li key={index} className="py-2">
                <p>
                  {event.grade === null ? texts.cleared : <bdi className="font-bold">{event.grade}</bdi>}
                  {event.source && ` · ${texts.source[event.source]}`}
                </p>
                <By {...event} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/** The grade that counts with its source, and the exam result that stands behind it */
function GradeNow({ part }: { part: DetailPart }) {
  const { grade, percentage, points, examResult, notCounted } = part
  return (
    <>
      {grade === null ? (
        <p className="text-muted">{texts.noGrade}</p>
      ) : (
        <p>
          <bdi className="text-lg font-bold">{fillText(texts.outOf, { grade, max: notCounted ? '100' : percentage })}</bdi>
        </p>
      )}
      {grade !== null && (
        <p className="text-sm text-muted">
          {sourceText(part)}: <bdi>{points}</bdi>
        </p>
      )}
      {examResult && (
        <p className="rounded-lg bg-tint px-3 py-2 text-sm">
          {texts.source[examResult.source]}: <bdi>{examResult.points}</bdi>
        </p>
      )}
    </>
  )
}

function By({ by, at }: { by: string | null; at: Date }) {
  return (
    <p className="text-sm text-muted">
      {by && <bdi>{by}</bdi>}
      {by && ' · '}
      {formatDateTime(at)}
    </p>
  )
}

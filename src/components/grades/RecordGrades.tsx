import { SemesterRecitationHistory } from '@/components/grades/SemesterRecitationHistory'
import { Fold } from '@/components/ui/Fold'
import { TextLink } from '@/components/ui/TextLink'
import type { RecordGrades as Grades } from '@/lib/db/queries/grade-pages'
import type { AdminRow } from '@/lib/grades/staff-view'
import { fillText, messages } from '@/lib/i18n'
import { SubjectGrade, sourceText } from './GradesTable'

const texts = messages.grades
const academics = messages.academics

/** Where an enrollment was, by its ID. `open`: in a class that the page shows open */
export type EnrollmentPlaces = Record<string, { subject: string; className: string; open: boolean }>

type Props = { grades: Grades; places: EnrollmentPlaces; name: string; today: string }

/** 13.5: every grade, average, older result and semester recitation of one student, for admin only */
export function RecordGrades({ grades: { overall, finishedYears, years, rows, recitations }, places, name, today }: Props) {
  const listed = new Set(
    years.flatMap((y) => y.semesters.flatMap((s) => s.subjects.flatMap((x) => [x.countingId, x.latestId, ...x.earlierIds])))
  )
  // Ended early, a mistake or moved: in no average, but admin sees them too
  const others = Object.keys(rows).filter((id) => !listed.has(id))
  const enrollment = (id: string) => <Enrollment key={id} row={rows[id]} place={places[id]} />
  const isOpen = (id: string | null) => id !== null && places[id]?.open === true
  // One history for each semester
  const semesters = Map.groupBy(recitations, (x) => `${x.year} ${x.semester}`)

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-bold">{texts.recordTitle}</h2>
      {Object.keys(rows).length === 0 && <p className="text-muted">{texts.none}</p>}
      {Object.keys(rows).length > 0 && (
        <p className="rounded-lg bg-tint px-3 py-2 font-bold">
          {texts.overall}: {overall === null ? texts.overallLater : <bdi>{overall}</bdi>}
          {overall !== null && (
            <span className="block text-sm font-normal">
              {fillText(texts.overallYears, {
                years: finishedYears.map((y) => academics.studyYear[y as 1]).join(messages.ui.listSeparator),
              })}
            </span>
          )}
        </p>
      )}
      {years.map((year, i) => (
        <Fold
          key={year.studyYear}
          // The latest one, and a year with a subject of a class that is open above, for example a repeated one
          open={i === 0 || year.semesters.some((s) => s.subjects.some(({ countingId, latestId }) => isOpen(countingId) || isOpen(latestId)))}
          className="rounded-xl border border-line px-3 py-2"
          summary={
            <>
              <h3 className="text-lg font-bold">{academics.studyYear[year.studyYear as 1]}</h3>
              {year.grade !== null && (
                <p>
                  {texts.yearGrade}: <bdi className="font-bold">{year.grade}</bdi>
                  {year.partial && ` · ${texts.partialAverage}`}
                  {year.onlySemester && ` · ${fillText(texts.onlySemester, { semester: academics.semester[year.onlySemester] })}`}
                </p>
              )}
            </>
          }
        >
          <div className="flex flex-col gap-3 pt-2">
            {year.semesters.map((s) => (
              <div key={s.semester} className="flex flex-col gap-2">
                <h4 className="font-bold">{academics.semester[s.semester]}</h4>
                {s.grade !== null && (
                  <p className="text-sm">
                    {texts.semesterGrade}: <bdi className="font-bold">{s.grade}</bdi>
                    {s.counted < s.of && ` · ${fillText(texts.partialSemester, { count: s.counted, total: s.of })}`}
                  </p>
                )}
                <ul className="flex flex-col gap-3">
                  {s.subjects.map((subject) => (
                    <li key={subject.subject} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
                      <h5 className="font-bold">{subject.subject}</h5>
                      {subject.countingId === null && subject.latestId === null && <p className="text-muted">{texts.noGrade}</p>}
                      {subject.countingId && enrollment(subject.countingId)}
                      {/* A repeat without a final grade: the older one still counts */}
                      {subject.latestId && subject.latestId !== subject.countingId && enrollment(subject.latestId)}
                      {subject.earlierIds.length > 0 && (
                        <Fold summary={<span className="font-bold text-primary">{texts.earlier}</span>}>
                          <div className="flex flex-col gap-3">{subject.earlierIds.map(enrollment)}</div>
                        </Fold>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Fold>
      ))}
      {others.length > 0 && (
        <Fold
          className="rounded-xl border border-line bg-surface px-4 py-2"
          summary={<span className="font-bold text-primary">{texts.otherEnrollments}</span>}
        >
          <ul className="flex flex-col gap-3">
            {others.map((id) => (
              <li key={id} className="flex flex-col gap-2 border-t border-line pt-2">
                <p className="font-bold">{places[id]?.subject}</p>
                {enrollment(id)}
              </li>
            ))}
          </ul>
        </Fold>
      )}
      {recitations.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-lg font-bold">{messages.semesterRecitation.title}</h3>
          {[...semesters].map(([key, entries]) => (
            <div key={key}>
              <p>
                {academics.semester[entries[0].semester]} · <bdi dir="ltr">{entries[0].year}</bdi> · {entries[0].className}
              </p>
              <SemesterRecitationHistory name={name} entries={entries} today={today} />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/** One enrollment: where it was, its grade and its parts, with the way to their history */
function Enrollment({ row, place }: { row: AdminRow; place: EnrollmentPlaces[string] | undefined }) {
  return (
    <div id={`grade-${row.enrollmentId}`} className="flex flex-col gap-2">
      {place && <p className="text-sm text-muted">{place.className}</p>}
      <SubjectGrade row={row} />
      <dl className="divide-y divide-line border-t border-line text-sm">
        {row.parts.map((part) => {
          const source = part.source === 'ACTIVITIES' ? null : sourceText(part)
          return (
            <div key={part.key} className="flex items-start justify-between gap-3 py-2">
              <dt className="min-w-0">
                {part.name} <bdi dir="ltr" className="text-muted">{part.percentage}%</bdi>
                {part.notCounted && <span className="block text-muted">{texts.notCounted}</span>}
              </dt>
              <dd className="max-w-1/2 shrink-0 text-end">
                {part.grade === null ? <span className="text-muted">{texts.noGrade}</span> : <bdi className="font-bold">{part.grade}</bdi>}
                {part.grade !== null && source && <span className="block text-muted">{source}</span>}
              </dd>
            </div>
          )
        })}
      </dl>
      <div className="-ms-3">
        <TextLink href={`/admin/grades/enrollments/${row.enrollmentId}`}>
          {place ? fillText(texts.actionFor, { action: texts.history, part: place.subject }) : texts.history}
        </TextLink>
      </div>
    </div>
  )
}

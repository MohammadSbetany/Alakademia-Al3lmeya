import { BookButtons } from '@/components/books/BookButtons'
import { EmptyNote } from '@/components/ui/EmptyNote'
import type { getStudentSubjects } from '@/lib/academics'
import type { bookFinder } from '@/lib/books'
import { fillText, messages } from '@/lib/i18n'
import { dayText, DateRange } from './DateRange'

const texts = messages.academics

type Props = {
  data: NonNullable<Awaited<ReturnType<typeof getStudentSubjects>>>
  bookOf: Awaited<ReturnType<typeof bookFinder>>
}

/** The subjects of now by semester, the subjects left out and the year 3 recitation (19.8 to 19.12) */
export function StudentSubjects({ data: { semesters, leftOut, recitation }, bookOf }: Props) {
  return (
    <>
      {semesters.length === 0 && <EmptyNote text={texts.note.noCurrentSubjects} hint={messages.emptyHint.enrolled} />}
      {semesters.map((group) => (
        <section key={group.startsOn} className="flex flex-col gap-2">
          <div>
            <h2 className="text-xl font-bold">
              {texts.semester[group.semester]} · <bdi dir="ltr">{group.year}</bdi>
            </h2>
            <p className="text-sm text-muted">
              <DateRange from={group.startsOn} to={group.endsOn} />
            </p>
          </div>
          <ul className="grid gap-2 lg:grid-cols-2 lg:gap-3">
            {group.subjects.map((row) => (
              <li key={`${row.subject} ${row.className}`} className="rounded-xl border border-line bg-surface p-4">
                <p className="font-bold">{row.subject}</p>
                <p className="text-sm text-muted">{row.className}</p>
                {row.repeatOf && (
                  <p className="text-sm font-bold">
                    {texts.repeat} · {fillText(texts.pages.counted, { studyYear: texts.studyYear[row.repeatOf] })}
                  </p>
                )}
                <div className="mt-2">
                  <BookButtons book={bookOf(row.subject, group.year)} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {leftOut.length > 0 && (
        <section className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          <h2 className="text-xl font-bold">{texts.leftOut}</h2>
          <ul className="flex flex-col gap-1">
            {leftOut.map((row) => (
              <li key={`${row.subject} ${row.studyYear}`}>
                {row.subject} · {texts.studyYear[row.studyYear]}
              </li>
            ))}
          </ul>
        </section>
      )}
      {recitation && (
        <section className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          <h2 className="text-xl font-bold">{texts.recitation.title}</h2>
          <p>
            {fillText(texts.pages.endedBy, {
              what: texts.recitation[recitation.result],
              date: dayText(recitation.recitedOn),
            })}
          </p>
        </section>
      )}
    </>
  )
}

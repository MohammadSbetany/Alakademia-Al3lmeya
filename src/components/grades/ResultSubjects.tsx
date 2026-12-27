import type { ResultGrades, ResultSubject } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'
import { SubjectGrade } from './GradesTable'

const texts = messages.grades

/** 10.10: the subjects of one student with their grades, before admin records the year result */
export function ResultSubjects({ of: { subjects, failedBefore } }: { of: ResultGrades }) {
  return (
    <>
      <Subjects rows={subjects} />
      {failedBefore.length > 0 && (
        <div>
          <p className="text-sm font-bold text-danger">{texts.failedSubjects}</p>
          <Subjects rows={failedBefore} withYear />
        </div>
      )}
    </>
  )
}

function Subjects({ rows, withYear = false }: { rows: ResultSubject[]; withYear?: boolean }) {
  if (rows.length === 0) return null
  return (
    <ul className="divide-y divide-line border-y border-line">
      {rows.map((row) => (
        <li key={row.enrollmentId} className="flex items-start justify-between gap-3 py-2">
          <span className="min-w-0 break-words">
            {row.subject}
            <span className="block text-sm text-muted">
              {messages.academics.semester[row.semester]}
              {withYear && (
                <>
                  {' · '}
                  <bdi dir="ltr">{row.year}</bdi>
                </>
              )}
            </span>
          </span>
          <span className="max-w-3/5 shrink-0">
            <SubjectGrade row={row} />
          </span>
        </li>
      ))}
    </ul>
  )
}

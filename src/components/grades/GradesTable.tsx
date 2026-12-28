import type { ReactNode } from 'react'
import { Link } from '@/components/ui/Link'
import { StatusBadge } from '@/components/ui/StatusBadge'
import type { ShownRecitation } from '@/lib/db/queries/grade-pages'
import type { AdminPart, AdminRow, TeacherPart, TeacherRow } from '@/lib/grades/staff-view'
import { fillText, messages } from '@/lib/i18n'
import { RecitationText } from './RecitationText'

const texts = messages.grades

type Part = TeacherPart & Partial<Pick<AdminPart, 'source' | 'movedFrom'>>
export type GradesTableRow = {
  name: string
  active?: boolean
  className: string
  /** Opens the page of this student */
  href?: string
  /** Another line below the name, for example the attendance */
  line?: string
  row: Omit<TeacherRow, 'parts'> & { state?: AdminRow['state']; parts: Part[] }
  recitation: ShownRecitation
  /** Links below the name */
  links?: ReactNode
}

/** 8.5, 12.4, 13.4: where a grade comes from. A teacher has no `source`, and sees only "moved" and "not submitted" */
export function sourceText({ source, movedFrom, moved, notSubmitted }: Pick<Part, 'source' | 'movedFrom' | 'moved' | 'notSubmitted'>): string | null {
  if (movedFrom) return fillText(texts.movedFrom, { class: movedFrom })
  if (moved) return texts.moved
  if (notSubmitted) return texts.notSubmitted
  return source ? texts.source[source] : null
}

function PartGrade({ part }: { part: Part }) {
  // The name of the part says it already
  const source = part.source === 'ACTIVITIES' ? null : sourceText(part)
  return part.grade === null ? (
    <span className="text-sm text-muted">{texts.noGrade}</span>
  ) : (
    <>
      <bdi className="font-bold">{part.grade}</bdi>
      {source && <span className="block text-sm leading-snug text-muted">{source}</span>}
    </>
  )
}

/** The subject grade with its result and state, always as words */
export function SubjectGrade({ row }: { row: Pick<GradesTableRow['row'], 'grade' | 'passed' | 'released' | 'state'> }) {
  return (
    <span className="flex flex-col items-start gap-1">
      {row.grade === null ? (
        <span className="text-sm text-muted">{texts.noGrade}</span>
      ) : (
        <span className={row.released ? 'text-lg font-bold' : 'text-sm'}>{row.grade}</span>
      )}
      {row.passed !== null && (
        <span className="flex flex-wrap items-center gap-x-2">
          <StatusBadge tone={row.passed ? 'positive' : 'neutral'}>{row.passed ? texts.passed : texts.failed}</StatusBadge>
          <span className="text-sm text-muted">{texts.released}</span>
        </span>
      )}
      {row.state === 'READY' && <StatusBadge tone="neutral">{texts.readyFilter}</StatusBadge>}
      {row.state === 'ENDED' && <StatusBadge tone="neutral">{texts.ended}</StatusBadge>}
      {row.state === 'MISTAKE' && <StatusBadge tone="neutral">{messages.academics.status.MISTAKE}</StatusBadge>}
    </span>
  )
}

function Student({ name, active = true, className, href, line, links }: GradesTableRow) {
  return (
    <span className="flex min-w-0 flex-col items-start">
      {href ? (
        <Link href={href} className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4">
          {name}
        </Link>
      ) : (
        <span className="font-bold">{name}</span>
      )}
      {!active && <StatusBadge tone="neutral">{messages.academics.inactive}</StatusBadge>}
      <span className="text-sm text-muted">{className}</span>
      {line && <span className="text-sm text-muted">{line}</span>}
      {links}
    </span>
  )
}

const CELL = 'p-3 align-top text-start'

/** 13.1, 13.4: the students of one offering, so all have the same parts. Cards on a phone, a table from 768 px */
export function GradesTable({ rows }: { rows: GradesTableRow[] }) {
  if (rows.length === 0) return null
  const [{ row: { parts } }] = rows

  return (
    <>
      <ul className="flex flex-col gap-3 md:hidden">
        {rows.map((item) => (
          <li key={item.row.enrollmentId} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
            <Student {...item} />
            <SubjectGrade row={item.row} />
            <dl className="divide-y divide-line border-t border-line">
              {item.row.parts.map((part) => (
                <div key={part.key} className="flex items-start justify-between gap-3 py-2">
                  <dt className="min-w-0">
                    {part.name} <PartShare part={part} />
                  </dt>
                  <dd className="shrink-0 max-w-1/2 text-end">
                    <PartGrade part={part} />
                  </dd>
                </div>
              ))}
              <div className="flex items-start justify-between gap-3 py-2">
                <dt>{messages.semesterRecitation.title}</dt>
                <dd className="max-w-1/2 text-end">
                  <RecitationText of={item.recitation} />
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
      {/* Only an offering with many additional exams is wider than the page */}
      <div className="hidden overflow-x-auto rounded-xl border border-line bg-surface md:block">
        <table aria-label={messages.grades.studentsAndGrades} className="w-full border-collapse">
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className={CELL}>{texts.student}</th>
              {parts.map((part) => (
                <th key={part.key} scope="col" className={CELL}>
                  {part.name} <PartShare part={part} />
                </th>
              ))}
              <th scope="col" className={CELL}>{texts.subjectGrade}</th>
              <th scope="col" className={CELL}>{messages.semesterRecitation.title}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((item) => (
              <tr key={item.row.enrollmentId}>
                <th scope="row" className={`${CELL} max-w-64 min-w-44 font-normal`}>
                  <Student {...item} />
                </th>
                {item.row.parts.map((part) => (
                  <td key={part.key} className={CELL}>
                    <PartGrade part={part} />
                  </td>
                ))}
                <td className={`${CELL} min-w-48`}>
                  <SubjectGrade row={item.row} />
                </td>
                <td className={`${CELL} text-sm`}>
                  <RecitationText of={item.recitation} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

/** The percentage, and that the part does not count */
function PartShare({ part }: { part: Part }) {
  return (
    <span className="text-sm font-normal text-muted">
      <bdi dir="ltr">{part.percentage}%</bdi>
      {part.notCounted && <span className="block">{texts.notCounted}</span>}
    </span>
  )
}

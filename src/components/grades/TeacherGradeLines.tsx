import { StatusBadge } from '@/components/ui/StatusBadge'
import type { ShownRecitation, TeacherGrades } from '@/lib/db/queries/grade-pages'
import type { TeacherPart } from '@/lib/grades/staff-view'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.grades
const recitation = messages.semesterRecitation

/** Out of the percentage. A part with 0% shows its result out of 100 */
const gradeOf = ({ grade, percentage, notCounted }: TeacherPart) =>
  grade === null ? texts.noGrade : fillText(texts.outOf, { grade, max: notCounted ? '100' : percentage })
const notesOf = (part: TeacherPart) =>
  [part.notSubmitted && texts.notSubmitted, part.moved && texts.moved, part.notCounted && texts.notCounted].filter(Boolean)

function recitationText(found: ShownRecitation): string {
  if (found.state !== 'RECORDED') return found.state === 'NOT_NEEDED' ? recitation.noMainClass : `${recitation.title}: ${recitation.none}`
  return fillText(recitation.result, { numbers: found.hizb.join(messages.ui.listSeparator), result: recitation[found.result] })
}

/** The grades of one student as the teacher of the offering sees them (13.1). Only what teacherGrades() gives (13.3) */
export function TeacherGradeLines({ row, recitation: found }: TeacherGrades[string]) {
  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-line pt-2 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-bold">
          {row.released ? `${texts.subjectGrade}: ` : ''}
          <bdi>{row.grade ?? texts.noGrade}</bdi>
        </span>
        {row.released && <StatusBadge tone="neutral">{texts.released}</StatusBadge>}
        {row.passed !== null && (
          <StatusBadge tone={row.passed ? 'positive' : 'neutral'}>{row.passed ? texts.passed : texts.failed}</StatusBadge>
        )}
      </p>
      <ul className="flex flex-col gap-1">
        {row.parts.map((part) => (
          <li key={part.key} className="flex flex-wrap justify-between gap-x-3">
            <span className="min-w-0 break-words">
              {part.name} (<bdi>{part.percentage}%</bdi>)
            </span>
            <span>
              <bdi>{gradeOf(part)}</bdi>
              {notesOf(part).map((note) => (
                <span key={String(note)} className="text-muted"> · {note}</span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <p>{recitationText(found)}</p>
    </div>
  )
}

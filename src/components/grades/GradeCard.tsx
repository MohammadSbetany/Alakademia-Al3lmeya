import type { ReactNode } from 'react'
import { Icon } from '@/components/ui/Icon'
import { StatusBadge } from '@/components/ui/StatusBadge'
import type { StudentSubject } from '@/lib/grades/student-view'
import { messages } from '@/lib/i18n'
import { PartsList, type PartRow } from './PartsList'

const texts = messages.grades

/** The grade of one enrollment, already as texts. `final`: released */
export type ShownGrade = { final: boolean; grade: string | null; passed: boolean | null; parts: PartRow[] }

/** The grade, the result as a word, and the parts */
export function GradeBody({ grade: { final, grade, passed, parts } }: { grade: ShownGrade }) {
  return (
    <>
      {grade !== null && (
        <p className="flex flex-wrap items-center justify-between gap-2">
          {/* The text of a partial grade says itself what it is */}
          <span className="text-lg font-bold">
            {final && `${texts.subjectGrade}: `}
            <bdi>{grade}</bdi>
          </span>
          {passed !== null && <StatusBadge tone={passed ? 'positive' : 'neutral'}>{passed ? texts.passed : texts.failed}</StatusBadge>}
        </p>
      )}
      <PartsList parts={parts} />
    </>
  )
}

/** What a student sees of one enrollment. A moved subject shows only that (12.6). Null: the student did not take the subject yet */
export function StudentGradeBody({ view }: { view: StudentSubject | null }) {
  if (!view) return <p className="text-sm text-muted">{texts.noGrade}</p>
  if (view.state === 'MOVED') return <p className="text-sm text-muted">{texts.movedAway}</p>
  return <GradeBody grade={{ ...view, final: view.state === 'FINAL' }} />
}

type Props = {
  subject: string
  /** For example the class */
  detail?: string | null
  badge?: string | null
  /** The heading is one level below the one of the section around it */
  level: 3 | 4
  children: ReactNode
}

/** A card of one subject */
export function GradeCard({ subject, detail, badge, level, children }: Props) {
  const Heading = level === 3 ? 'h3' : 'h4'
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        <span className="rounded-full bg-tint p-2 text-primary">
          <Icon name="subjects" className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <Heading className="font-bold break-words">{subject}</Heading>
          {detail && <p className="text-sm break-words text-muted">{detail}</p>}
        </div>
        {badge && <StatusBadge tone="neutral">{badge}</StatusBadge>}
      </div>
      {children}
    </li>
  )
}

import { Link } from '@/components/ui/Link'
import { StatusBadge } from '@/components/ui/StatusBadge'
import type { ExamRow } from '@/lib/exams'
import { fillText, formatDateTime, messages } from '@/lib/i18n'

const texts = messages.examsNew
const NONE = '—'

/** The type of an exam, with its name when it has one (7.4) */
export const examName = ({ type, name }: Pick<ExamRow, 'type' | 'name'>) =>
  name ? `${messages.exams.type[type]}: ${name}` : messages.exams.type[type]

export function ExamState({ state }: Pick<ExamRow, 'state'>) {
  const open = state === 'PUBLISHED' || state === 'RUNNING' || state === 'RELEASED'
  return <StatusBadge tone={open ? 'positive' : 'neutral'}>{messages.exams.state[state]}</StatusBadge>
}

/** Subject, classes and semester */
export function ExamPlace({ subject, classes, semester, year }: Pick<ExamRow, 'subject' | 'classes' | 'semester' | 'year'>) {
  return (
    <span className="block wrap-anywhere text-muted">
      {[subject, ...classes].join(messages.ui.listSeparator)}
      <span className="block">
        {messages.academics.semester[semester]} <bdi dir="ltr">{year}</bdi>
      </span>
    </span>
  )
}

/** Start, end and duration (9.1) */
export function ExamTimes({ startsAt, endsAt, durationMinutes }: Pick<ExamRow, 'startsAt' | 'endsAt' | 'durationMinutes'>) {
  return (
    <>
      <span className="block">{`${texts.start}: ${startsAt ? formatDateTime(startsAt) : NONE}`}</span>
      <span className="block">{`${texts.end}: ${endsAt ? formatDateTime(endsAt) : NONE}`}</span>
      <span className="block">{`${texts.duration}: ${durationMinutes ?? NONE}`}</span>
    </>
  )
}

/** The same in a list: without a value there is no row, because the card says in one line what is missing (13.4) */
function KnownTimes({ startsAt, endsAt, durationMinutes }: Pick<ExamRow, 'startsAt' | 'endsAt' | 'durationMinutes'>) {
  return (
    <>
      {startsAt && <span className="block">{`${texts.start}: ${formatDateTime(startsAt)}`}</span>}
      {endsAt && <span className="block">{`${texts.end}: ${formatDateTime(endsAt)}`}</span>}
      {durationMinutes !== null && <span className="block">{`${texts.duration}: ${durationMinutes}`}</span>}
    </>
  )
}

/** One exam of a list (13.4). The whole card is the link */
export function ExamCard({ area, exam }: { area: 'admin' | 'teacher'; exam: ExamRow }) {
  return (
    <Link
      href={`/${area}/exams/${exam.id}`}
      className="flex h-full min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-4 hover:bg-tint"
    >
      <span className="flex flex-wrap items-start justify-between gap-2">
        <span className="min-w-0 text-lg font-bold wrap-anywhere text-primary">{examName(exam)}</span>
        <ExamState state={exam.state} />
      </span>
      <ExamPlace {...exam} />
      {area === 'admin' && exam.outside && <span className="font-bold">{texts.outsideSemester}</span>}
      <span>
        <KnownTimes {...exam} />
        <span className="block">{fillText(messages.questionBankNew.count, { count: exam.questionCount })}</span>
      </span>
      {exam.missing.length > 0 && (
        <span className="font-bold">
          {fillText(texts.missingLine, {
            list: exam.missing.map((part) => texts.missing[part]).join(messages.ui.listSeparator),
          })}
        </span>
      )}
    </Link>
  )
}

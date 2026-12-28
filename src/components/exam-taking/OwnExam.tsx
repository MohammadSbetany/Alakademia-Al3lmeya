import { Link } from '@/components/ui/Link'
import { StatusBadge } from '@/components/ui/StatusBadge'
import type { OwnExam } from '@/lib/db/queries/own-exams'
import { fillText, formatDateTime, messages } from '@/lib/i18n'
import { RunningExam } from './RunningExam'

const t = messages.examTaking
const n = messages.examTakingNew

/** The midterm and the final have no name of their own */
export const examTitle = ({ name, type, subject }: Pick<OwnExam, 'name' | 'type' | 'subject'>) =>
  fillText(messages.examLink.name, { exam: name ?? messages.exams.type[type], subject })

/** An attempt that the time ended was never sent by the student */
const stateText = ({ state, lastEndKind }: Pick<OwnExam, 'state' | 'lastEndKind'>) =>
  t.state[state === 'ENDED' && lastEndKind !== 'SUBMITTED' ? 'TIME' : state]

/** The state (1.4), and what is special about the exam (1.5) */
export function ExamBadges({ exam }: { exam: Pick<OwnExam, 'state' | 'lastEndKind' | 'makeupId' | 'type'> }) {
  return (
    <span className="flex flex-wrap gap-2">
      <StatusBadge tone={exam.state === 'RUNNING' || exam.state === 'OPEN' || exam.state === 'VISIBLE' ? 'positive' : 'neutral'}>
        {stateText(exam)}
      </StatusBadge>
      {exam.makeupId && <StatusBadge tone="neutral">{t.makeup}</StatusBadge>}
      {exam.type === 'DEMO' && <StatusBadge tone="neutral">{t.demo}</StatusBadge>}
    </span>
  )
}

/** One exam of the list. The whole card is the link */
export function OwnExamCard({ exam }: { exam: OwnExam }) {
  return (
    <Link
      href={`/exams/${exam.id}`}
      className="flex h-full min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-4 hover:bg-tint"
    >
      <span className="text-lg font-bold wrap-anywhere text-primary">{examTitle(exam)}</span>
      {exam.name && <span>{messages.exams.type[exam.type]}</span>}
      <ExamBadges exam={exam} />
      <span>
        <span className="block">{n.startsAt}: {formatDateTime(exam.startsAt)}</span>
        <span className="block">{n.endsAt}: {formatDateTime(exam.endsAt)}</span>
        <span className="block">{n.duration}: {fillText(n.minutes, { count: exam.durationMinutes })}</span>
      </span>
    </Link>
  )
}

/** 1.6: at the top of the dashboard and of the list of exams. Without a running exam, nothing */
export function RunningExams({ exams, now }: { exams: OwnExam[]; now: Date }) {
  return exams.map((exam) => (
    <RunningExam
      key={exam.id}
      title={examTitle(exam)}
      href={`/exams/${exam.id}/attempt`}
      left={Math.ceil((exam.runningEndsAt!.getTime() - now.getTime()) / 1000)}
      now={now.toISOString()}
    />
  ))
}

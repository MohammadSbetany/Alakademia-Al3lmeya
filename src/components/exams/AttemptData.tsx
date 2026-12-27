import { StatusBadge } from '@/components/ui/StatusBadge'
import type { StaffAttempt } from '@/lib/db/queries/exam-results'
import { formatDateTime, messages } from '@/lib/i18n'

const labels = messages.examTakingNew

type Data = Pick<StaffAttempt, 'startedAt' | 'endedAt' | 'answers' | 'lastSavedAt'>

/** What 12.2 shows of an attempt */
export function AttemptData({ startedAt, endedAt, answers, lastSavedAt }: Data) {
  const rows = [
    [labels.startedAt, formatDateTime(startedAt)],
    [labels.endedAt, endedAt ? formatDateTime(endedAt) : '—'],
    [labels.answerCount, String(answers)],
    [labels.lastSaved, lastSavedAt ? formatDateTime(lastSavedAt) : '—'],
  ]
  return (
    <dl className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
      {rows.map(([name, value]) => (
        <div key={name} className="flex flex-wrap gap-x-2">
          <dt className="text-muted">{name}:</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Badges({ children }: { children: (string | false)[] }) {
  return (
    <span className="flex flex-wrap gap-2">
      {children.filter((text) => text !== false).map((text) => (
        <StatusBadge key={text} tone={text === messages.examAttempts.counts ? 'positive' : 'neutral'}>
          {text}
        </StatusBadge>
      ))}
    </span>
  )
}

import { Fold } from '@/components/ui/Fold'
import { Link } from '@/components/ui/Link'
import type { getRecordAttempts } from '@/lib/exams'
import { fillText, formatDateTime, messages } from '@/lib/i18n'
import { Badges } from './AttemptData'
import { examName } from './ExamCard'

type Attempts = Awaited<ReturnType<typeof getRecordAttempts>>
/** An academic year of the student */
export type AttemptYear = { id: string; name: string }

/** 12.6: on the academic record, for admin only. The latest year is open, each earlier one closed */
export function RecordAttempts({ attempts, years }: { attempts: Attempts; years: AttemptYear[] }) {
  if (attempts.length === 0) return null
  // The latest attempt is the first one, also in the groups
  const [latest, ...earlier] = [...Map.groupBy(attempts, (attempt) => attempt.academicYearId)]
  return (
    <section aria-labelledby="attempts" className="flex flex-col gap-3">
      <h2 id="attempts" className="text-xl font-bold">
        {messages.examTakingNew.studentAttempts}
      </h2>
      <AttemptList attempts={latest[1]} />
      {earlier.map(([id, found]) => (
        <Fold
          key={id}
          className="rounded-xl border border-line px-3 py-2"
          summary={
            <h3 className="font-bold">
              {messages.examTakingNew.studentAttempts} · <bdi dir="ltr">{years.find((year) => year.id === id)?.name}</bdi> ({found.length})
            </h3>
          }
        >
          <AttemptList attempts={found} />
        </Fold>
      ))}
    </section>
  )
}

function AttemptList({ attempts }: { attempts: Attempts }) {
  return (
    <ul className="flex flex-col gap-3">
      {attempts.map((attempt) => {
        const name = [examName({ type: attempt.examType, name: attempt.examName }), attempt.subject].join(messages.ui.listSeparator)
        return (
          <li key={attempt.id} className="flex min-w-0 flex-col gap-1 rounded-xl border border-line bg-surface p-4">
            <Link
              href={`/admin/exams/${attempt.examId}/students/${attempt.studentId}`}
              className="inline-flex min-h-11 items-center font-bold text-primary underline wrap-anywhere"
            >
              {name}
            </Link>
            <p>{fillText(messages.examTakingNew.attemptAt, { date: formatDateTime(attempt.startedAt) })}</p>
            <Badges>
              {[
                messages.examAttempts.state[attempt.state],
                attempt.counts && messages.examAttempts.counts,
                attempt.makeup && messages.examTaking.makeup,
              ]}
            </Badges>
          </li>
        )
      })}
    </ul>
  )
}

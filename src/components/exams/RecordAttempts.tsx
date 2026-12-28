import { Link } from '@/components/ui/Link'
import type { getRecordAttempts } from '@/lib/exams'
import { fillText, formatDateTime, messages } from '@/lib/i18n'
import { Badges } from './AttemptData'
import { examName } from './ExamCard'

/** 12.6: on the academic record, for admin only */
export function RecordAttempts({ attempts }: { attempts: Awaited<ReturnType<typeof getRecordAttempts>> }) {
  if (attempts.length === 0) return null
  return (
    <section aria-labelledby="attempts" className="flex flex-col gap-3">
      <h2 id="attempts" className="text-xl font-bold">
        {messages.examTakingNew.studentAttempts}
      </h2>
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
    </section>
  )
}

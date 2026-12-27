import { hebronNow } from '@/lib/academics/calendar'
import type { getExamPage } from '@/lib/exams'
import { formatDateTime, messages } from '@/lib/i18n'
import { GiveMakeups, MakeupActions } from './MakeupForm'
import { RequestCard } from './RequestCard'
import { shownRequest } from './request-view'

const labels = messages.examsNew

type Exam = NonNullable<Awaited<ReturnType<typeof getExamPage>>>

/** The makeup exams of one exam, and for admin its requests. A teacher sees names, classes and dates only (11.11) */
export function Makeups({ area, exam }: { area: 'admin' | 'teacher'; exam: Exam }) {
  const { id, state, makeups, requests, students } = exam
  const isAdmin = area === 'admin'
  const published = state !== 'DRAFT' && state !== 'CANCELLED'
  if (!published && makeups.length === 0 && requests.length === 0) return null

  return (
    <>
      {isAdmin && requests.length > 0 && (
        <section aria-labelledby="requests" className="flex flex-col gap-3">
          <h2 id="requests" className="text-xl font-bold">
            {labels.requests}
          </h2>
          <ul className="flex flex-col gap-3">
            {requests.map((request) => (
              <li key={request.id}>
                <RequestCard request={shownRequest(request, false)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="makeups" className="flex flex-col gap-3">
        <h2 id="makeups" className="text-xl font-bold">
          {labels.makeups}
        </h2>
        {makeups.length === 0 && <p className="text-muted">{labels.noMakeups}</p>}
        <ul className="flex flex-col gap-3">
          {makeups.map((makeup, index) => (
            <li
              key={makeup.admin?.id ?? index}
              className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-4"
            >
              <p className="wrap-anywhere">
                <span className="block font-bold">{makeup.name}</span>
                <span className="block text-muted">{makeup.className ?? '—'}</span>
              </p>
              <p>
                <span className="block">{`${labels.start}: ${formatDateTime(makeup.startsAt)}`}</span>
                <span className="block">{`${labels.end}: ${formatDateTime(makeup.endsAt)}`}</span>
              </p>
              {makeup.admin?.started && <p className="font-bold">{labels.studentStarted}</p>}
              {makeup.admin?.withdrawnAt ? (
                <p className="font-bold">{labels.withdrawn}</p>
              ) : (
                makeup.admin &&
                state !== 'CANCELLED' && (
                  <MakeupActions
                    makeupId={makeup.admin.id}
                    name={makeup.name}
                    saved={{ start: hebronNow(makeup.startsAt), end: hebronNow(makeup.endsAt) }}
                  />
                )
              )}
            </li>
          ))}
        </ul>
        {isAdmin && published && <GiveMakeups key={id} examId={id} students={students} />}
      </section>
    </>
  )
}

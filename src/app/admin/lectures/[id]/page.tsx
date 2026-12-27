import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AttendanceForm } from '@/components/lectures/AttendanceForm'
import { AttendanceList, statusText } from '@/components/lectures/AttendanceList'
import { LectureActions } from '@/components/lectures/LectureActions'
import { LectureWhen } from '@/components/lectures/LectureCard'
import { Navigation } from '@/components/layout/Navigation'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { fillText, formatDateTime, getMessage, messages } from '@/lib/i18n'
import { getAdminLecture, type History } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.page.lectures }

type Props = { params: Promise<{ id: string }> }

const texts = messages.lectures

export default async function AdminLecturePage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const found = await getAdminLecture((await params).id)
  if (!found) notFound()
  const { lecture, refused, rows, history } = found
  const { id, day, start, end, status } = lecture
  const listed = rows.filter((row) => row.shown).map(({ id, name, className, status }) => ({ id, name, className, status }))
  const hidden = history.filter((student) => student.mistake)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
        <div>
          <div className="-ms-3 flex flex-wrap">
            <TextLink href="/admin/lectures">{texts.new.toLectures}</TextLink>
            <TextLink href={`/admin/offerings/${lecture.offeringId}`}>{messages.academics.pages.offeringPage}</TextLink>
          </div>
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-2xl font-bold">{lecture.subject}</h1>
            <StatusBadge tone={lecture.state === 'RECORDED' ? 'positive' : 'neutral'}>{texts.state[lecture.state]}</StatusBadge>
          </div>
          <LectureWhen day={day} start={start} end={end} />
          <p className="text-muted">{lecture.classes.join(messages.ui.listSeparator)}</p>
          <p className="text-muted">{lecture.teachers.join(messages.ui.listSeparator)}</p>
          {lecture.outside && <p className="font-bold">{texts.outside}</p>}
        </div>
        <LectureActions key={`${status} ${day} ${start} ${end}`} lecture={{ id, day, start, end, status }} />
        {status === 'SCHEDULED' && !refused ? (
          <AttendanceForm
            key={id}
            lecture={{ id, day, start, end }}
            rows={rows.map(({ shown: _, ...row }) => row)}
            reload
          />
        ) : (
          <>
            {status === 'SCHEDULED' && refused && (
              <p className="rounded-xl border border-line bg-surface p-4 font-bold">{getMessage(refused)}</p>
            )}
            <AttendanceList rows={listed} />
          </>
        )}
        {hidden.length > 0 && (
          <section className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
            <h2 className="text-lg font-bold">{messages.academics.action.mistake}</h2>
            <ul>
              {hidden.map((student) => (
                <li key={student.studentId}>
                  {student.name}: {statusText(student.values[0].status)}
                </li>
              ))}
            </ul>
          </section>
        )}
        {history.length > 0 && <HistorySection history={history} />}
      </main>
    </>
  )
}

/** 8.6: who saved each status, the last one first. Only admin gets it */
function HistorySection({ history }: { history: History[] }) {
  return (
    <details className="rounded-xl border border-line bg-surface px-4">
      <summary className="min-h-11 cursor-pointer py-2 text-lg font-bold">{texts.new.history}</summary>
      <ul className="divide-y divide-line">
        {history.map((student) => (
          <li key={student.studentId} className="py-2">
            <h3 className="font-bold">
              {student.name}
              {student.mistake && <span className="font-normal text-muted"> ({messages.academics.action.mistake})</span>}
            </h3>
            <ul className="text-sm">
              {student.values.map((value, index) => (
                <li key={index}>
                  {statusText(value.status)} ·{' '}
                  <span className="text-muted">
                    {fillText(texts.new.savedBy, { name: value.savedBy, date: formatDateTime(value.savedAt) })}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </details>
  )
}

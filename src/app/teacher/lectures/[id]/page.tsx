import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AttendanceForm } from '@/components/lectures/AttendanceForm'
import { AttendanceList } from '@/components/lectures/AttendanceList'
import { LectureWhen } from '@/components/lectures/LectureCard'
import { Navigation } from '@/components/layout/Navigation'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { getMessage, messages } from '@/lib/i18n'
import { getTeacherLecture } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.page.mine }

type Props = { params: Promise<{ id: string }> }

const texts = messages.lectures

export default async function TeacherLecturePage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const found = await getTeacherLecture(user.id, (await params).id)
  if (!found) redirect('/403')
  const { lecture, refused, rows } = found
  const cancelled = lecture.state === 'CANCELLED'

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/teacher/lectures">{texts.new.toMine}</TextLink>
          </div>
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-2xl font-bold">{lecture.subject}</h1>
            <StatusBadge tone={lecture.state === 'RECORDED' ? 'positive' : 'neutral'}>{texts.state[lecture.state]}</StatusBadge>
          </div>
          <LectureWhen day={lecture.day} start={lecture.start} end={lecture.end} />
          <p className="text-muted">{lecture.classes.join(messages.ui.listSeparator)}</p>
        </div>
        {!cancelled &&
          (refused ? (
            <>
              <p className="rounded-xl border border-line bg-surface p-4 font-bold">{getMessage(refused)}</p>
              <AttendanceList rows={rows} />
            </>
          ) : (
            <AttendanceForm
              key={lecture.id}
              lecture={{ id: lecture.id, day: lecture.day, start: lecture.start, end: lecture.end }}
              rows={rows}
            />
          ))}
      </main>
    </>
  )
}

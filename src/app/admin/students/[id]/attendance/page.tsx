import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { recordAddress } from '@/components/academics/record-address'
import { statusText } from '@/components/lectures/AttendanceList'
import { DatedList } from '@/components/lectures/DatedList'
import { Navigation } from '@/components/layout/Navigation'
import { Pagination } from '@/components/ui/Pagination'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getEnrollmentAttendance } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.page.attendance }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const texts = messages.lectures

export default async function StudentEnrollmentAttendancePage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { id } = await params
  const found = await getEnrollmentAttendance(id, await searchParams)
  if (!found) notFound()
  const { name, subject, semester, enrollmentId, lectures } = found

  return (
    <>
      <Navigation user={user} />
      <main className="page-2xl flex flex-col gap-4 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={recordAddress(id, subject && enrollmentId)}>{messages.academics.pages.toRecord}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{name}</h1>
          {subject && semester && (
            <p className="text-muted">
              {subject} · {messages.academics.semester[semester]}
            </p>
          )}
        </div>
        {lectures.items.length === 0 ? (
          <p className="rounded-xl border border-line bg-surface p-4">{texts.noLectures}</p>
        ) : (
          <DatedList
            rows={lectures.items.map(({ day, start, end, status, lectureStatus, className, mistake }) => ({
              day,
              start,
              end,
              status: statusText(status),
              // Admin also sees what a cancelled lecture and a mistake hold (5.7)
              note: [
                className,
                lectureStatus !== 'SCHEDULED' && texts.state[lectureStatus],
                mistake && texts.new.withMistake,
              ]
                .filter(Boolean)
                .join(' · '),
            }))}
          />
        )}
        <Pagination
          page={lectures.page}
          pages={lectures.pages}
          href={(number) => `/admin/students/${id}/attendance?enrollment=${enrollmentId}&page=${number}`}
        />
      </main>
    </>
  )
}

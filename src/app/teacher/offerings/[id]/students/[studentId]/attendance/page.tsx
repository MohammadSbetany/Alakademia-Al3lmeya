import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { statusText } from '@/components/lectures/AttendanceList'
import { DatedList } from '@/components/lectures/DatedList'
import { Navigation } from '@/components/layout/Navigation'
import { Pagination } from '@/components/ui/Pagination'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { fillText, messages } from '@/lib/i18n'
import { getTeacherStudent } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.page.attendance }

type Props = {
  params: Promise<{ id: string; studentId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const texts = messages.lectures

export default async function TeacherStudentAttendancePage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const { id, studentId } = await params
  const student = await getTeacherStudent(user.id, id, studentId, await searchParams)
  // Not the offering of this teacher, not a student of it and a wrong ID give the same answer (11.4)
  if (!student) redirect('/403')
  const { lectures } = student

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/teacher/offerings/${id}`}>{messages.academics.pages.toOfferingStudents}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{student.name}</h1>
          <p className="text-muted">
            {student.subject} · {student.className} · {messages.academics.semester[student.semester]}
          </p>
        </div>
        <p className="font-bold">{fillText(texts.totals, student.counts)}</p>
        {lectures.items.length === 0 ? (
          <p className="rounded-xl border border-line bg-surface p-4">{texts.noLectures}</p>
        ) : (
          <DatedList rows={lectures.items.map((row) => ({ ...row, status: statusText(row.status) }))} />
        )}
        <Pagination
          page={lectures.page}
          pages={lectures.pages}
          href={(number) => `/teacher/offerings/${id}/students/${studentId}/attendance?page=${number}`}
        />
      </main>
    </>
  )
}

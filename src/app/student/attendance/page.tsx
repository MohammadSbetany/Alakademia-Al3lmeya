import type { Metadata } from 'next'
import { LectureWhen } from '@/components/lectures/LectureCard'
import { statusText } from '@/components/lectures/AttendanceList'
import { Navigation } from '@/components/layout/Navigation'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { fillText, messages } from '@/lib/i18n'
import { getStudentAttendance } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.page.attendance }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const texts = messages.lectures

export default async function StudentAttendancePage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  const query = await searchParams
  const { items, page, pages } = await getStudentAttendance(user.id, query)
  // The pages of one subject keep the filter of the address
  const href = (number: number) => {
    const kept = (['class', 'offering'] as const).flatMap((name) => {
      const value = query[name]
      return typeof value === 'string' ? [[name, value]] : []
    })
    return `/student/attendance?${new URLSearchParams([...kept, ['page', String(number)]])}`
  }

  return (
    <>
      <Navigation user={user} />
      <main className="page-3xl flex flex-col gap-4 px-4 py-6">
        <div>
          <h1 className="text-2xl font-bold">{texts.page.attendance}</h1>
          <div className="-ms-3">
            <TextLink href="/student/lectures">{texts.page.mine}</TextLink>
          </div>
        </div>
        {items.length === 0 && <EmptyNote text={texts.noPastLectures} hint={messages.emptyHint.attendance} />}
        {items.map((group, index) => (
          <section key={index} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
            <h2 className="text-xl font-bold">{group.subject}</h2>
            <p className="text-muted">
              {group.className} · {messages.academics.semester[group.semester]} · <bdi dir="ltr">{group.year}</bdi>
            </p>
            <p className="font-bold">
              {fillText(texts.studentTotals, { present: group.present, late: group.late, absent: group.absent })}
            </p>
            <ul className="divide-y divide-line">
              {group.lectures.map((lecture, row) => (
                <li key={row} className="flex items-center justify-between gap-3 py-2">
                  <LectureWhen day={lecture.day} start={lecture.start} end={lecture.end} />
                  <p className="shrink-0 font-bold">
                    {lecture.cancelled ? texts.state.CANCELLED : statusText(lecture.status)}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <Pagination page={page} pages={pages} href={href} />
      </main>
    </>
  )
}

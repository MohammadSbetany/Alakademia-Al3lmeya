import type { Metadata } from 'next'
import { DashboardLinks } from '@/components/layout/DashboardLinks'
import { DashboardSection } from '@/components/layout/DashboardSection'
import { Navigation } from '@/components/layout/Navigation'
import { TaskList, type Task } from '@/components/layout/TaskList'
import { TeacherLectureCard } from '@/components/lectures/TeacherLectureCard'
import { TodayLectures } from '@/components/lectures/TodayLectures'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { getTeacherOfferings } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { getTeacherWork, type TeacherWork } from '@/lib/exams'
import { fillText, formatDateTime, messages } from '@/lib/i18n'
import { getTeacherToday } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.navigation.dashboard }

const SECTIONS = [
  { href: '/teacher/offerings', label: messages.academics.page.myOfferings, icon: 'subjects' as const },
  { href: '/teacher/lectures', label: messages.lectures.page.mine, icon: 'lectures' as const },
  { href: '/teacher/question-bank', label: messages.questionBank.title, icon: 'questions' as const },
  { href: '/teacher/exams', label: messages.exams.title, icon: 'exams' as const },
  { href: '/books', label: messages.books.myBooks, icon: 'books' as const },
]

const texts = messages.dashboard

function toTask(work: TeacherWork): Task {
  const { offeringId, subject, classes } = work
  const place = classes.join(messages.ui.listSeparator)
  if (work.kind === 'ACTIVITIES') {
    return {
      id: offeringId,
      href: `/teacher/offerings/${offeringId}/activities`,
      title: fillText(messages.examLink.name, { exam: messages.grades.activitiesTitle, subject }),
      lines: [place, fillText(texts.withoutActivities, { count: work.students })],
    }
  }
  return {
    id: work.examId,
    href: `/teacher/exams/${work.examId}`,
    title: fillText(messages.examLink.name, { exam: work.name ?? messages.exams.type[work.type], subject }),
    lines: [place, fillText(texts.draft, { date: formatDateTime(work.startsAt) })],
  }
}

export default async function TeacherDashboardPage() {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const [lectures, work] = await Promise.all([getTeacherToday(user.id), getTeacherWork(user.id)])
  // 20.12: only then is it asked whether there is an offering at all
  const quiet = lectures.today.length === 0 && !lectures.next && work.length === 0
  const nothing = quiet && (await getTeacherOfferings(user.id, {})).offerings.length === 0

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <h1 className="text-2xl font-bold">
          {messages.dashboard.welcome} {user.fullName}
        </h1>
        {nothing && <EmptyNote text={messages.academics.note.noAssignments} hint={messages.emptyHint.assigned} />}
        <TodayLectures {...lectures} card={(lecture) => <TeacherLectureCard lecture={lecture} today />} />
        {work.length > 0 && (
          <DashboardSection title={texts.waiting}>
            <TaskList tasks={work.map(toTask)} />
          </DashboardSection>
        )}
        <DashboardSection title={texts.all}>
          <DashboardLinks sections={SECTIONS} />
        </DashboardSection>
      </main>
    </>
  )
}

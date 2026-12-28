import type { Metadata } from 'next'
import { NextExam, OpenExams } from '@/components/exam-taking/CurrentExams'
import { RunningExams } from '@/components/exam-taking/OwnExam'
import { DashboardLinks } from '@/components/layout/DashboardLinks'
import { DashboardSection } from '@/components/layout/DashboardSection'
import { Navigation } from '@/components/layout/Navigation'
import { LectureCard } from '@/components/lectures/LectureCard'
import { TodayLectures } from '@/components/lectures/TodayLectures'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { getStudentSubjects } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { currentExams } from '@/lib/db/queries/own-exams'
import { messages } from '@/lib/i18n'
import { getStudentToday } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.navigation.dashboard }

const SECTIONS = [
  { href: '/student/lectures', label: messages.lectures.page.mine, icon: 'lectures' as const },
  { href: '/student/exams', label: messages.examTaking.listTitle, icon: 'exams' as const },
  { href: '/student/grades', label: messages.grades.title, icon: 'grades' as const },
  { href: '/student/attendance', label: messages.lectures.page.attendance, icon: 'attendance' as const },
  { href: '/student/classes', label: messages.academics.page.myClasses, icon: 'classes' as const },
  { href: '/student/subjects', label: messages.academics.page.mySubjects, icon: 'subjects' as const },
  { href: '/books', label: messages.books.myBooks, icon: 'books' as const },
  { href: '/student/practice', label: messages.practice.title, icon: 'practice' as const },
]

export default async function StudentDashboardPage() {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  const now = new Date()
  const [{ running, open, next }, lectures] = await Promise.all([currentExams(db, user.id, now), getStudentToday(user.id)])
  const hasLectures = lectures.next !== null || lectures.today.length > 0
  // 20.12: only then is it asked whether there is a subject at all
  const quiet = !hasLectures && !next && running.length === 0 && open.length === 0
  const nothing = quiet && (await getStudentSubjects(user.id))?.semesters.length === 0

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <h1 className="text-2xl font-bold">
          {messages.dashboard.welcome} {user.fullName}
        </h1>
        {nothing && <EmptyNote text={messages.academics.note.noCurrentSubjects} hint={messages.emptyHint.enrolled} />}
        <RunningExams exams={running} now={now} />
        <OpenExams exams={open} />
        {(next || hasLectures) && (
          <div className="grid items-start gap-6 sm:grid-cols-2">
            {next && <NextExam exam={next} />}
            <TodayLectures
              {...lectures}
              card={(lecture) => (
                <LectureCard
                  title={lecture.subject}
                  slot={lecture}
                  badge={lecture.cancelled ? { text: messages.lectures.state.CANCELLED } : undefined}
                />
              )}
            />
          </div>
        )}
        <DashboardSection title={messages.dashboard.all}>
          <DashboardLinks sections={SECTIONS} />
        </DashboardSection>
      </main>
    </>
  )
}

import type { Metadata } from 'next'
import { Suspense } from 'react'
import { FirstStep } from '@/components/academics/FirstStep'
import { WaitingCount } from '@/components/academics/WaitingCount'
import { FollowUpCount } from '@/components/exams/FollowUpCount'
import { RequestCount } from '@/components/exams/RequestCount'
import { DecisionCount, PendingCount, ReadyCount } from '@/components/grades/GradeCounts'
import { DashboardLinks } from '@/components/layout/DashboardLinks'
import { Navigation } from '@/components/layout/Navigation'
import { MissingCount } from '@/components/lectures/MissingCount'
import { AlarmNotice } from '@/components/operations/AlarmNotice'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { openReportCount } from '@/lib/db/queries/question-reports'
import { examsPath } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.navigation.dashboard }

const sections = (adminId: string) => [
  { href: '/admin/accounts', label: messages.navigation.accounts, icon: 'accounts' as const },
  { href: '/admin/classes', label: messages.academics.new.classes, icon: 'classes' as const },
  {
    href: '/admin/waiting',
    label: messages.academics.page.waiting,
    icon: 'waiting' as const,
    note: (
      <Suspense>
        <WaitingCount />
      </Suspense>
    ),
  },
  { href: '/admin/academic-years', label: messages.academics.new.academicYears, icon: 'years' as const },
  { href: '/admin/subjects', label: messages.academics.new.subjects, icon: 'subjects' as const },
  { href: '/admin/books', label: messages.books.title, icon: 'books' as const },
  { href: '/admin/lectures', label: messages.lectures.page.lectures, icon: 'lectures' as const },
  {
    href: '/admin/lectures/missing',
    label: messages.lectures.page.missing,
    icon: 'attendance' as const,
    // The count takes a while over all years, and the page does not wait for it
    note: (
      <Suspense>
        <MissingCount />
      </Suspense>
    ),
  },
  { href: '/admin/question-bank', label: messages.questionBank.title, icon: 'questions' as const },
  { href: examsPath('admin'), label: messages.exams.title, icon: 'exams' as const },
  {
    href: examsPath('admin', { followUp: true }),
    label: messages.exams.followUp,
    icon: 'waiting' as const,
    note: (
      <Suspense>
        <FollowUpCount adminId={adminId} />
      </Suspense>
    ),
  },
  {
    href: '/admin/makeup-requests',
    label: messages.makeups.requestsTitle,
    icon: 'requests' as const,
    note: (
      <Suspense>
        <RequestCount adminId={adminId} />
      </Suspense>
    ),
  },
  { href: '/admin/ready-results', label: messages.readyResults.title, icon: 'results' as const },
  {
    href: '/admin/grades/release?ready=1',
    label: messages.grades.release,
    icon: 'grades' as const,
    // These three calculate over all grades, and the page does not wait for them
    note: (
      <Suspense>
        <ReadyCount />
      </Suspense>
    ),
  },
  {
    href: '/admin/grades/results',
    label: messages.grades.pendingTitle,
    icon: 'results' as const,
    note: (
      <Suspense>
        <PendingCount />
      </Suspense>
    ),
  },
  {
    href: '/admin/grades/decisions',
    label: messages.grades.decisionsTitle,
    icon: 'waiting' as const,
    note: (
      <Suspense>
        <DecisionCount />
      </Suspense>
    ),
  },
  { href: '/admin/recitations', label: messages.semesterRecitation.title, icon: 'practice' as const },
  {
    href: '/admin/question-reports',
    label: messages.questionReports.title,
    icon: 'reports' as const,
    note: (
      <Suspense>
        <ReportCount />
      </Suspense>
    ),
  },
  { href: '/admin/continued-warnings', label: messages.continuedWarnings.title, icon: 'warnings' as const },
  { href: '/admin/site-status', label: messages.siteStatus.title, icon: 'status' as const },
]

/** 6.1. The page has checked that the user is an admin */
async function ReportCount() {
  return fillText(messages.practiceNew.openReports, { count: await openReportCount(db) })
}

export default async function AdminDashboardPage() {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <h1 className="text-2xl font-bold">
          {messages.dashboard.welcome} {user.fullName}
        </h1>
        <Suspense>
          <FirstStep />
        </Suspense>
        <Suspense>
          <AlarmNotice />
        </Suspense>
        <DashboardLinks sections={sections(user.id)} />
      </main>
    </>
  )
}

import type { Metadata } from 'next'
import { Suspense, type ReactNode } from 'react'
import { FirstStep } from '@/components/academics/FirstStep'
import { WaitingCount } from '@/components/academics/WaitingCount'
import { FollowUpCount } from '@/components/exams/FollowUpCount'
import { RequestCount } from '@/components/exams/RequestCount'
import { DecisionCount, PendingCount, ReadyCount } from '@/components/grades/GradeCounts'
import { AdminNeeds, NeedsLoading } from '@/components/layout/AdminNeeds'
import { DashboardLinks } from '@/components/layout/DashboardLinks'
import { DashboardSection } from '@/components/layout/DashboardSection'
import { Navigation } from '@/components/layout/Navigation'
import { MissingCount } from '@/components/lectures/MissingCount'
import { AlarmNotice } from '@/components/operations/AlarmNotice'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { openReportCount } from '@/lib/db/queries/question-reports'
import { examsPath } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.navigation.dashboard }

const texts = messages.dashboard

/** The numbers take a while over all years, and the page does not wait for them */
const later = (count: ReactNode) => <Suspense>{count}</Suspense>

/** Each icon only once */
const groups = (adminId: string) => [
  {
    title: texts.group.people,
    sections: [
      { href: '/admin/accounts', label: messages.navigation.accounts, icon: 'accounts' as const },
      { href: '/admin/classes', label: messages.academics.new.classes, icon: 'classes' as const },
      { href: '/admin/waiting', label: messages.academics.page.waiting, icon: 'waiting' as const, note: later(<WaitingCount />) },
      { href: '/admin/grades/decisions', label: messages.grades.decisionsTitle, icon: 'decisions' as const, note: later(<DecisionCount />) },
    ],
  },
  {
    title: texts.group.teaching,
    sections: [
      { href: '/admin/academic-years', label: messages.academics.new.academicYears, icon: 'years' as const },
      { href: '/admin/subjects', label: messages.academics.new.subjects, icon: 'subjects' as const },
      { href: '/admin/books', label: messages.books.title, icon: 'books' as const },
      { href: '/admin/lectures', label: messages.lectures.page.lectures, icon: 'lectures' as const },
      { href: '/admin/lectures/missing', label: messages.lectures.page.missing, icon: 'attendance' as const, note: later(<MissingCount />) },
      { href: '/admin/question-bank', label: messages.questionBank.title, icon: 'questions' as const },
      { href: '/admin/question-reports', label: messages.questionReports.title, icon: 'reports' as const, note: later(<ReportCount />) },
    ],
  },
  {
    title: texts.group.exams,
    sections: [
      { href: examsPath('admin'), label: messages.exams.title, icon: 'exams' as const },
      {
        href: examsPath('admin', { followUp: true }), label: messages.exams.followUp, icon: 'followUp' as const,
        note: later(<FollowUpCount adminId={adminId} />),
      },
      {
        href: '/admin/makeup-requests', label: messages.makeups.requestsTitle, icon: 'requests' as const,
        note: later(<RequestCount adminId={adminId} />),
      },
      { href: '/admin/ready-results', label: messages.readyResults.title, icon: 'results' as const },
      { href: '/admin/grades/release?ready=1', label: messages.grades.release, icon: 'grades' as const, note: later(<ReadyCount />) },
      { href: '/admin/grades/results', label: messages.grades.pendingTitle, icon: 'pending' as const, note: later(<PendingCount />) },
      { href: '/admin/recitations', label: messages.semesterRecitation.title, icon: 'practice' as const },
    ],
  },
  {
    title: texts.group.site,
    sections: [
      { href: '/admin/continued-warnings', label: messages.continuedWarnings.title, icon: 'warnings' as const },
      { href: '/admin/site-status', label: messages.siteStatus.title, icon: 'status' as const },
    ],
  },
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
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <h1 className="text-2xl font-bold">
          {messages.dashboard.welcome} {user.fullName}
        </h1>
        <Suspense>
          <FirstStep />
        </Suspense>
        <DashboardSection title={texts.needsYou}>
          <Suspense>
            <AlarmNotice />
          </Suspense>
          <Suspense fallback={<NeedsLoading />}>
            <AdminNeeds adminId={user.id} />
          </Suspense>
        </DashboardSection>
        {groups(user.id).map(({ title, sections }) => (
          <DashboardSection key={title} title={title}>
            <DashboardLinks sections={sections} />
          </DashboardSection>
        ))}
      </main>
    </>
  )
}

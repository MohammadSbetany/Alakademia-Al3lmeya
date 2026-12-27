import type { Metadata } from 'next'
import { DashboardLinks } from '@/components/layout/DashboardLinks'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.navigation.dashboard }

const SECTIONS = [
  { href: '/admin/accounts', label: messages.navigation.accounts, icon: 'accounts' as const },
  { href: '/admin/classes', label: messages.academics.new.classes, icon: 'classes' as const },
  { href: '/admin/academic-years', label: messages.academics.new.academicYears, icon: 'years' as const },
  { href: '/admin/subjects', label: messages.academics.new.subjects, icon: 'subjects' as const },
]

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
        <DashboardLinks sections={SECTIONS} />
      </main>
    </>
  )
}

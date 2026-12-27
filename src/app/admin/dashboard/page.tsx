import type { Metadata } from 'next'
import { Navigation } from '@/components/layout/Navigation'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.navigation.dashboard }

const PAGES = [
  { href: '/admin/accounts', label: messages.navigation.accounts },
  { href: '/admin/classes', label: messages.academics.new.classes },
  { href: '/admin/academic-years', label: messages.academics.new.academicYears },
  { href: '/admin/subjects', label: messages.academics.new.subjects },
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
        <ul className="grid gap-3 sm:grid-cols-2 [&_a]:w-full">
          {PAGES.map((page) => (
            <li key={page.href}>
              <ButtonLink href={page.href} variant="secondary">
                {page.label}
              </ButtonLink>
            </li>
          ))}
        </ul>
      </main>
    </>
  )
}

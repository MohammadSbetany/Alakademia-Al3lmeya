import type { Metadata } from 'next'
import { SubjectList } from '@/components/academics/SubjectList'
import { Navigation } from '@/components/layout/Navigation'
import { getSubjectList } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.new.subjects }

export default async function SubjectsPage() {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const subjects = await getSubjectList()

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{messages.academics.new.subjects}</h1>
        <SubjectList subjects={subjects} />
      </main>
    </>
  )
}

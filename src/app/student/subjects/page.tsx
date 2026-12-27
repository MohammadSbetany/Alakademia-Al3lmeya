import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { StudentSubjects } from '@/components/academics/StudentSubjects'
import { Navigation } from '@/components/layout/Navigation'
import { getStudentSubjects } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { bookFinder } from '@/lib/books'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.page.mySubjects }

export default async function StudentSubjectsPage() {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  const data = await getStudentSubjects(user.id)
  if (!data) redirect('/403')

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{messages.academics.page.mySubjects}</h1>
        <StudentSubjects data={data} bookOf={await bookFinder(user)} />
      </main>
    </>
  )
}

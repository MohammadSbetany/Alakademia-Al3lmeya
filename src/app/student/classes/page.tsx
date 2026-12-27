import type { Metadata } from 'next'
import { StudentClasses } from '@/components/academics/StudentClasses'
import { Navigation } from '@/components/layout/Navigation'
import { getStudentClasses } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.page.myClasses }

export default async function StudentClassesPage() {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{messages.academics.page.myClasses}</h1>
        <StudentClasses classes={await getStudentClasses(user.id)} />
      </main>
    </>
  )
}

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AddStudentsForm } from '@/components/academics/AddStudentsForm'
import { ClassPeriod } from '@/components/academics/ClassName'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { getAddStudentsPage } from '@/lib/academics'
import { readStudentSearch } from '@/lib/accounts'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.new.addStudents }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function AddStudentsPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { id } = await params
  const search = await readStudentSearch(id)
  const data = await getAddStudentsPage(id, await searchParams, search)
  if (!data) notFound()
  const { class: shown, ...form } = data
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/admin/classes/${id}`}>{texts.pages.toClass}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{texts.new.addStudents}</h1>
          <p className="text-muted">
            {shown.name} · <ClassPeriod {...shown} />
          </p>
        </div>
        <AddStudentsForm key={id} classId={id} search={search} {...form} />
      </main>
    </>
  )
}

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ClassForm } from '@/components/academics/ClassForm'
import { DeleteEmpty } from '@/components/academics/DeleteEmpty'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { getClassFormData, getClassSummary } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.pages.editClass }

export default async function EditClassPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const found = await getClassSummary((await params).id)
  if (!found) notFound()
  const { years } = await getClassFormData()
  const { id, name, studyYear, year, empty } = found
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="page-xl flex flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/admin/classes/${id}`}>{texts.pages.toClass}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{texts.pages.editClass}</h1>
        </div>
        <ClassForm id={id} years={years} initial={{ name, academicYearId: year.id, studyYear: String(studyYear) }} />
        {empty && <DeleteEmpty kind="class" id={id} name={name} shown={{ name, academicYearId: year.id, studyYear }} />}
      </main>
    </>
  )
}

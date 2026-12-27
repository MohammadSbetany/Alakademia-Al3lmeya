import type { Metadata } from 'next'
import { ClassForm } from '@/components/academics/ClassForm'
import { Navigation } from '@/components/layout/Navigation'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { TextLink } from '@/components/ui/TextLink'
import { getClassFormData } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.pages.createClass }

export default async function CreateClassPage() {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { years, defaultYearId, subjects, offerings } = await getClassFormData()
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/admin/classes">{texts.pages.toClasses}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{texts.pages.createClass}</h1>
        </div>
        {defaultYearId ? (
          <ClassForm
            years={years}
            initial={{ name: '', academicYearId: defaultYearId, studyYear: '' }}
            pick={{ subjects, offerings }}
          />
        ) : (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5">
            <p>{texts.new.noYears}</p>
            <ButtonLink href="/admin/academic-years">{texts.new.academicYears}</ButtonLink>
          </div>
        )}
      </main>
    </>
  )
}

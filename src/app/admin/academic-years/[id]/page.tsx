import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AcademicYearForm } from '@/components/academics/AcademicYearForm'
import { DeleteEmpty } from '@/components/academics/DeleteEmpty'
import { PassMarkForm } from '@/components/grades/PassMarkForm'
import { Navigation } from '@/components/layout/Navigation'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { TextLink } from '@/components/ui/TextLink'
import { getAcademicYear } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { fillText, leftToRight, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.pages.year }

export default async function AcademicYearPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const page = await getAcademicYear((await params).id)
  if (!page) notFound()
  const { year, passMark, hasFirstYearClass, withoutResult, empty } = page
  const { id, name, ...dates } = year
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="page-xl flex flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/admin/academic-years">{texts.pages.toYears}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">
            {texts.pages.year} <bdi dir="ltr">{year.name}</bdi>
          </h1>
        </div>
        {!hasFirstYearClass && (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-primary bg-tint p-4">
            <p>{texts.note.noFirstYearClass}</p>
            <ButtonLink href="/admin/classes/create" variant="secondary">
              {texts.pages.createClass}
            </ButtonLink>
          </div>
        )}
        {withoutResult > 0 && (
          <p className="rounded-xl border border-primary bg-tint p-4">
            {fillText(texts.note.yearEndedWithoutResults, { count: withoutResult })}
          </p>
        )}
        <div>
          <ButtonLink href={`/admin/classes?year=${year.id}`} variant="secondary">
            {texts.pages.yearClasses}
          </ButtonLink>
        </div>
        <AcademicYearForm id={year.id} initial={year} />
        <PassMarkForm academicYearId={year.id} passMark={passMark} />
        {empty && <DeleteEmpty kind="year" id={id} name={leftToRight(name)} shown={dates} />}
      </main>
    </>
  )
}

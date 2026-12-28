import type { Metadata } from 'next'
import { AcademicYearForm } from '@/components/academics/AcademicYearForm'
import { DateRange } from '@/components/academics/DateRange'
import { Navigation } from '@/components/layout/Navigation'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Link } from '@/components/ui/Link'
import { getAcademicYears } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.new.academicYears }

export default async function AcademicYearsPage() {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { years, defaults } = await getAcademicYears()
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="page-xl flex flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{texts.new.academicYears}</h1>
        {years.length === 0 && <EmptyNote text={texts.new.noYears} hint={messages.emptyHint.year} />}
        <ul className="flex flex-col gap-3">
          {years.map((year) => (
            <li key={year.id}>
              <Link
                href={`/admin/academic-years/${year.id}`}
                className="flex min-h-11 flex-col gap-1 rounded-xl border border-line bg-surface p-4 hover:bg-tint"
              >
                <span className="text-lg font-bold text-primary">
                  <bdi dir="ltr">{year.name}</bdi>
                </span>
                <span className="text-muted">
                  <DateRange from={year.startDate} to={year.endDate} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <section className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
          <h2 className="text-xl font-bold">{texts.pages.newYear}</h2>
          {/* A new form after a year was added */}
          <AcademicYearForm key={years.length} initial={defaults} />
        </section>
      </main>
    </>
  )
}

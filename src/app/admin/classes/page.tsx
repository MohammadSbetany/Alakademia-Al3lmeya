import type { Metadata } from 'next'
import { ClassName } from '@/components/academics/ClassName'
import { Navigation } from '@/components/layout/Navigation'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { Link } from '@/components/ui/Link'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { getClassList } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.new.classes }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const texts = messages.academics
const STUDY_YEARS = [
  { value: '', label: messages.accounts.list.all },
  ...Object.entries(texts.studyYear).map(([value, label]) => ({ value, label })),
]

export default async function ClassesPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { years, academicYearId, studyYear, classes, page, pages } = await getClassList(await searchParams)
  const href = (number: number) =>
    `/admin/classes?${new URLSearchParams({
      year: academicYearId!,
      ...(studyYear && { studyYear: String(studyYear) }),
      page: String(number),
    })}`

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{texts.new.classes}</h1>
          {academicYearId && <ButtonLink href="/admin/classes/create">{texts.pages.createClass}</ButtonLink>}
        </div>
        {academicYearId ? (
          <form
            // New fields for another filter, because a <select> does not follow a new defaultValue
            key={`${academicYearId} ${studyYear}`}
            className="grid gap-4 rounded-xl border border-line bg-surface p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          >
            <Select
              label={texts.pages.year}
              name="year"
              options={years.map((year) => ({ value: year.id, label: year.name }))}
              defaultValue={academicYearId}
            />
            <Select
              label={texts.pages.studyYear}
              name="studyYear"
              options={STUDY_YEARS}
              defaultValue={studyYear ?? ''}
            />
            <Button type="submit" className="justify-self-start">{texts.pages.show}</Button>
          </form>
        ) : (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5">
            <p>{texts.new.noYears}</p>
            <ButtonLink href="/admin/academic-years">{texts.new.academicYears}</ButtonLink>
          </div>
        )}
        {academicYearId && classes.length === 0 && (
          <p className="rounded-xl border border-line bg-surface p-5">{texts.new.noClassesYet}</p>
        )}
        <ul className="grid gap-3 sm:grid-cols-2">
          {classes.map((row) => (
            <li key={row.id}>
              <Link
                href={`/admin/classes/${row.id}`}
                className="flex min-h-11 rounded-xl border border-line bg-surface p-4 hover:bg-tint"
              >
                <ClassName of={row} />
              </Link>
            </li>
          ))}
        </ul>
        <Pagination page={page} pages={pages} href={href} />
      </main>
    </>
  )
}

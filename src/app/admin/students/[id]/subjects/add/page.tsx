import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { recordAddress } from '@/components/academics/record-address'
import { SingleSubjectForm } from '@/components/academics/SingleSubjectForm'
import { Navigation } from '@/components/layout/Navigation'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import { getSingleSubjectPage } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { fillText, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.tab.addSubjectToStudent }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function SingleSubjectPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const query = await searchParams
  const data = await getSingleSubjectPage((await params).id, query)
  if (!data) notFound()
  const { student, years, yearId, choices, replaced } = data
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="page-xl flex flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={recordAddress(student.id, replaced?.id)}>{texts.pages.toRecord}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{query.replace ? texts.new.replaceSubject : texts.new.addSubject}</h1>
          <p className="font-bold">{student.name}</p>
          {replaced && <p>{fillText(texts.pages.replacing, { subject: replaced.subject })}</p>}
        </div>
        {yearId ? (
          <form key={yearId} className="flex flex-col gap-2 sm:flex-row sm:items-end">
            {replaced && <input type="hidden" name="replace" value={replaced.id} />}
            <div className="flex-1">
              <Select
                label={texts.pages.year}
                name="year"
                options={years.map((year) => ({ value: year.id, label: year.name }))}
                defaultValue={yearId}
              />
            </div>
            <Button type="submit" variant="secondary" className="self-start sm:self-end">
              {texts.pages.show}
            </Button>
          </form>
        ) : (
          <EmptyNote text={texts.new.noYears} hint={messages.emptyHint.yearFirst} href="/admin/academic-years" link={texts.new.academicYears} />
        )}
        {/* The key is from the address: after a replacement the old subject cannot be replaced any more */}
        {yearId && <SingleSubjectForm
          key={`${query.year}`}
          studentId={student.id}
          choices={choices}
          replaced={replaced}
          replacedGone={query.replace !== undefined && !replaced}
        />}
      </main>
    </>
  )
}

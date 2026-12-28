import type { Metadata } from 'next'
import Form from 'next/form'
import { Suspense } from 'react'
import { ReleaseList } from '@/components/grades/ReleaseList'
import { SkeletonCards } from '@/components/grades/SkeletonCards'
import { Navigation } from '@/components/layout/Navigation'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import { getAcademicYears, isId, pageNumber } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { oneState } from '@/lib/db/one-state'
import { findClasses } from '@/lib/db/queries/academic-lists'
import { releasePage } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'

const texts = messages.grades

export const metadata: Metadata = { title: texts.release }

type Query = Record<string, string | string[] | undefined>

/** 6.1, 6.2, 6.5: the release of subject grades. Without filters: every offering, the newest first */
export default async function ReleaseGradesPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  const query = await searchParams

  return (
    <>
      <Navigation user={user} />
      <main className="page-3xl flex flex-col gap-5 px-4 py-6">
        <div>
          <h1 className="text-2xl font-bold">{texts.release}</h1>
          <div className="-ms-3">
            <TextLink href="/admin/grades/release/last">{texts.lastRelease}</TextLink>
          </div>
        </div>
        {/* Not loading.tsx: it would answer a refused visitor with 200 in place of the redirect */}
        <Suspense fallback={<SkeletonCards />}>
          <Releases query={query} />
        </Suspense>
      </main>
    </>
  )
}

/** The page has checked that the user is an admin */
async function Releases({ query }: { query: Query }) {
  const { years } = await getAcademicYears()
  const academicYearId = years.find((y) => y.id === query.year)?.id
  const semester = query.semester === 'FIRST' || query.semester === 'SECOND' ? query.semester : undefined
  const classes = academicYearId ? await findClasses(db, { academicYearId }, { skip: 0, take: 500 }) : []
  // A class of another year is left over from the year before the change
  const classId = typeof query.class === 'string' && isId(query.class) && classes.some((c) => c.id === query.class) ? query.class : undefined
  const ready = query.ready === '1'
  const { offerings, page, pages } = await oneState((tx) => releasePage(
    tx, { academicYearId, semester, classId, ready, page: pageNumber.parse(query.page) }, new Date()
  ))
  const filters = {
    ...(academicYearId && { year: academicYearId }), ...(semester && { semester }), ...(classId && { class: classId }), ...(ready && { ready: '1' }),
  }

  return (
    <>
      <Form
        prefetch={false}
        action="/admin/grades/release"
        // New fields for another filter, because a <select> does not follow a new defaultValue
        key={new URLSearchParams(filters).toString()}
        className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-3"
      >
        <Select
          label={messages.academics.pages.year}
          name="year"
          defaultValue={academicYearId ?? ''}
          options={[{ value: '', label: messages.examsNew.allYears }, ...years.map((y) => ({ value: y.id, label: y.name }))]}
        />
        <Select
          label={messages.academics.pages.semester}
          name="semester"
          defaultValue={semester ?? ''}
          options={[
            { value: '', label: messages.examsNew.allSemesters },
            ...(['FIRST', 'SECOND'] as const).map((value) => ({ value, label: messages.academics.semester[value] })),
          ]}
        />
        {/* The classes are those of one year */}
        <Select
          label={messages.lectures.new.classLabel}
          name="class"
          defaultValue={classId ?? ''}
          disabled={!academicYearId}
          options={[{ value: '', label: messages.lectures.new.allClasses }, ...classes.map((c) => ({ value: c.id, label: c.name }))]}
        />
        <label className="flex min-h-11 cursor-pointer items-center gap-3 sm:col-span-2">
          <input type="checkbox" name="ready" value="1" defaultChecked={ready} className="size-5 shrink-0 accent-primary" />
          {texts.readyFilter}
        </label>
        <Button type="submit" className="justify-self-start">{messages.academics.pages.show}</Button>
      </Form>
      <ReleaseList offerings={offerings} empty={<NoOfferings filtered={Boolean(academicYearId || semester)} ready={ready} />} />
      <Pagination page={page} pages={pages} href={(number) => `/admin/grades/release?${new URLSearchParams({ ...filters, page: String(number) })}`} />
    </>
  )
}

/** A class is chosen together with its year */
function NoOfferings({ filtered, ready }: { filtered: boolean; ready: boolean }) {
  if (filtered) return <EmptyNote text={messages.readyResults.noneFound} />
  if (ready) return <EmptyNote text={messages.readyResults.noneFound} hint={messages.emptyHint.release} />
  return (
    <EmptyNote
      text={messages.emptyHint.noOfferings} hint={messages.emptyHint.offerings}
      href="/admin/classes" link={messages.academics.new.classes}
    />
  )
}

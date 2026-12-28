import type { Metadata } from 'next'
import { LectureSelection } from '@/components/lectures/LectureSelection'
import { Navigation } from '@/components/layout/Navigation'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { leftToRight, messages } from '@/lib/i18n'
import { getAdminLectures, getLectureFilterChoices } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.page.lectures }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const texts = messages.lectures

export default async function AdminLecturesPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { filter, items, page, pages } = await getAdminLectures(await searchParams)
  const choices = await getLectureFilterChoices()
  const href = (number: number) => `/admin/lectures?${new URLSearchParams({ ...filter, page: String(number) })}`
  const all = (label: string) => ({ value: '', label })

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <div>
          <h1 className="text-2xl font-bold">{texts.page.lectures}</h1>
          <div className="-ms-3">
            <TextLink href="/admin/lectures/missing">{texts.page.missing}</TextLink>
          </div>
        </div>
        <form
          // New fields for another filter, because a <select> does not follow a new defaultValue
          key={JSON.stringify(filter)}
          className="grid gap-3 rounded-xl border border-line bg-surface p-4 grid-cols-1 min-[20rem]:grid-cols-2 sm:grid-cols-3"
        >
          <Input label={texts.new.from} name="from" type="date" dir="ltr" defaultValue={filter.from} />
          <Input label={texts.new.to} name="to" type="date" dir="ltr" defaultValue={filter.to} />
          <Select
            label={texts.new.classLabel}
            name="class"
            options={[
              all(texts.new.allClasses),
              // The marks keep the two years in their order, because an <option> cannot hold <bdi>
              ...choices.classes.map((row) => ({ value: row.id, label: `${row.name} (${leftToRight(row.year)})` })),
            ]}
            defaultValue={filter.class}
          />
          <Select
            label={messages.academics.pages.subject}
            name="subject"
            options={[all(texts.new.allSubjects), ...choices.subjects.map((row) => ({ value: row.id, label: row.name }))]}
            defaultValue={filter.subject}
          />
          <Select
            label={messages.academics.pages.chooseTeacher}
            name="teacher"
            options={[all(texts.new.allTeachers), ...choices.teachers.map((row) => ({ value: row.id, label: row.name }))]}
            defaultValue={filter.teacher}
          />
          <Select
            label={messages.accounts.status}
            name="state"
            options={[all(texts.new.allStates), ...Object.entries(texts.state).map(([value, label]) => ({ value, label }))]}
            defaultValue={filter.state}
          />
          <div className="col-span-full">
            <Button type="submit">{texts.new.filter}</Button>
          </div>
        </form>
        {items.length === 0 && <NoLectures filter={filter} />}
        {/* A new one for another page or filter, so the choice is empty then */}
        <LectureSelection key={href(page)} lectures={items} />
        <Pagination page={page} pages={pages} href={href} />
      </main>
    </>
  )
}

/** The page opens with the lectures of today, so "none" can also mean another day */
function NoLectures({ filter: { from: _from, to: _to, ...others } }: { filter: Awaited<ReturnType<typeof getAdminLectures>>['filter'] }) {
  if (Object.values(others).some(Boolean)) return <EmptyNote text={texts.noLectures} />
  return <EmptyNote text={texts.noLectures} hint={messages.emptyHint.lectures} href="/admin/classes" link={messages.academics.new.classes} />
}

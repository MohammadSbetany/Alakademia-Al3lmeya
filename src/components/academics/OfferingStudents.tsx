import Link from 'next/link'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import type { getTeacherOffering } from '@/lib/academics'
import { messages } from '@/lib/i18n'

const texts = messages.academics

type Props = { offering: NonNullable<Awaited<ReturnType<typeof getTeacherOffering>>> }

/** The students of an offering as its teacher sees them: name and class only (19.3, 19.5) */
export function OfferingStudents({ offering: { id, search, classId, classes, students, page, pages } }: Props) {
  const href = (number: number) =>
    `/teacher/offerings/${id}?${new URLSearchParams({
      ...(search && { q: search }),
      ...(classId && { class: classId }),
      page: String(number),
    })}`

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">{texts.pages.students}</h2>
      <form
        // New fields for another filter, because they do not follow a new defaultValue
        key={`${search} ${classId}`}
        className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      >
        <Input label={texts.pages.nameSearch} type="search" name="q" maxLength={100} defaultValue={search} />
        <Select
          label={texts.pages.classFilter}
          name="class"
          options={[
            { value: '', label: messages.accounts.list.all },
            ...classes.map((row) => ({ value: row.id, label: row.name })),
          ]}
          defaultValue={classId ?? ''}
        />
        <Button type="submit">{texts.pages.search}</Button>
      </form>
      {students.length === 0 && (
        <p className="rounded-xl border border-line bg-surface p-4">
          {search || classId ? texts.new.nothingFound : texts.new.noStudentsInOffering}
        </p>
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
        {students.map((student) => (
          <li key={student.id}>
            <Link
              href={`/teacher/offerings/${id}/students/${student.id}/recitation`}
              className="flex h-full flex-col rounded-xl border border-line bg-surface p-4 hover:bg-tint"
            >
              <span className="font-bold">{student.name}</span>
              <span className="text-sm text-muted">{student.className}</span>
              <span className="text-sm font-bold text-primary">{texts.pages.recitationLink}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Pagination page={page} pages={pages} href={href} />
    </section>
  )
}

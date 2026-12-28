'use client'

import { searchStudentsAction } from '@/app/actions/class-students'
import { ActionForm } from '@/components/ui/ActionForm'
import { FoundNews } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { StatusBadge } from '@/components/ui/StatusBadge'
import type { FoundStudent } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { PersonName } from './PersonName'

const texts = messages.academics
export const MAX_STUDENTS = 100

export type Picked = Pick<FoundStudent, 'id' | 'name' | 'idLast4' | 'otherClassId'>

type Props = {
  classId: string
  search: string
  students: FoundStudent[]
  page: number
  pages: number
  selected: Picked[]
  onToggle: (student: Picked) => void
}

/** Search and choose students. The choice stays while admin searches and turns pages */
export function StudentPicker({ classId, search, students, page, pages, selected, onToggle }: Props) {
  const full = selected.length >= MAX_STUDENTS

  return (
    <div className="flex flex-col gap-3">
      <ActionForm action={searchStudentsAction} className="flex max-w-xl flex-col gap-2">
        <input type="hidden" name="classId" value={classId} />
        <input type="hidden" name="page" value={page} />
        <Input key={search} label={texts.pages.studentSearch} name="search" type="search" defaultValue={search} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="secondary">
            {texts.pages.search}
          </Button>
          {search && (
            <Button type="submit" variant="secondary" name="all" value="1">
              {texts.pages.showAll}
            </Button>
          )}
        </div>
      </ActionForm>

      <p role="status" className="font-bold">
        {fillText(texts.new.selected, { count: selected.length })}
      </p>
      {full && <p className="text-sm font-bold text-danger">{texts.pages.limit}</p>}
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {selected.map((student) => (
            <li key={student.id}>
              <Button
                variant="secondary"
                aria-label={`${texts.new.takeOut}: ${student.name}${student.idLast4 ? ` ****${student.idLast4}` : ''}`}
                onClick={() => onToggle(student)}
              >
                {student.name}
                {student.idLast4 && <bdi dir="ltr">****{student.idLast4}</bdi>}
                <span aria-hidden="true">×</span>
              </Button>
            </li>
          ))}
        </ul>
      )}

      <FoundNews view={search} count={students.length} />
      {students.length === 0 && (search ? <EmptyNote text={texts.new.nothingFound} /> : (
        <EmptyNote
          text={messages.emptyHint.noStudentAccounts} hint={messages.emptyHint.studentAccounts}
          href="/admin/accounts/create" link={messages.accounts.create.title}
        />
      ))}
      <ul className="grid gap-2 sm:grid-cols-2">
        {students.map((student) => {
          const checked = selected.some((s) => s.id === student.id)
          const disabled = student.inClass || (full && !checked)
          return (
            <li key={student.id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-field-border bg-surface p-3 has-checked:border-primary has-checked:bg-tint has-disabled:cursor-not-allowed has-disabled:bg-disabled">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-primary"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => {
                    const { id, name, idLast4, otherClassId } = student
                    onToggle({ id, name, idLast4, otherClassId })
                  }}
                />
                <span className="min-w-0 flex-1">
                  <PersonName name={student.name} active idLast4={student.idLast4} />
                </span>
                {student.inClass && <StatusBadge tone="neutral">{texts.pages.inThisClass}</StatusBadge>}
                {!student.active && <StatusBadge tone="neutral">{texts.inactive}</StatusBadge>}
              </label>
            </li>
          )
        })}
      </ul>
      <Pagination page={page} pages={pages} href={(number) => `/admin/classes/${classId}/students/add?page=${number}`} />
    </div>
  )
}

import { searchStudentsAction } from '@/app/actions/class-students'
import { ActionForm } from '@/components/ui/ActionForm'
import { FoundNews } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import type { ClassStudent } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { MembershipActions } from './MembershipActions'
import { MembershipPeriod, StatusLabel } from './MembershipStatus'
import { PersonName } from './PersonName'

const texts = messages.academics

type Props = {
  classId: string
  students: ClassStudent[]
  page: number
  pages: number
  search: string
  today: string
}

export function ClassStudents({ classId, students, page, pages, search, today }: Props) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{texts.pages.students}</h2>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`/admin/classes/${classId}/students/add`}>{texts.new.addStudents}</ButtonLink>
          <ButtonLink href={`/admin/classes/${classId}/results`} variant="secondary">
            {texts.new.recordResult}
          </ButtonLink>
        </div>
      </div>
      {(search || students.length > 0) && (
        <ActionForm action={searchStudentsAction} className="flex max-w-xl flex-col gap-2">
          <input type="hidden" name="classId" value={classId} />
          <input type="hidden" name="page" value={page} />
          <input type="hidden" name="list" value="1" />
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
      )}
      <FoundNews view={search} count={students.length} />
      {students.length === 0 && (
        <p className="text-muted">{search ? texts.new.nothingFound : texts.note.noStudentsInClass}</p>
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
        {students.map((student) => (
          <li key={student.id} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <PersonName name={student.name} active idLast4={student.idLast4} />
              </span>
              <StatusLabel status={student.status} />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 text-sm">
              <span>{texts.kind[student.kind]}</span>
              <span>{fillText(texts.pages.subjectCount, { count: student.subjects })}</span>
              {!student.active && <StatusBadge tone="neutral">{texts.inactive}</StatusBadge>}
            </div>
            <div className="-ms-3">
              <TextLink href={`/admin/students/${student.id}`} label={`${texts.pages.record}: ${student.name}`}>{texts.pages.record}</TextLink>
            </div>
            <ul className="flex flex-col gap-3">
              {student.memberships.map((membership) => (
                <li key={membership.id} className="flex flex-wrap items-center justify-between gap-x-3">
                  <p className="text-sm text-muted">
                    <MembershipPeriod {...membership} />
                    {student.memberships.length > 1 && ` · ${texts.status[membership.status]}`}
                  </p>
                  <MembershipActions membership={membership} today={today} menu />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <Pagination page={page} pages={pages} href={(number) => `/admin/classes/${classId}?page=${number}`} />
    </section>
  )
}

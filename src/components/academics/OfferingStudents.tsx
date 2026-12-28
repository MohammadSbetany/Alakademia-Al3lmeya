import { searchOfferingStudentsAction } from '@/app/actions/offerings'
import { TeacherGradeLines } from '@/components/grades/TeacherGradeLines'
import { ActionForm } from '@/components/ui/ActionForm'
import { FoundNews } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Input } from '@/components/ui/Input'
import { Link } from '@/components/ui/Link'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import type { getTeacherOffering } from '@/lib/academics'
import type { TeacherGrades } from '@/lib/db/queries/grade-pages'
import { fillText, messages } from '@/lib/i18n'
import type { getTeacherOfferingLectures } from '@/lib/lectures'

const texts = messages.academics

type Props = {
  offering: NonNullable<Awaited<ReturnType<typeof getTeacherOffering>>>
  /** The attendance numbers of the students that the page shows */
  counts: NonNullable<Awaited<ReturnType<typeof getTeacherOfferingLectures>>>['counts']
  /** By student ID, of the same students */
  grades: TeacherGrades
  /** The open page of the lectures, which the pages of students keep */
  lecturePage: number
  examPage: number
}

const LINK = 'inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4'

/** The students of an offering as its teacher sees them: name, class and what they have in this offering (19.3, 19.5) */
export function OfferingStudents({ offering, counts, grades, lecturePage, examPage }: Props) {
  const { id, search, classId, classes, students, page, pages } = offering
  const href = (number: number) =>
    `/teacher/offerings/${id}?${new URLSearchParams({
      ...(classId && { class: classId }),
      page: String(number),
      ...(lecturePage > 1 && { lectures: String(lecturePage) }),
      ...(examPage > 1 && { exams: String(examPage) }),
    })}`

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">{texts.pages.students}</h2>
      <ActionForm
        // New fields for another filter, because they do not follow a new defaultValue
        key={`${search} ${classId}`}
        action={searchOfferingStudentsAction}
        className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      >
        <input type="hidden" name="offeringId" value={id} />
        <Input label={texts.pages.nameSearch} type="search" name="search" maxLength={100} defaultValue={search} />
        <Select
          label={texts.pages.classFilter}
          name="class"
          options={[
            { value: '', label: messages.lectures.new.allClasses },
            ...classes.map((row) => ({ value: row.id, label: row.name })),
          ]}
          defaultValue={classId ?? ''}
        />
        <Button type="submit" className="justify-self-start">{texts.pages.search}</Button>
      </ActionForm>
      <FoundNews view={`${search} ${classId}`} count={students.length} />
      {students.length === 0 && (search || classId ? <EmptyNote text={texts.new.nothingFound} /> : (
        <EmptyNote text={texts.new.noStudentsInOffering} hint={messages.emptyHint.adminAddsStudents} />
      ))}
      <ul className="grid gap-3 sm:grid-cols-2">
        {students.map((student) => (
          <li key={student.id} className="flex flex-col rounded-xl border border-line bg-surface p-4">
            <span className="font-bold">{student.name}</span>
            <span className="text-sm text-muted">{student.className}</span>
            <span className="text-sm">{fillText(messages.lectures.totals, counts[student.id])}</span>
            <span className="flex flex-wrap gap-x-5">
              <Link
                href={`/teacher/offerings/${id}/students/${student.id}/attendance`}
                aria-label={`${messages.lectures.page.attendance}: ${student.name}`}
                className={LINK}
              >
                {messages.lectures.page.attendance}
              </Link>
              <Link
                href={`/teacher/offerings/${id}/students/${student.id}/recitation`}
                aria-label={`${texts.pages.recitationLink}: ${student.name}`}
                className={LINK}
              >
                {texts.pages.recitationLink}
              </Link>
            </span>
            {grades[student.id] && <TeacherGradeLines {...grades[student.id]} />}
          </li>
        ))}
      </ul>
      <Pagination page={page} pages={pages} href={href} />
    </section>
  )
}

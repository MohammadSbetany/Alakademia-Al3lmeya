import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import { examsPath, type getExamList } from '@/lib/exams'
import { leftToRight, messages } from '@/lib/i18n'
import { ExamCard } from './ExamCard'
import { ExamTable } from './ExamTable'

type Props = { area: 'admin' | 'teacher'; data: Awaited<ReturnType<typeof getExamList>> }

const texts = messages.exams
const labels = messages.examsNew

const options = (all: string, values: Record<string, string>) =>
  [{ value: '', label: all }, ...Object.entries(values).map(([value, label]) => ({ value, label }))]
const choicesOf = (rows: { id: string; name: string }[]) => Object.fromEntries(rows.map(({ id, name }) => [id, name]))

/** 13.1 to 13.6, 13.9 */
export function ExamList({ area, data }: Props) {
  const { view, choices, rows, page, pages } = data

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
      <div>
        <h1 className="text-2xl font-bold">{texts.title}</h1>
        {area === 'admin' && (
          <div className="-ms-3">
            <TextLink href={examsPath(area, view.followUp ? {} : { followUp: true })}>
              {view.followUp ? labels.allExams : texts.followUp}
            </TextLink>
          </div>
        )}
        {view.followUp && <p className="font-bold">{texts.followUp}</p>}
      </div>
      <form
        // New fields for another filter, because a <select> does not follow a new defaultValue
        key={JSON.stringify({ ...view, page: 1 })}
        className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-3"
      >
        {view.followUp && <input type="hidden" name="followUp" value="yes" />}
        {area === 'admin' && (
          <>
            <Select
              label={messages.academics.pages.year}
              name="year"
              options={[
                // Without a year, the page takes the current one
                ...(view.year ? [] : [{ value: '', label: labels.allYears }]),
                ...choices.years.map(({ id, name }) => ({ value: id, label: leftToRight(name) })),
              ]}
              defaultValue={view.year ?? ''}
            />
            <Select
              label={messages.academics.pages.semester}
              name="semester"
              options={options(labels.allSemesters, messages.academics.semester)}
              defaultValue={view.semester ?? ''}
            />
            <Select
              label={messages.lectures.new.classLabel}
              name="class"
              options={options(messages.lectures.new.allClasses, choicesOf(choices.classes))}
              defaultValue={view.class ?? ''}
            />
          </>
        )}
        <Select
          label={messages.academics.pages.subject}
          name="subject"
          options={options(messages.lectures.new.allSubjects, choicesOf(choices.subjects))}
          defaultValue={view.subject ?? ''}
        />
        <Select label={labels.typeLabel} name="type" options={options(labels.allTypes, texts.type)} defaultValue={view.type ?? ''} />
        <Select
          label={messages.accounts.status}
          name="state"
          options={options(messages.lectures.new.allStates, texts.state)}
          defaultValue={view.state ?? ''}
        />
        <div className="col-span-2 sm:col-span-3">
          <Button type="submit">{messages.lectures.new.filter}</Button>
        </div>
      </form>
      {rows.length === 0 && <NoExams area={area} view={view} />}
      <ul className="grid gap-3 sm:grid-cols-2 lg:hidden">
        {rows.map((exam) => (
          <li key={exam.id} className="min-w-0">
            <ExamCard area={area} exam={exam} />
          </li>
        ))}
      </ul>
      {rows.length > 0 && <ExamTable area={area} exams={rows} />}
      <Pagination page={page} pages={pages} href={(number) => examsPath(area, { ...view, page: number })} />
    </main>
  )
}

function NoExams({ area, view }: { area: 'admin' | 'teacher'; view: Props['data']['view'] }) {
  const hint = messages.emptyHint
  // Not the semester: the page opens with the current one
  if (view.class || view.subject || view.type || view.state) return <EmptyNote text={texts.empty} />
  if (view.followUp) return <EmptyNote text={texts.empty} hint={hint.followUp} />
  if (area === 'teacher') return <EmptyNote text={texts.empty} hint={hint.teacherExams} />
  return <EmptyNote text={texts.empty} hint={hint.exams} href="/admin/classes" link={messages.academics.new.classes} />
}

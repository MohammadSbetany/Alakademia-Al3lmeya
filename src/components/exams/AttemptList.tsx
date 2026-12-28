import { searchAttemptsAction } from '@/app/actions/exams'
import { ActionForm } from '@/components/ui/ActionForm'
import { FoundNews } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Link } from '@/components/ui/Link'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { attemptListPath, type getAttemptList } from '@/lib/exams'
import { messages } from '@/lib/i18n'
import { AttemptData, Badges } from './AttemptData'

type Props = { area: 'admin' | 'teacher'; examId: string; data: Awaited<ReturnType<typeof getAttemptList>> }

const t = messages.examAttempts
const filters = messages.lectures.new

/** 12.1, 12.2 and 12.7. A teacher gets here only what their query returns (12.4) */
export function AttemptList({ area, examId, data: { search, view, list, classes } }: Props) {
  const page = `/${area}/exams/${examId}`

  return (
    <section aria-labelledby="attempts" className="flex flex-col gap-3">
      <h2 id="attempts" className="text-xl font-bold">
        {t.title}
      </h2>
      <ul aria-label={messages.examTakingNew.totals} className="flex flex-wrap gap-x-4 gap-y-1">
        {Object.entries(t.state).map(([state, label]) => (
          <li key={state}>
            {label}: <span className="font-bold">{list.totals[state as keyof typeof t.state]}</span>
          </li>
        ))}
      </ul>
      <ActionForm
        // New fields for another filter, because they do not follow a new defaultValue
        key={JSON.stringify([search, view.class, view.state])}
        action={searchAttemptsAction}
        className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-3"
      >
        <input type="hidden" name="examId" value={examId} />
        <Input label={filters.search} name="search" type="search" maxLength={100} defaultValue={search} />
        <Select
          label={filters.classLabel}
          name="class"
          options={[{ value: '', label: filters.allClasses }, ...classes.map(({ id, name }) => ({ value: id, label: name }))]}
          defaultValue={view.class ?? ''}
        />
        <Select
          label={messages.accounts.status}
          name="state"
          options={[{ value: '', label: filters.allStates }, ...Object.entries(t.state).map(([value, label]) => ({ value, label }))]}
          defaultValue={view.state ?? ''}
        />
        <div className="sm:col-span-3">
          <Button type="submit">{filters.filter}</Button>
        </div>
      </ActionForm>
      <FoundNews view={JSON.stringify([search, view.class, view.state])} count={list.items.length} />
      {list.items.length === 0 && <p className="rounded-xl border border-line bg-surface p-4">{t.none}</p>}
      <ul className="flex flex-col gap-3">
        {list.items.map((row) => (
          <li key={row.studentId} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="min-w-0 font-bold wrap-anywhere">
                {row.attemptId ? (
                  <Link href={`${page}/students/${row.studentId}`} className="inline-flex min-h-11 items-center text-primary underline">
                    {row.fullName}
                  </Link>
                ) : (
                  row.fullName
                )}
                <span className="block font-normal text-muted">{row.className}</span>
              </h3>
              <Badges>
                {[t.state[row.state], row.makeup && messages.examTaking.makeup, row.deactivated && messages.examsNew.inactive]}
              </Badges>
            </div>
            {/* exam-taking 8.10 */}
            {row.deactivated && row.state === 'RUNNING' && <p className="font-bold">{messages.examTakingNew.runsInactive}</p>}
            {row.attemptId && <AttemptData {...row} startedAt={row.startedAt!} />}
          </li>
        ))}
      </ul>
      <Pagination page={list.page} pages={list.pages} href={(number) => attemptListPath(area, examId, { ...view, page: String(number) })} />
    </section>
  )
}

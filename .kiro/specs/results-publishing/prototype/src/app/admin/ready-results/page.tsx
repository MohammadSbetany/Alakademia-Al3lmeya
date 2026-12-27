import type { Metadata } from 'next'
import { ReadyExam } from '@/components/ready-results/ReadyExam'
import { ResultsWatch } from '@/components/ready-results/ResultsWatch'
import { Navigation } from '@/components/layout/Navigation'
import { Button } from '@/components/ui/Button'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getReadyResults } from '@/lib/ready-results'

const texts = messages.readyResults
export const metadata: Metadata = { title: texts.title }
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function ReadyResultsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { filter, exams, page, pages, empty, choices } = await getReadyResults(await searchParams)
  const chosen = Object.fromEntries(Object.entries({ class: filter.class, subject: filter.subject, exam: filter.exam }).filter(([, value]) => value)) as Record<string, string>
  const href = (number: number) => `/admin/ready-results?${new URLSearchParams({ ...chosen, page: String(number) })}`
  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{texts.title}</h1>
        {empty !== 'NONE' && (
          <form key={JSON.stringify(chosen)} className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-3">
            <Select label={texts.message.className} name="class" defaultValue={filter.class}
              options={[{ value: '', label: texts.allClasses }, ...choices.classes.map((c) => ({ value: c.id, label: [c.name, messages.academics.studyYear[c.studyYear as 1], c.year].join(messages.ui.listSeparator) }))]} />
            <Select label={texts.message.subject} name="subject" defaultValue={filter.subject} options={[{ value: '', label: texts.allSubjects }, ...choices.subjects.map((s) => ({ value: s.id, label: s.name }))]} />
            <Select label={texts.message.exam} name="exam" defaultValue={filter.exam}
              options={[{ value: '', label: texts.allExams }, ...(['MIDTERM', 'FINAL'] as const).map((value) => ({ value, label: messages.exams.type[value] }))]} />
            <div className="sm:col-span-3"><Button type="submit">{texts.filter}</Button></div>
          </form>
        )}
        {empty && <p className="rounded-xl border border-line bg-surface p-5">{empty === 'NONE' ? texts.none : texts.noneFound}</p>}
        {exams.map((exam) => <ReadyExam key={`${href(page)} ${exam.id}`} exam={exam} open={false} openMessages={Boolean(filter.class)} />)}
        <ResultsWatch key={href(page)} marks={Object.fromEntries(exams.map((e) => [e.id, e.mark]))} classId={filter.class} />
        <Pagination page={page} pages={pages} href={href} />
      </main>
    </>
  )
}

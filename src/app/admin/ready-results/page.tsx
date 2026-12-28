import type { Metadata } from 'next'
import { classText } from '@/components/academics/ClassName'
import { Navigation } from '@/components/layout/Navigation'
import { ReadyExam } from '@/components/ready-results/ReadyExam'
import { ResultsWatch } from '@/components/ready-results/ResultsWatch'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getReadyResults } from '@/lib/ready-results'

const texts = messages.readyResults
const { MIDTERM, FINAL } = messages.exams.type

export const metadata: Metadata = { title: texts.title }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function ReadyResultsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { filter, exams, page, pages, empty, choices } = await getReadyResults(await searchParams)
  // Only IDs and a type are in the address
  const chosen = Object.entries({ class: filter.class, subject: filter.subject, exam: filter.exam })
    .flatMap(([name, value]) => (value ? [[name, value]] : []))
  const href = (number: number) => `/admin/ready-results?${new URLSearchParams([...chosen, ['page', String(number)]])}`

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{texts.title}</h1>
        {empty !== 'NONE' && (
          <form
            // New fields for another filter, because a <select> does not follow a new defaultValue
            key={JSON.stringify(chosen)}
            className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-3"
          >
            <Select
              label={texts.message.className} name="class" defaultValue={filter.class}
              options={[{ value: '', label: texts.allClasses }, ...choices.classes.map((c) => ({ value: c.id, label: classText(c) }))]}
            />
            <Select
              label={texts.message.subject} name="subject" defaultValue={filter.subject}
              options={[{ value: '', label: texts.allSubjects }, ...choices.subjects.map((s) => ({ value: s.id, label: s.name }))]}
            />
            <Select
              label={texts.message.exam} name="exam" defaultValue={filter.exam}
              options={[{ value: '', label: texts.allExams }, { value: 'MIDTERM', label: MIDTERM }, { value: 'FINAL', label: FINAL }]}
            />
            <div className="sm:col-span-3">
              <Button type="submit">{texts.filter}</Button>
            </div>
          </form>
        )}
        {empty && (
          <EmptyNote text={empty === 'NONE' ? texts.none : texts.noneFound} hint={empty === 'NONE' ? messages.emptyHint.ready : undefined} />
        )}
        <ResultsWatch marks={Object.fromEntries(exams.map((exam) => [exam.id, exam.mark]))} classId={filter.class}>
          <div className="grid gap-5 empty:hidden lg:grid-cols-2">
            {exams.map((exam) => <ReadyExam key={`${href(page)} ${exam.id}`} exam={exam} classId={filter.class} />)}
          </div>
        </ResultsWatch>
        <Pagination page={page} pages={pages} href={href} />
      </main>
    </>
  )
}

import { randomUUID } from 'node:crypto'
import type { Metadata } from 'next'
import { z } from 'zod'
import { Navigation } from '@/components/layout/Navigation'
import { FreshOnReturn } from '@/components/practice/FreshOnReturn'
import { ReportEntry } from '@/components/practice/ReportEntry'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { getSubjects } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { reportPage } from '@/lib/db/queries/question-reports'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.questionReports.title }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const t = messages.questionReports
const n = messages.practiceNew
const { list } = messages.accounts

export default async function QuestionReportsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  // Only IDs and a state are in the address
  const query = await searchParams
  const subjectId = z.uuid().safeParse(query.subject).data ?? null
  const closed = query.state === 'closed'
  const asked = Number(query.page)
  const page = Number.isInteger(asked) && asked > 0 && asked < 1_000_000 ? asked : 1

  const subjects = await getSubjects()
  const found = await reportPage(db, { subjectId, closed }, page)
  const href = (number: number) =>
    `/admin/question-reports?${new URLSearchParams({
      ...(subjectId && { subject: subjectId }), ...(closed && { state: 'closed' }), page: String(number),
    })}`

  return (
    <>
      <Navigation user={user} />
      <FreshOnReturn stamp={randomUUID()} />
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <form
          // New fields after each change, because a <select> does not follow a new defaultValue
          key={`${subjectId} ${closed}`}
          action="/admin/question-reports"
          className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 sm:flex-row sm:items-end"
        >
          <div className="min-w-0 flex-1">
            <Select
              label={n.subject} name="subject" defaultValue={subjectId ?? ''}
              options={[{ value: '', label: messages.lectures.new.allSubjects }, ...subjects.map(({ id, name }) => ({ value: id, label: name }))]}
            />
          </div>
          <div className="min-w-0 flex-1">
            <Select
              label={n.state} name="state" defaultValue={closed ? 'closed' : 'open'}
              options={[{ value: 'open', label: t.state.OPEN }, { value: 'closed', label: t.state.CLOSED }]}
            />
          </div>
          <Button type="submit" className="self-start sm:self-end">{list.submit}</Button>
        </form>
        {found.items.length === 0 && <EmptyNote text={t.empty} hint={subjectId || closed ? undefined : messages.emptyHint.reports} />}
        <ul className="flex flex-col gap-4">
          {found.items.map((entry) => (
            <li key={entry.questionId}>
              <ReportEntry entry={entry} closed={closed} />
            </li>
          ))}
        </ul>
        <Pagination page={found.page} pages={found.pages} href={href} />
      </main>
    </>
  )
}

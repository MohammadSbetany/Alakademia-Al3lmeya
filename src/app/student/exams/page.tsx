import type { Metadata } from 'next'
import { OwnExamCard, RunningExams } from '@/components/exam-taking/OwnExam'
import { Navigation } from '@/components/layout/Navigation'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { pageNumber } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { ownExamPage, runningExams } from '@/lib/db/queries/own-exams'
import { messages } from '@/lib/i18n'

const t = messages.examTaking

export const metadata: Metadata = { title: t.listTitle }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/** Each group has pages of its own, with its own parameter in the address */
const GROUPS = [
  { group: 'NOW', param: 'now' },
  { group: 'NEXT', param: 'next' },
  { group: 'PAST', param: 'past' },
] as const

export default async function StudentExamsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  const query = await searchParams
  const now = new Date()
  const [running, ...lists] = await Promise.all([
    runningExams(db, user.id, now),
    ...GROUPS.map(({ group, param }) => ownExamPage(db, user.id, group, pageNumber.parse(query[param]), now)),
  ])
  const groups = GROUPS.map((group, index) => ({ ...group, ...lists[index] })).filter(({ total }) => total > 0)

  /** The other groups stay on their page */
  const address = (param: string, page: number) => {
    const pages = groups.map((group) => [group.param, group.param === param ? page : group.page] as const)
    return `/student/exams?${new URLSearchParams(pages.filter(([, number]) => number > 1).map(([key, number]) => [key, `${number}`]))}`
  }

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <h1 className="text-2xl font-bold">{t.listTitle}</h1>
        <RunningExams exams={running} now={now} />
        {groups.length === 0 && <EmptyNote text={t.none} hint={messages.emptyHint.ownExams} />}
        {groups.map(({ group, param, items, page, pages }) => (
          <section key={group} aria-labelledby={param} className="flex flex-col gap-3">
            <h2 id={param} className="text-xl font-bold">{t.group[group]}</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {items.map((exam) => (
                <li key={exam.id}>
                  <OwnExamCard exam={exam} />
                </li>
              ))}
            </ul>
            <Pagination page={page} pages={pages} href={(number) => address(param, number)} />
          </section>
        ))}
      </main>
    </>
  )
}

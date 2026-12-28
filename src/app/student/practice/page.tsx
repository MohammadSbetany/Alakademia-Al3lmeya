import { randomUUID } from 'node:crypto'
import type { Metadata } from 'next'
import { Navigation } from '@/components/layout/Navigation'
import { FreshOnReturn } from '@/components/practice/FreshOnReturn'
import { NewPractice } from '@/components/practice/NewPractice'
import { openExamText } from '@/components/practice/open-exam-text'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Link } from '@/components/ui/Link'
import { Pagination } from '@/components/ui/Pagination'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { practiceList, type PracticeList } from '@/lib/db/queries/practice-exams'
import { fillText, formatDate, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.practice.title }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const t = messages.practice
const n = messages.practiceNew
const CARD = 'flex flex-col gap-2 rounded-xl border border-line bg-surface p-4'

export default async function PracticePage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['STUDENT'])

  const asked = Number((await searchParams).page)
  const page = Number.isInteger(asked) && asked > 0 && asked < 1_000_000 ? asked : 1
  const { subjects, unfinished, submitted } = await practiceList(db, user.id, page, new Date())
  const exams = new Map(subjects.map((subject) => [subject.id, subject.exam]))
  const [current, earlier] = [subjects.filter(({ active }) => active), subjects.filter(({ active }) => !active)]

  return (
    <>
      <Navigation user={user} />
      <FreshOnReturn stamp={randomUUID()} />
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        {subjects.length === 0 && <EmptyNote text={t.noSubjects} hint={messages.emptyHint.enrolled} />}
        {unfinished.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {unfinished.map((practice) => {
              const exam = exams.get(practice.subjectId)
              return (
                <li key={practice.id} className={CARD}>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="min-w-0 text-lg font-bold wrap-anywhere">{practice.subject}</h2>
                    <StatusBadge tone="neutral">{t.state.UNFINISHED}</StatusBadge>
                  </div>
                  <p className="text-muted">{fillText(n.answered, { done: practice.answered, total: practice.total })}</p>
                  {exam ? (
                    <p className="font-bold">{openExamText(exam)}</p>
                  ) : (
                    <ButtonLink href={`/student/practice/${practice.id}`} label={`${t.action.continue}: ${practice.subject}`}>
                      {t.action.continue}
                    </ButtonLink>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {subjects.length > 0 && (
          <>
            {current.length > 0 && <Subjects subjects={current} />}
            {/* After four years these are more than twenty, and the history below them would be out of sight */}
            {earlier.length > 0 && (
              <details open={current.length === 0} className="rounded-xl border border-line px-4">
                <summary className="min-h-11 cursor-pointer content-center rounded-lg font-bold">{n.earlierSubjects}</summary>
                <div className="pb-4">
                  <Subjects subjects={earlier} />
                </div>
              </details>
            )}
            <History submitted={submitted} />
          </>
        )}
      </main>
    </>
  )
}

function Subjects({ subjects }: { subjects: PracticeList['subjects'] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {subjects.map((subject) => (
        <li key={subject.id} className={CARD}>
          <h2 className="text-lg font-bold wrap-anywhere">{subject.name}</h2>
          {subject.exam ? (
            <p className="font-bold">{openExamText(subject.exam)}</p>
          ) : (
            <NewPractice subjectId={subject.id} subject={subject.name} />
          )}
        </li>
      ))}
    </ul>
  )
}

function History({ submitted: { items, page, pages } }: { submitted: PracticeList['submitted'] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">{n.history}</h2>
      {items.length === 0 && <p className="text-muted">{t.empty}</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((practice) => (
          <li key={practice.id}>
            <Link href={`/student/practice/${practice.id}/result`} className={`${CARD} gap-1 hover:border-field-border hover:bg-tint`}>
              <span className="font-bold wrap-anywhere">{practice.subject}</span>
              <span className="text-sm text-muted">{formatDate(practice.submittedAt!)}</span>
              {/* 7.8: no score while an exam of the subject is open */}
              <span>
                {practice.score === null
                  ? `${n.count}: ${practice.total}`
                  : fillText(t.score, { correct: practice.score, total: practice.total })}
              </span>
              <span className="font-bold text-primary underline underline-offset-4">{n.showResult}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Pagination page={page} pages={pages} href={(number) => `/student/practice?page=${number}`} />
    </section>
  )
}

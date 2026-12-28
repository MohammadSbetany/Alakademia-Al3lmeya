import { EmptyNote } from '@/components/ui/EmptyNote'
import { Link } from '@/components/ui/Link'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { messages } from '@/lib/i18n'
import type { Bank } from '@/lib/question-bank'

const { title, difficulty } = messages.questionBank
const LEVELS = ['EASY', 'MEDIUM', 'HARD'] as const

/** The banks, with the number of questions that are not hidden (2.2) */
export function BankList({ area, banks }: { area: 'admin' | 'teacher'; banks: Bank[] }) {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
      <h1 className="text-2xl font-bold">{title}</h1>
      {banks.length === 0 && (area === 'admin' ? (
        <EmptyNote text={messages.academics.new.noSubjects} hint={messages.emptyHint.banks} href="/admin/subjects" link={messages.academics.new.subjects} />
      ) : (
        <EmptyNote text={messages.academics.note.noAssignments} hint={messages.emptyHint.assigned} />
      ))}
      <ul className="grid gap-3 sm:grid-cols-2">
        {banks.map((bank) => (
          <li key={bank.id}>
            <Link
              href={`/${area}/question-bank/${bank.id}`}
              className="flex h-full flex-col gap-2 rounded-xl border border-line bg-surface p-4 hover:bg-tint"
            >
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0 text-lg font-bold wrap-anywhere text-primary">{bank.name}</span>
                {bank.stopped && <StatusBadge tone="neutral">{messages.academics.pages.stopped}</StatusBadge>}
              </span>
              <span className="flex flex-wrap gap-x-5 text-muted">
                {LEVELS.map((level) => (
                  <span key={level}>
                    {difficulty[level]}: <bdi>{bank[level]}</bdi>
                  </span>
                ))}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  )
}

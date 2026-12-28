import { searchExamQuestionsAction } from '@/app/actions/exam-picks'
import { BankFilters } from '@/components/question-bank/BankFilters'
import { examLabel } from '@/components/question-bank/QuestionCard'
import { FoundNews } from '@/components/ui/Announcer'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Link } from '@/components/ui/Link'
import { Pagination } from '@/components/ui/Pagination'
import { TextLink } from '@/components/ui/TextLink'
import type { getAddPage } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'
import { CopyQuestions } from './CopyQuestions'
import { examName } from './ExamCard'
import { NewExamQuestion } from './NewExamQuestion'
import { QuestionPicker } from './QuestionPicker'
import { RandomPicker } from './RandomPicker'

const texts = messages.exams
const labels = messages.examsNew

const MODES = {
  bank: texts.action.pick,
  random: texts.action.random,
  copy: texts.action.copy,
  new: labels.newQuestion,
}
export type Mode = keyof typeof MODES
export const readMode = (value: unknown): Mode => (typeof value === 'string' && Object.hasOwn(MODES, value) ? (value as Mode) : 'bank')

type Props = {
  area: 'admin' | 'teacher'
  mode: Mode
  search: string
  data: NonNullable<Awaited<ReturnType<typeof getAddPage>>>
}

export function AddQuestionsContent({ area, mode, search, data }: Props) {
  const { exam, bank, view, sources } = data
  const base = `/${area}/exams/${exam.id}`
  const pageHref = (page: number) => {
    const query = new URLSearchParams()
    if (view.difficulty) query.set('difficulty', view.difficulty)
    for (const name of ['used', 'mine'] as const) {
      if (view[name] !== undefined) query.set(name, view[name] ? 'yes' : 'no')
    }
    if (page > 1) query.set('page', String(page))
    return `${base}/questions/add${query.size > 0 ? `?${query}` : ''}`
  }

  return (
    <main className="page-3xl flex flex-col gap-5 px-4 py-6">
      <div>
        <div className="-ms-3">
          <TextLink href={base}>{labels.toExam}</TextLink>
        </div>
        <h1 className="text-2xl font-bold">{labels.addQuestions}</h1>
        <p className="wrap-anywhere text-muted">
          {[examName(exam), exam.subject].join(messages.ui.listSeparator)}
        </p>
        <p className="font-bold">{fillText(messages.questionBankNew.count, { count: exam.questionCount })}</p>
      </div>
      <nav aria-label={labels.addQuestions}>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(Object.keys(MODES) as Mode[]).map((key) => (
            <li key={key}>
              <Link
                href={key === 'bank' ? `${base}/questions/add` : `${base}/questions/add?mode=${key}`}
                aria-current={key === mode ? 'page' : undefined}
                className={`flex h-full min-h-11 items-center justify-center rounded-lg border px-2 text-center font-bold ${
                  key === mode ? 'border-primary bg-primary text-on-primary' : 'border-field-border bg-surface hover:bg-tint'
                }`}
              >
                {MODES[key]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {mode === 'bank' && (
        <QuestionPicker
          key={exam.id}
          examId={exam.id}
          rows={bank.rows}
          empty={search || view.difficulty || view.used !== undefined || view.mine ? <EmptyNote text={messages.questionBank.nothingFound} /> : (
            <EmptyNote
              text={messages.questionBank.empty} hint={messages.emptyHint.bank}
              href={`/${area}/question-bank/${exam.subjectId}`} link={messages.questionBank.title}
            />
          )}
          pagination={<Pagination page={bank.page} pages={bank.pages} href={pageHref} />}
        >
          <BankFilters action={searchExamQuestionsAction} fields={{ examId: exam.id }} search={search} view={view} />
          <FoundNews view={JSON.stringify([search, { ...view, page: 1 }])} count={bank.rows.length} />
          <p className="text-muted">{fillText(messages.questionBankNew.count, { count: bank.total })}</p>
        </QuestionPicker>
      )}
      {mode === 'random' && <RandomPicker key={exam.id} examId={exam.id} />}
      {mode === 'copy' && (
        <CopyQuestions
          key={exam.id}
          examId={exam.id}
          sources={sources.map((source) => ({
            id: source.id,
            label: examLabel({ ...source, examId: source.id, version: 0 }),
            questions: source.questionCount,
            available: source.available,
          }))}
        />
      )}
      {mode === 'new' && <NewExamQuestion key={exam.id} examId={exam.id} bankPath={`/${area}/question-bank/${exam.subjectId}`} />}
    </main>
  )
}

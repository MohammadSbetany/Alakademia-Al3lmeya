import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import { fillText, formatDateTime, messages } from '@/lib/i18n'
import type { getQuestionPage } from '@/lib/question-bank'
import { QuestionActions } from './QuestionActions'
import { examLabel, QuestionCard } from './QuestionCard'

type Props = {
  area: 'admin' | 'teacher'
  data: NonNullable<Awaited<ReturnType<typeof getQuestionPage>>>
}

const texts = messages.questionBankNew

export function QuestionContent({ area, data }: Props) {
  const { question, versions } = data
  const { id, version, text, options, optionKeys, correctKey, difficulty, hidden, mine, uses, usedElsewhere, subject } = question
  const base = `/${area}/question-bank`
  const examHref = (examId: string) => `/${area}/exams/${examId}`

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
      <div>
        <div className="-ms-3">
          <TextLink href={`${base}/${subject.id}`}>{messages.questionBankNew.toBank}</TextLink>
        </div>
        <h1 className="text-2xl font-bold">{texts.question}</h1>
        <p className="wrap-anywhere text-muted">{subject.name}</p>
      </div>
      <QuestionCard question={question} uses={uses} usedElsewhere={usedElsewhere} examHref={examHref} />
      <QuestionActions
        // A change of another question starts again
        key={id}
        id={id}
        version={version}
        content={{ text, options, correct: optionKeys.indexOf(correctKey), difficulty }}
        hidden={hidden}
        canHide={area === 'admin' || mine}
        exams={uses.map((use) => ({ href: examHref(use.examId), label: examLabel(use), version: use.version }))}
        questionsPath={`${base}/${subject.id}/questions`}
      />
      {/* 4.2: the list of a teacher is empty */}
      {versions.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xl font-bold">{texts.versions}</h2>
          {versions.map((saved) => (
            <details key={saved.number} className="rounded-xl border border-line bg-surface">
              <summary className="min-h-11 cursor-pointer content-center rounded-xl px-4 py-2">
                <span className="font-bold">{fillText(texts.version, { number: saved.number })}</span>
                <span className="block text-sm text-muted">
                  <bdi>{saved.savedBy}</bdi>
                  {messages.ui.listSeparator}
                  {formatDateTime(saved.createdAt)}
                </span>
                {saved.onlyForExam && <StatusBadge tone="neutral">{messages.examsNew.onlyInExam}</StatusBadge>}
              </summary>
              <div className="p-2">
                <QuestionCard question={{ ...saved, hidden: false }} />
              </div>
            </details>
          ))}
        </section>
      )}
    </main>
  )
}

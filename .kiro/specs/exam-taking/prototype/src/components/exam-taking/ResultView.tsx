import type { ReactNode } from 'react'
import type { ResultQuestion } from '@/lib/db/queries/exam-results'
import { messages } from '@/lib/i18n'
import { fillText } from '@/lib/i18n/warnings'

const t = messages.examTaking, LETTERS = Object.values(t.letters)

/** 11.1 to 11.3 */
export function ResultView({ points, total, questions }: { points: string | null; total: string; questions: ResultQuestion[] }) {
  return (
    <section className="flex flex-col gap-4">
      <p className="text-xl font-bold">{points === null ? t.state.MISSED : fillText(t.points, { points, total })}</p>
      <ol className="flex flex-col gap-4">
        {questions.map((q, i) => <ResultItem key={q.id} question={q} number={i + 1} count={questions.length} taken={points !== null} />)}
      </ol>
    </section>
  )
}

/** One question of a result, also of a practice exam: `points` can be missing, and `children` stand below it. `taken`: false without an attempt (11.3) */
export function ResultItem({ question: q, number, count, taken = true, children }: {
  question: Omit<ResultQuestion, 'id' | 'points'> & { points?: string }; number: number; count: number; taken?: boolean; children?: ReactNode
}) {
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
      <h3 className="font-bold">{fillText(t.question, { number, count })}</h3>
      <p className="whitespace-pre-wrap" dir="auto">{q.text}</p>
      <ul className="flex flex-col gap-2">
        {q.options.map((o, k) => (
          <li key={o.key} className={`rounded-lg border p-2 ${o.key === q.correctKey ? 'border-2 border-primary' : 'border-line'}`}>
            {LETTERS[k]}) <span dir="auto">{o.text}</span>
            {o.key === q.chosenKey && <strong> [{t.yours}]</strong>}{o.key === q.correctKey && <strong> [{t.correctOne}]</strong>}
          </li>
        ))}
      </ul>
      {taken && <p>{q.points !== undefined && `${fillText(messages.examTakingNew.questionPoints, { points: Number(q.points) })} · `}{q.chosenKey === null ? t.unanswered : q.chosenKey === q.correctKey ? t.right : t.wrong}</p>}
      {children}
    </li>
  )
}

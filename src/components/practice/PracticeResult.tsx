import { ResultItem } from '@/components/exam-taking/ResultView'
import type { ResultQuestion } from '@/lib/db/queries/practice-results'
import { fillText, messages } from '@/lib/i18n'
import { ReportQuestion } from './ReportQuestion'

/** 4.1, 4.2: every question with all options, as in the result of an exam */
export function PracticeResult({ practiceExamId, questions }: { practiceExamId: string; questions: ResultQuestion[] }) {
  return (
    <ol className="flex flex-col gap-4">
      {questions.map(({ place, text, options, chosen, correct, edited, reported }) => (
        <li key={place}>
          <ResultItem
            question={{ text, options, correctKey: correct, chosenKey: chosen }} number={place} count={questions.length}
            level={2} note={edited ? messages.practice.edited : undefined}
          >
            <ReportQuestion
              practiceExamId={practiceExamId} place={place} reported={reported}
              name={fillText(messages.examTaking.question, { number: place, count: questions.length })}
            />
          </ResultItem>
        </li>
      ))}
    </ol>
  )
}

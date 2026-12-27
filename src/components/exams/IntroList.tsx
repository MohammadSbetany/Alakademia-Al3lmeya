import { QuestionText } from '@/components/question-bank/QuestionText'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { messages } from '@/lib/i18n'
import type { IntroContent } from '@/lib/exams/intro-rules'

const texts = messages.examIntro

/** The questions before the exam as text, for the teachers of the offering (16.1) */
export function IntroList({ questions }: { questions: (IntroContent & { id: string })[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">{texts.title}</h2>
      {questions.length === 0 && <p className="text-muted">{messages.examIntroNew.none}</p>}
      <ol className="flex flex-col gap-3">
        {questions.map(({ id, type, text, boxes, required }) => (
          <li key={id} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
            <div className="flex flex-wrap gap-2">
              <StatusBadge tone="neutral">{type === 'OPEN' ? texts.open : texts.checkboxes}</StatusBadge>
              {required && <StatusBadge tone="neutral">{texts.required}</StatusBadge>}
            </div>
            <QuestionText text={text} question={[text, ...boxes]} />
            {boxes.length > 0 && (
              <ul className="list-disc ps-6">
                {boxes.map((box, index) => (
                  <li key={index}>
                    <QuestionText text={box} question={[text, ...boxes]} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

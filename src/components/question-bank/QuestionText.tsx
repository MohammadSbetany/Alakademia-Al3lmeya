import { needsQuranFont } from '@/lib/question-bank/font'

/** The class for the texts of one question, so that the question never mixes two fonts */
export const questionFont = (question: readonly string[]) => (needsQuranFont(question) ? 'font-quran font-normal' : '')

type Props = {
  text: string
  /** All texts of the question, with its options. So one question never mixes two fonts */
  question: readonly string[]
}

/** The only place that shows the text of a question or an option: exactly as it was entered, code as plain text */
export function QuestionText({ text, question }: Props) {
  return (
    // Two elements: a number or a Latin text also starts on the right, beside the letter of its option
    <span className={`block whitespace-pre-wrap wrap-anywhere ${questionFont(question)}`}>
      <span dir="auto">{text}</span>
    </span>
  )
}

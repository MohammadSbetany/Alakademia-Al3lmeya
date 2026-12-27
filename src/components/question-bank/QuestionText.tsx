/** Quran marks and signs, the verse number, the brackets of a verse and the sign for "his majesty". The normal font lacks them or draws them wrongly */
const QURAN_SIGNS = /[\u06D6-\u06ED\u08A0-\u08FF\uFD3E\uFD3F\uFDFB]/

export const hasQuranSigns = (question: readonly string[]) => question.some((part) => QURAN_SIGNS.test(part))

/** The class for the texts of one question, so that the question never mixes two fonts */
export const questionFont = (question: readonly string[]) => (hasQuranSigns(question) ? 'font-quran font-normal' : '')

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

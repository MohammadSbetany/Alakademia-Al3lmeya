import { messages } from '@/lib/i18n'

type Props = {
  /** Null: an open question without a text */
  text: string | null
  /** The places of the ticked boxes in `choices`, from 0 */
  boxes: number[]
  choices: string[]
}

/** One answer to a question before the exam, as plain text (18.9) */
export function IntroAnswer({ text, boxes, choices }: Props) {
  if (boxes.length > 0) {
    return (
      <ul className="list-inside list-disc">
        {boxes.map((place) => (
          <li key={place} className="wrap-anywhere">
            <span dir="auto">{choices[place]}</span>
          </li>
        ))}
      </ul>
    )
  }
  if (!text) return <p className="text-muted">{messages.examTakingNew.noAnswer}</p>
  // Two elements, as in QuestionText: an answer in Latin letters also starts on the right
  return (
    <p className="whitespace-pre-wrap wrap-anywhere">
      <span dir="auto">{text}</span>
    </p>
  )
}

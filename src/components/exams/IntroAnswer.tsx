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
          <li key={place} dir="auto" className="wrap-anywhere">
            {choices[place]}
          </li>
        ))}
      </ul>
    )
  }
  if (!text) return <p className="text-muted">{messages.examTakingNew.noAnswer}</p>
  return (
    <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">
      {text}
    </p>
  )
}

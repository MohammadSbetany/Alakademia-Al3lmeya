import { ButtonLink } from './ButtonLink'

type Props = {
  /** What is missing, for example "no classes" */
  text: string
  /** Why, or who fills the list and when. Not after a search or a filter */
  hint?: string
  /** Only for the person who can do this step */
  href?: string
  link?: string
  /** Inside a card or a section that has its own border */
  plain?: boolean
}

/** The one form of an empty list */
export function EmptyNote({ text, hint, href, link, plain }: Props) {
  return (
    <div className={`flex flex-col items-start gap-3 ${plain ? '' : 'rounded-xl border border-line bg-surface p-5'}`}>
      <div>
        <p>{text}</p>
        {hint && <p className="text-muted">{hint}</p>}
      </div>
      {href && link && (
        <ButtonLink href={href} variant="secondary">
          {link}
        </ButtonLink>
      )}
    </div>
  )
}

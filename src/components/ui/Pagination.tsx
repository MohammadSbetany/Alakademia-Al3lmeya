import { fillText, messages } from '@/lib/i18n'
import { ListNews } from './Announcer'
import { Link } from './Link'
import { StepLink } from './StepLink'

type Props = {
  page: number
  pages: number
  /** The address of a page */
  href: (page: number) => string
}

const ITEM = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-2 font-bold'
const LINK = `${ITEM} border-field-border bg-surface text-ink hover:bg-tint`

/** The first page, the last one, and the ones beside the open page. A null stands for the pages between them. */
export function visiblePages(page: number, pages: number): (number | null)[] {
  const shown = [...new Set([1, page - 1, page, page + 1, pages])]
    .filter((number) => number >= 1 && number <= pages)
    .sort((a, b) => a - b)
  return shown.flatMap((number, index) => (index > 0 && number - shown[index - 1] > 1 ? [null, number] : [number]))
}

export function Pagination({ page, pages, href }: Props) {
  const text = pages > 1 ? fillText(messages.books.position, { number: page, count: pages }) : ''
  return (
    <>
      {/* The links stay where they are, so without this nobody hears that the list above them is another one */}
      <ListNews view={`${page} ${pages}`} text={text} />
      {pages > 1 && <Links page={page} pages={pages} href={href} />}
    </>
  )
}

function Links({ page, pages, href }: Props) {
  const { label, page: pageLabel, previous, next } = messages.pagination

  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap items-center justify-center gap-2">
        {page > 1 && (
          <li>
            <StepLink href={href(page - 1)} rel="prev" className={LINK}>
              {previous}
            </StepLink>
          </li>
        )}
        {visiblePages(page, pages).map((number, index) =>
          number === null ? (
            <li key={`gap-${index}`} aria-hidden="true">
              …
            </li>
          ) : (
            <li key={number}>
              <Link
                href={href(number)}
                aria-label={`${pageLabel} ${number}`}
                aria-current={number === page ? 'page' : undefined}
                className={number === page ? `${ITEM} border-primary bg-primary text-on-primary` : LINK}
              >
                {number}
              </Link>
            </li>
          )
        )}
        {page < pages && (
          <li>
            <StepLink href={href(page + 1)} rel="next" className={LINK}>
              {next}
            </StepLink>
          </li>
        )}
      </ul>
    </nav>
  )
}

import { BUTTON, VARIANTS } from '@/components/ui/button-style'
import { ButtonLink } from '@/components/ui/ButtonLink'
import type { MyBook } from '@/lib/books'
import { megabytes } from '@/lib/books/form-rules'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.books

/**
 * The book of one subject: "read" and "download", or why there are no buttons (8.4 to 8.6, 8.8).
 * Without a book the user may not read it there, so nothing is shown
 */
export function BookButtons({ book }: { book: MyBook | undefined }) {
  if (!book) return null
  if (book.state === 'missing') return <p className="text-muted">{texts.notUploaded}</p>
  if (book.state === 'hidden') return <p className="text-muted">{texts.hidden}</p>
  const download = fillText(texts.download, { size: megabytes(book.sizeBytes) })
  return (
    <div className="flex flex-wrap gap-3">
      <ButtonLink href={`/books/${book.editionId}`} label={`${texts.read}: ${book.subject}`}>
        {texts.read}
      </ButtonLink>
      {/* A plain link without `download`, so a refusal can show a page */}
      <a
        href={`/api/books/files/${book.fileId}/download`}
        aria-label={`${download}: ${book.subject}`}
        className={`${BUTTON} ${VARIANTS.secondary}`}
      >
        {download}
      </a>
    </div>
  )
}
